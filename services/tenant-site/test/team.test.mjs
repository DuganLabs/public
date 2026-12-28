import test from 'node:test';
import assert from 'node:assert/strict';
import { setupEnrollment, developerPath, issuer } from './_enrollment.mjs';

const ownerPath = 'admin.basenative.com/team';
const picker = issuer + '/join/workspaces';
const other = 'admin.t4bs.com/team';
const command = (html) => html.match(/name="confirmation" value="([^"]+)"/)?.[1];
const setup = async (t) => {
  const site = await setupEnrollment(t, ['055-tenant-admin-decisions']);
  site.env.GREENPUT_ADMIN_HANDOFF_ENABLED = 'true';
  site.env.GREENPUT_TEAM_REVIEW_ENABLED = 'true';
  return site;
};
async function requestReview(site, path = ownerPath, email = site.player.email) {
  const { submit, body } = await site.open(path, site.owner);
  assert.match(body, /Review one account/);
  const preview = await submit('review', { email });
  const review = await preview.text();
  assert.equal(preview.status, 200, review.slice(0, 140));
  assert.match(review, /Review expires/);
  assert.ok(!review.includes(email));
  const confirmation = command(review);
  assert.ok(confirmation);
  const confirm = () => submit('confirm', { confirmation, email });
  return { confirm, confirmation, review, submit };
}
const audit = (site) => site.portal.db.prepare('SELECT * FROM tenant_admin_decisions ORDER BY rowid').all();

test('the owner controls only explicitly enabled administrator assignments', async (t) => {
  const site = await setupEnrollment(t, ['055-tenant-admin-decisions']);
  const { get, env, player, portal } = site;
  assert.equal((await get(ownerPath)).status, 404);
  assert.equal((await get(picker, player.cookie)).status, 404);
  env.GREENPUT_TEAM_REVIEW_ENABLED = '1';
  assert.equal((await get(ownerPath)).status, 404);
  env.GREENPUT_TEAM_REVIEW_ENABLED = 'true';
  assert.equal((await get(ownerPath, player.cookie)).status, 403);
  const secondary = await site.signed('other@example.com');
  assert.equal((await get(ownerPath, secondary)).status, 403);
  assert.equal((await get('admin.greenput.com/team')).status, 404);
  assert.equal((await get(ownerPath + '?email=1')).status, 404);
  assert.match(await (await get('admin.basenative.com')).text(), /href="\/team"/);
  const { submit } = await site.open(ownerPath, site.owner);
  assert.equal((await submit('review', { email: player.email })).status, 409);
  env.GREENPUT_ADMIN_HANDOFF_ENABLED = 'true';
  assert.equal(
    (await submit('review', { email: player.email }, { origin: 'https://admin.t4bs.com' })).status,
    403,
  );
  assert.equal((await submit('review', { email: player.email, role: 'owner' })).status, 400);
  assert.equal((await submit('review', { email: player.email, csrf: 'missing' })).status, 403);
  assert.equal((await submit('review', { email: player.email, siteId: 'greenput' })).status, 400);
  assert.equal((await submit('review', { email: portal.account('pending', false).email })).status, 409);
  assert.equal((await submit('review', { email: 'unknown@example.com' })).status, 409);
  assert.deepEqual(audit(site), []);
  assert.equal((await get(picker, '')).status, 401);
  assert.equal((await get(picker + '?site=all', player.cookie)).status, 404);
  assert.equal((await site.run(picker, { method: 'POST' })).status, 405);
  assert.equal((await get('app.greenput.com', player.cookie)).status, 404);
  assert.equal((await get('account.greenput.com', player.cookie)).status, 404);
});

test('a verified identity sees only assigned workspaces and loses delegated access at revocation', async (t) => {
  const site = await setup(t);
  const { get, env, player, portal, admin } = site;
  portal.assign('basenative', player.subject, 'developer');
  portal.assign('greenput', player.subject, 'admin');
  const workspaces = async (who) => {
    const response = await get(picker, who.cookie);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
    const html = await response.text();
    assert.ok(!html.includes(who.email) && !html.includes(who.token));
    return html;
  };
  assert.match(await workspaces(player), /no active administrator assignments/);
  assert.match(await workspaces(admin), /no active administrator assignments/);
  assert.equal((await get(issuer + '/join/t4bs', admin.cookie)).status, 404);
  const change = await requestReview(site);
  assert.match(change.review, /Grant BaseNative/);
  assert.equal((await get(ownerPath)).status, 200);
  assert.deepEqual(audit(site), []);
  assert.equal((await change.confirm()).status, 200);
  assert.equal((await change.confirm()).status, 409);
  assert.match(await workspaces(player), /BaseNative administration/);
  assert.doesNotMatch(await workspaces(player), /T4BS administration|GreenPut administration/);
  assert.doesNotMatch(await workspaces(admin), /BaseNative administration/);
  const join = await site.open(developerPath, player.cookie);
  assert.match(join.body, /Assigned workspaces/);
  const handoff = await join.submit('admin');
  const consent = await handoff.text();
  assert.match(consent, /action="https:\/\/admin\.basenative\.com\/api\/session\/claim"/);
  assert.doesNotMatch(consent, /name="csrf"|name="command"|href="\/logout"|Signed in as/);
  const proof = consent.match(/name="proof" value="([^"]+)"/)[1];
  const claimed = await site.run('admin.basenative.com/api/session/claim', {
    method: 'POST',
    headers: { origin: 'https://' + issuer },
    body: new URLSearchParams({ proof }),
  });
  assert.equal(claimed.status, 303);
  const cookie = claimed.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('admin.basenative.com', cookie)).status, 200);
  assert.equal((await get(ownerPath, cookie)).status, 403);
  const delegated = await (await get('admin.basenative.com', cookie)).text();
  assert.match(delegated, /action="\/api\/session\/logout"/);
  assert.doesNotMatch(delegated, /href="\/(team|logout)"|Signed in as/);
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  assert.equal((await get('admin.greenput.com/provision', cookie)).status, 403);
  assert.equal((await get('admin.greenput.com/provision', player.cookie)).status, 403);
  const revoke = await requestReview(site);
  assert.match(revoke.review, /End BaseNative/);
  assert.equal((await revoke.confirm()).status, 200);
  assert.equal((await get('admin.basenative.com', cookie)).status, 403);
  assert.match(await workspaces(player), /no active administrator assignments/);
  assert.equal((await get('admin.basenative.com/api/session/current', cookie)).status, 401);
  assert.equal((await join.submit('admin')).status, 403);
  assert.equal((await get(developerPath, player.cookie)).status, 403);
  assert.equal(portal.db.prepare("SELECT revoked_at FROM tenant_memberships WHERE role='developer' AND consumer_id=?")
    .get(player.subject).revoked_at, null);
  // Give the new assignment its own epoch even on a coarse test clock.
  const regrantAt = Date.now() + 100;
  t.mock.method(Date, 'now', () => regrantAt);
  assert.equal((await (await requestReview(site)).confirm()).status, 200);
  assert.equal((await get('admin.basenative.com', cookie)).status, 403);
  const rows = audit(site);
  assert.deepEqual(
    rows.map((x) => x.decision),
    ['grant', 'revoke', 'grant'],
  );
  assert.ok(
    rows.every(
      (x) =>
        x.actor_id === env.GREENPUT_OWNER_ID && x.consumer_id === player.subject && x.site_id === 'basenative',
    ),
  );
  assert.equal(rows[0].grant_epoch, rows[1].grant_epoch);
  assert.ok(rows[2].grant_epoch > rows[0].grant_epoch);
});

