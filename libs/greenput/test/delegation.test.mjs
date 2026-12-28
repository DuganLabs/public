import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExperienceRegistry, TENANT_EXPERIENCES } from '../src/experiences.js';
import { createRegistrationStore, resolveExperiencePrincipal } from '../src/invitations.js';
import { tenantSessionRoutes } from '../src/handoff.js';
import { ownerAssignments, teamAvailable } from '../src/assignments.js';
import { registrationDb } from './registration-d1.mjs';

const admin = 'admin.t4bs.com';
const issuer = 'https://account.greenput.com';
const forbidden = { status: 403 };

function setup(t, registry = TENANT_EXPERIENCES) {
  const portal = registrationDb(t, ['053-tenant-handoffs', '055-tenant-admin-decisions']);
  const editor = portal.account('editor');
  const store = createRegistrationStore(portal.DB, { registry });
  const tenant = registry.t4bs;
  const context = { portal, store, registry, adminEnabled: true,
    sessionKey: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))) };
  const start = (hostname = admin, action = 'authorize-admin', origin = issuer) =>
    tenantSessionRoutes(new Request(issuer + '/api/session/' + action, {
      method: 'POST', headers: { origin, cookie: editor.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ hostname }),
    }), { ...context, tenant: registry.greenput });
  const claim = (proof, target = admin) =>
    tenantSessionRoutes(new Request('https://' + target + '/api/session/claim', {
      method: 'POST', headers: { origin: issuer }, body: new URLSearchParams({ proof }),
    }), { ...context, tenant: registry[target.split('.')[1]] });
  const principal = (cookie, origin = 'https://' + admin) =>
    resolveExperiencePrincipal(new Request(origin, { headers: { cookie } }), tenant, context);
  async function signIn() {
    const proof = await start();
    assert.equal(proof.status, 200);
    const response = await claim((await proof.json()).proof);
    assert.equal(response.status, 303);
    return response.headers.get('set-cookie').split(';')[0];
  }
  return { portal, tenant, editor, context, principal, start, claim, signIn };
}

test('only the two canonical contracts and an explicit active admin grant allow editor handoff', async t => {
  const { portal, editor, context, start, principal } = setup(t);
  for (const role of ['owner','player','developer','employee','contributor','consumer']) {
    portal.assign('t4bs', editor.subject, role);
    assert.equal((await start()).status, 403);
  }
  for (const tenant of Object.values(TENANT_EXPERIENCES)) {
    portal.assign(tenant.siteId, editor.subject, 'admin');
    const host = 'admin.' + tenant.domain;
    assert.equal((await start(host, 'authorize')).status, 403);
    assert.equal((await start(host)).status, ['t4bs', 'basenative'].includes(tenant.siteId) ? 200 : 403);
  }
  for (const host of ['private.t4bs.com','play.t4bs.com','account.t4bs.com',admin + ':443',admin + '.example.com']) {
    assert.equal((await start(host)).status, 403);
  }
  assert.equal((await start(admin, 'authorize-admin', 'https://example.com')).status, 403);
  assert.equal(await principal(editor.cookie), null);
  context.adminEnabled = false;
  assert.equal((await start()).status, 403);

  const registry = createExperienceRegistry(['greenput','t4bs','hipowerinc'].map(siteId => ({
    siteId, domain: siteId + '.com', registration: 'invite-only',
  })));
  const other = setup(t, registry);
  for (const id of ['t4bs','hipowerinc']) {
    other.portal.assign(id, other.editor.subject, 'admin');
    assert.equal((await other.start('admin.' + id + '.com')).status, 403);
  }
});