test('confirmation binds the granting owner, exact subject, tenant, prior decision and five-minute review', async (t) => {
  const site = await setup(t);
  const { player, admin, portal, env } = site;
  const { confirm, confirmation, submit } = await requestReview(site);
  const otherForm = await site.open(other, site.owner);
  assert.equal(otherForm.response.status, 404);
  assert.equal((await otherForm.submit('confirm', { confirmation, email: player.email })).status, 404);
  assert.equal((await submit('confirm', { confirmation, email: admin.email })).status, 409);
  const actor = env.GREENPUT_OWNER_ID;
  env.GREENPUT_OWNER_ID = 'changed-mapping';
  assert.equal((await confirm()).status, 409);
  env.GREENPUT_OWNER_ID = actor;
  portal.db
    .prepare('UPDATE consumer_accounts SET email_verified_at=? WHERE id=?')
    .run('2026-01-01', player.subject);
  assert.equal((await confirm()).status, 409);
  const later = await requestReview(site);
  const clock = t.mock.method(Date, 'now', () => Number(later.confirmation.split('.')[0]));
  assert.equal((await later.confirm()).status, 409);
  clock.mock.restore();
  const fresh = await requestReview(site);
  portal.assign('basenative', player.subject, 'admin');
  assert.equal((await fresh.confirm()).status, 409);
  assert.deepEqual(audit(site), []);
  env.GREENPUT_ADMIN_HANDOFF_ENABLED = 'false';
  portal.db.prepare('UPDATE consumer_accounts SET email_verified_at=NULL WHERE id=?').run(player.subject);
  assert.equal((await (await requestReview(site)).confirm()).status, 200);
  assert.deepEqual(
    audit(site).map((x) => x.decision),
    ['revoke'],
  );
});

test('a conflicting review during the write does not replace an assignment or leave a false decision', async (t) => {
  const site = await setup(t);
  const { portal, player } = site;
  const { confirm } = await requestReview(site);
  const batch = portal.DB.batch;
  portal.DB.batch = (ops) => {
    portal.assign('basenative', player.subject, 'admin');
    return batch(ops);
  };
  assert.equal((await confirm()).status, 409);
  const actual = portal.db
    .prepare("SELECT granted_by FROM tenant_memberships WHERE site_id='basenative'")
    .get();
  assert.equal(actual.granted_by, 'operator');
  assert.deepEqual(audit(site), []);
});



test('site preparation and team review share the owner layout but retain distinct launches and forms', async t => {
  const site = await setupEnrollment(t, ['055-tenant-admin-decisions']);
  const { env, open, get, owner, db } = site;
  const preparation = 'admin.greenput.com/provision';
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  const draft = await open(preparation, owner);
  assert.equal(draft.response.status, 200);
  assert.match(draft.response.headers.get('set-cookie'), /^__Host-preparation=/);
  assert.equal((await get(ownerPath)).status, 404);
  env.GREENPUT_TEAM_REVIEW_ENABLED = 'true';
  const team = await open(ownerPath, owner);
  assert.equal(team.response.status, 200);
  assert.match(team.response.headers.get('set-cookie'), /^__Host-enrollment=/);
  for (const html of [draft.body, team.body]) {
    assert.match(html, /class="revision-workspace"/);
    assert.doesNotMatch(html, /Signed in as|owner@example.com|<bdi>undefined/);
  }
  assert.equal((await draft.submit('review', { email: site.player.email })).status, 400);
  assert.equal((await team.submit('stage', { revision: 0 })).status, 400);
  delete env.GREENPUT_PROVISIONING_ENABLED;
  assert.equal((await get(preparation)).status, 404);
  assert.equal((await get(ownerPath)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tenant_site_preparations').get().n, 0);
  assert.deepEqual(audit(site), []);
});