test('claim and session recheck live assignments, origin, verification and explicit delegation', async t => {
  const { portal, tenant, editor, context, start, claim, principal, signIn } = setup(t);
  portal.assign('t4bs', editor.subject, 'admin');
  portal.assign('t4bs', editor.subject, 'player');
  const { proof } = await (await start()).json();
  assert.equal((await claim(proof, 'admin.basenative.com')).status, 403);
  assert.equal((await claim(proof, 'account.t4bs.com')).status, 403);
  context.adminEnabled = false;
  assert.equal((await claim(proof)).status, 403);
  context.adminEnabled = true;
  portal.db.exec("UPDATE tenant_memberships SET granted_at=granted_at-1 WHERE role='admin'");
  assert.equal((await claim(proof)).status, 403);
  const cookie = await signIn();
  const identity = await principal(cookie);
  assert.deepEqual(identity, { subject: editor.subject, verified: true,
    memberships: [{ siteId: 't4bs', active: true, role: 'admin' }] });
  for (const origin of ['http://' + admin, 'https://' + admin + ':8443', 'https://account.t4bs.com',
    'https://play.t4bs.com', 'https://private.t4bs.com', 'https://admin.basenative.com']) {
    assert.equal(await principal(cookie, origin), null);
  }
  context.adminEnabled = false;
  assert.equal(await principal(cookie), null);
  context.adminEnabled = true;

  // An administrator can review eligible recipients, but a revocation
  // during the separate eligibility lookup must stop the write.
  const recipientKey = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  let revokeDuringReview = false;
  const invitations = createRegistrationStore(portal.DB, {
    recipientKey, canInvite: async () => {
      if (revokeDuringReview) portal.db.exec("UPDATE tenant_memberships SET revoked_at=1,revoked_by='owner' WHERE role='admin'");
      return true;
    },
  });
  const [pending] = await invitations.review(tenant, identity, { emails: ['candidate@example.com'] });
  assert.ok(pending.id);

  revokeDuringReview = true;
  await assert.rejects(invitations.approve(tenant, identity, pending.id, pending.email), forbidden);
  assert.equal(portal.db.prepare('SELECT status FROM tenant_invitations WHERE id=?').get(pending.id).status, 'review');
  assert.equal(await principal(cookie), null);
  assert.equal((await start()).status, 403);
  portal.db.exec("UPDATE tenant_memberships SET revoked_at=NULL,revoked_by=NULL,granted_at=granted_at-1 WHERE role='admin'");
  assert.equal(await principal(cookie), null);
  const next = await signIn();
  portal.db.exec("UPDATE consumer_accounts SET email_verified_at='2025-01-01T00:00:00.000Z'");
  assert.equal(await principal(next), null);
  const active = await signIn();
  portal.tokens.clear();
  assert.equal(await principal(active), null);
});

async function ownerReview(t) {
  const site = setup(t);
  const recipientKey = await crypto.subtle.generateKey(
    { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify'],
  );
  const assignments = ({ tenant = site.tenant, ...changes } = {}) => ownerAssignments({
    tenant, portal: site.portal, recipientKey, adminEnabled: true, teamEnabled: true,
    principal: { subject: 'primary-owner', owner: true, verified: true,
      memberships: [{ siteId: tenant.siteId, role: 'owner', active: true }] },
    ...changes,
  });
  return { ...site, assignments };
}

test('only a reviewed owner assignment grants admin access, and revocation invalidates the handoff', async t => {
  const { editor, portal, start, signIn, principal, assignments } = await ownerReview(t);
  for (const tenant of Object.values(TENANT_EXPERIENCES)) {
    assert.equal(teamAvailable(tenant, true), ['t4bs', 'basenative'].includes(tenant.siteId));
    assert.throws(() => assignments({ tenant, teamEnabled: false }), forbidden);
  }
  assert.throws(() => assignments({ principal: editor }), forbidden);
  const team = assignments();
  const grant = await team.review(editor.email);
  assert.equal(grant.decision, 'grant');
  assert.equal((await start()).status, 403);
  assert.deepEqual(await team.activity(), []);
  assert.equal(await team.confirm(editor.email, grant.confirmation), 'grant');
  await assert.rejects(team.confirm(editor.email, grant.confirmation), { status: 409 });
  const cookie = await signIn();
  assert.deepEqual((await principal(cookie)).memberships, [{ siteId: 't4bs', role: 'admin', active: true }]);
  // Revocation remains available when new handoffs are disabled.
  const closed = assignments({ adminEnabled: false });
  const revoke = await closed.review(editor.email);
  assert.equal(await closed.confirm(editor.email, revoke.confirmation), 'revoke');
  assert.equal(await principal(cookie), null);
  assert.equal((await start()).status, 403);
  await assert.rejects(closed.review(editor.email), { status: 409 });
  assert.deepEqual((await team.activity()).map(row => row.decision).sort(), ['grant', 'revoke']);
  assert.equal(portal.db.prepare('SELECT COUNT(*) AS n FROM tenant_memberships WHERE revoked_at IS NULL').get().n, 0);
});

test('assignment review expires and conflicts leave the original operator and audit intact', async t => {
  const { portal, editor, assignments } = await ownerReview(t);
  const team = assignments();
  const review = await team.review(editor.email);
  const conflict = { status: 409 };
  const other = portal.account('other');
  await assert.rejects(team.confirm(other.email, review.confirmation), conflict);
  const elsewhere = assignments({ tenant: TENANT_EXPERIENCES.basenative });
  await assert.rejects(elsewhere.confirm(editor.email, review.confirmation), conflict);
  const clock = t.mock.method(Date, 'now', () => review.expires);
  await assert.rejects(team.confirm(editor.email, review.confirmation), conflict);
  clock.mock.restore();
  const next = await team.review(editor.email);
  const batch = portal.DB.batch;
  portal.DB.batch = statements => {
    portal.assign('t4bs', editor.subject, 'admin');
    return batch(statements);
  };
  await assert.rejects(team.confirm(editor.email, next.confirmation), conflict);
  assert.equal(portal.db.prepare("SELECT granted_by FROM tenant_memberships WHERE site_id='t4bs'").get().granted_by, 'operator');
  assert.deepEqual(await team.activity(), []);
});
