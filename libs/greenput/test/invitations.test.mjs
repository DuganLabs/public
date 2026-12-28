import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signOwnerSession } from '@duganlabs/basenative/auth/webauthn';
import { d1 } from '../../../services/leads/test/_d1.mjs';
import { invitationCandidates } from '../../../services/leads/src/invitation-candidates.js';
import { canAccessExperience, createExperienceRegistry, tenantExperience } from '../src/experiences.js';
import {
  createRegistrationStore, registrationRoutes, resolvePortalIdentity,
  resolveExperiencePrincipal, invitationLeadSource,
} from '../src/invitations.js';
import { registrationDb } from './registration-d1.mjs';

const game = tenantExperience('t4bs');
const docs = tenantExperience('basenative');
const accountOrigin = 'https://account.greenput.com';

async function fixture(t) {
  const portal = registrationDb(t);
  const { DB, db, account, assign } = portal;
  const leads = d1();
  t.after(() => leads.db.close());
  const leadSource = invitationLeadSource({
    fetch: (url, options) => invitationCandidates(new Request(url, options), { DB: leads.DB }, new URL(url)),
  });
  const key = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  let now = Date.now();
  const store = createRegistrationStore(DB, { recipientKey: key, ...leadSource, clock: () => now });
  const player = account('player');
  const guest = account('guest');
  const admin = account('admin');
  assign('t4bs', admin.subject, 'admin');
  const actor = await store.principal(game, admin);
  function post(who, path, data, options = {}) {
    const { origin = accountOrigin, cookie = who.cookie, query = '' } = options;
    return registrationRoutes(new Request(accountOrigin + '/api/registration/' + path + query, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie, origin }, body: JSON.stringify(data),
    }), { portal, store });
  }
  return { portal, db, leads: leads.db, store, actor, player, guest, admin, post, tick: (at) => { now = at; } };
}

test('registration reuses verified global identities and never grants administration', async (t) => {
  const { portal, store, post, player, db } = await fixture(t);
  const unverified = portal.account('unverified', false);
  const call = (who, options) => post(who, 'basenative/register', {}, options);
  assert.equal((await call(unverified)).status, 401);
  assert.equal((await call(player, { cookie: '' })).status, 401);
  assert.equal((await call(player, { cookie: player.cookie + '; ' + player.cookie })).status, 401);
  assert.equal((await call(player, { origin: 'https://example.com' })).status, 403);
  assert.equal((await call(player, { query: '?subject=admin' })).status, 404);
  assert.equal((await post(player, 'basenative/register', { role: 'admin' })).status, 400);
  assert.equal((await post(player, 'basenative/register', { email: 'x'.repeat(17000) })).status, 413);
  assert.equal((await post(player, 't4bs/register', {})).status, 403);
  assert.equal((await post(player, 'pendingbusiness/register', {})).status, 403);
  assert.equal((await post(player, 't4bs/list', {})).status, 403);
  const denied = await call(player);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  const principal = await store.principal(docs, player);
  assert.equal(canAccessExperience(docs, 'account.basenative.com', principal), false);
  assert.equal(canAccessExperience(docs, 'admin.basenative.com', principal), false);
  assert.equal(canAccessExperience(game, 'play.t4bs.com', principal), false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tenant_memberships WHERE consumer_id = ?').get(player.subject).n, 0);

  const request = (host) => new Request('https://' + host, { headers: { cookie: player.cookie } });
  assert.equal(await resolvePortalIdentity(request('account.basenative.com'), portal), null);
  assert.equal((await resolvePortalIdentity(request('api.greenput.com'), portal)).subject, player.subject);
  portal.tokens.set('portal:' + player.token, JSON.stringify({ customerId: player.subject, email: player.email }));
  assert.equal((await call(player)).status, 401, 'legacy customer sessions cannot enroll');
  portal.tokens.set('portal:' + player.token, JSON.stringify({ consumerId: player.subject, email: unverified.email }));
  assert.equal((await call(player)).status, 401, 'stale session identity');
});

test('open enrollment remains explicitly opt-in on a synthetic tenant only', async t => {
  const registry = createExperienceRegistry([{ siteId: 'sample', domain: 'example.test',
    registration: 'open', registrationRole: 'developer' }]);
  const portal = registrationDb(t);
  const store = createRegistrationStore(portal.DB, { registry });
  const user = portal.account('example');
  const register = () => registrationRoutes(new Request(accountOrigin + '/api/registration/sample/register', {
    method: 'POST', headers: { origin: accountOrigin, cookie: user.cookie, 'content-type': 'application/json' },
    body: '{}',
  }), { portal, store, registry });
  const ok = await register();
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, memberships: [{ siteId: 'sample', role: 'developer', active: true }] });
  assert.equal((await register()).status, 200);
  assert.equal(portal.db.prepare('SELECT COUNT(*) AS n FROM tenant_memberships').get().n, 1);
  const principal = await store.principal(registry.sample, user);
  assert.equal(canAccessExperience(registry.sample, 'account.example.test', principal), true);
  assert.equal(canAccessExperience(registry.sample, 'admin.example.test', principal), false);
  portal.db.exec("UPDATE tenant_memberships SET revoked_at = 1, revoked_by = 'operator'");
  assert.equal((await register()).status, 403, 'open registration never reactivates revoked roles');
});

test('only a reviewed developer invitation or assignment grants membership, never legacy self-enrollment', async t => {
  const { portal, store, post, player, guest, admin, db } = await fixture(t);
  db.prepare(`INSERT INTO tenant_memberships (site_id, consumer_id, role, source, granted_at, granted_by)
    VALUES ('basenative', ?, 'developer', 'open', 1, ?)`).run(guest.subject, guest.subject);
  assert.deepEqual((await store.principal(docs, guest)).memberships, []);
  portal.assign('basenative', admin.subject, 'admin');
  assert.equal((await post(admin, 'basenative/review', { emails: [player.email] })).status, 403);
  const owner = { owner: true, verified: true, subject: 'primary',
    memberships: [{ siteId: 'basenative', role: 'owner', active: true }] };
  const [{ id }] = await store.review(docs, owner, { emails: [player.email] });
  const { token } = await store.approve(docs, owner, id, player.email);
  assert.equal((await post(guest, 'basenative/accept', { token })).status, 409);
  assert.equal((await post(player, 't4bs/accept', { token })).status, 409);
  const accepted = await post(player, 'basenative/accept', { token });
  assert.equal(accepted.status, 200);
  assert.deepEqual((await accepted.json()).memberships, [{ siteId: 'basenative', role: 'developer', active: true }]);
  assert.equal((await post(player, 'basenative/accept', { token })).status, 409);
  const access = async host => canAccessExperience(docs, host + '.basenative.com', await store.principal(docs, player));
  assert.equal(await access('account'), true);
  assert.equal(await access('admin'), false);
  assert.equal(await access('private'), false);
  db.prepare("UPDATE tenant_memberships SET revoked_at=1, revoked_by='operator' WHERE consumer_id=?").run(player.subject);
  assert.equal(await access('account'), false);
  assert.equal((await post(player, 'basenative/register', {})).status, 403);
  assert.equal(db.prepare('SELECT source FROM tenant_memberships WHERE consumer_id=?').get(guest.subject).source, 'open');
});

test('owner-only requires an explicit primary owner and the existing verified passkey session', async () => {
  const tenant = tenantExperience('pendingbusiness');
  const ownerEnv = {
    OWNER_EMAILS: 'primary@example.com,secondary@example.com',
    TEST_OWNER_EMAILS: 'reader@example.com',
    OWNER_AUTH_SECRET: crypto.randomUUID(),
  };
  async function lookup(name, host = 'app.pendingbusiness.com') {
    const token = await signOwnerSession(name + '@example.com', ownerEnv.OWNER_AUTH_SECRET);
    const req = new Request('https://' + host, { headers: { cookie: 'dl_owner_session=' + token } });
    return resolveExperiencePrincipal(req, tenant, { ownerEnv, ownerSubject: 'primary-subject' });
  }
  assert.equal(await lookup('secondary'), null);
  assert.equal(await lookup('reader'), null);
  assert.equal(await lookup('primary', 'app.greenput.com'), null);
  const principal = await lookup('primary');
  assert.equal(canAccessExperience(tenant, 'app.pendingbusiness.com', principal), true);
  assert.equal(JSON.stringify(principal).includes('@'), false);
});

test('bulk imports require separate review and approval, match the verified recipient and consume once', async (t) => {
  const { admin, player, guest, post, store, actor, db } = await fixture(t);
  const emails = [player.email, player.email.toUpperCase(), guest.email];
  assert.equal((await post(player, 't4bs/review', { emails })).status, 403);
  assert.equal((await post(admin, 't4bs/review', { emails: [...emails, 'bad'] })).status, 400);
  assert.equal((await post(admin, 't4bs/review', { emails, leadIds: [2] })).status, 400);
  const submitted = await post(admin, 't4bs/review', { emails });
  assert.equal(submitted.status, 200);
  const { result } = await submitted.json();
  assert.equal(result.length, 2);
  const { id } = result.find((candidate) => candidate.email === player.email);
  assert.deepEqual(await store.review(game, actor, { emails }), []);
  assert.equal(canAccessExperience(game, 'play.t4bs.com', await store.principal(game, player)), false);
  assert.equal((await post(admin, 't4bs/approve', { id, email: guest.email })).status, 409);
  const issue = await post(admin, 't4bs/approve', { id, email: player.email });
  assert.equal(issue.status, 200);
  const { token } = (await issue.json()).result;
  const stored = JSON.stringify(db.prepare('SELECT * FROM tenant_invitations').all());
  assert.ok(!stored.includes(token) && !stored.includes('@'));
  assert.equal((await post(admin, 't4bs/approve', { id, email: player.email })).status, 409);
  assert.equal((await post(guest, 't4bs/accept', { token })).status, 409);
  assert.equal((await post(player, 'basenative/accept', { token })).status, 409);
  const race = await Promise.all([post(player, 't4bs/accept', { token }), post(player, 't4bs/accept', { token })]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const principal = await store.principal(game, player);
  assert.equal(canAccessExperience(game, 'play.t4bs.com', principal), true);
  assert.equal(canAccessExperience(game, 'admin.t4bs.com', principal), false);
  assert.equal((await store.principal(docs, player)).memberships.length, 0);
  const audit = (await store.list(game, actor)).find((row) => row.id === id);
  assert.equal(audit.status, 'accepted');
  assert.equal(audit.approved_by, admin.subject);
  assert.equal(audit.accepted_by, player.subject);
  assert.doesNotMatch(JSON.stringify(audit), /@|token|hash/);
});

test('waitlist eligibility requires current tenant DOI evidence and is rechecked at approval', async (t) => {
  const { store, actor, leads, player } = await fixture(t);
  const now = new Date().toISOString();
  leads.prepare(`INSERT INTO leads (id,email,source,status,confirmed_at,consent_version,consent_text_hash)
    VALUES (1,?, 't4bs','confirmed',?, 'v2', 'test')`).run(player.email, now);
  const review = () => store.review(game, actor, { leadIds: [1] });
  await assert.rejects(review, /invitation-unavailable/);
  leads.prepare(`INSERT INTO consent_events
    (id,lead_id,source,event,checkbox,turnstile,consent_version,text_hash,method,ref_event_id,created_at)
    VALUES (1,1,'t4bs','submit',1,'pass','v2','test',NULL,NULL,?),
           (2,1,'t4bs','confirm',NULL,NULL,NULL,NULL,'code',1,?)`).run(now, now);
  leads.exec("UPDATE leads SET source = 'boxsized'");
  await assert.rejects(review, /invitation-unavailable/);
  leads.exec("UPDATE leads SET source = 't4bs'");
  const [{ id }] = await review();
  leads.exec("UPDATE leads SET status = 'unsubscribed'");
  await assert.rejects(store.approve(game, actor, id), /invitation-unavailable/);
  await assert.rejects(store.review(game, actor, { emails: [player.email] }), /invitation-unavailable/);
  leads.exec("UPDATE leads SET status = 'confirmed'");
  const { token } = await store.approve(game, actor, id);
  const accepted = await store.accept(game, player, token);
  assert.equal(canAccessExperience(game, 'account.t4bs.com', accepted), true);
});

test('ending a reviewed player grant preserves the accepted invitation and every unrelated role', async t => {
  const { portal, store, actor, post, admin, player, guest, db, tick } = await fixture(t);
  const [{ id }] = await store.review(game, actor, { emails: [player.email] });
  const { token } = await store.approve(game, actor, id, player.email);
  await store.accept(game, player, token);
  const history = () => db.prepare('SELECT * FROM tenant_invitations WHERE id=?').get(id);
  const before = history();
  const body = { email: player.email };
  const review = who => post(who, 't4bs/review-player', body);
  const end = (who, fields) => post(who, 't4bs/end-player', fields);
  assert.equal((await review(player)).status, 403);
  assert.equal((await post(admin, 'basenative/review-player', body)).status, 403);
  assert.equal((await post(admin, 't4bs/review-player', { email: guest.email })).status, 409);
  assert.equal((await post(admin, 't4bs/review-player', body, { origin: 'https://example.com' })).status, 403);
  assert.equal((await post(admin, 't4bs/revoke', { id })).status, 409);
  portal.assign('t4bs', guest.subject, 'owner');
  assert.equal((await review(guest)).status, 403);
  portal.assign('t4bs', guest.subject, 'admin');
  portal.assign('t4bs', player.subject, 'admin');
  portal.assign('basenative', player.subject, 'developer');
  const initial = await review(admin);
  assert.equal(initial.status, 200);
  assert.match(initial.headers.get('cache-control'), /no-store/);
  const { result } = await initial.json();
  assert.deepEqual(Object.keys(result).sort(), ['acceptedAt','confirmation','expiresAt','id']);
  assert.equal(result.id, id);
  assert.equal(result.acceptedAt, before.accepted_at);
  assert.ok(!JSON.stringify(result).includes(player.email) && !JSON.stringify(result).includes(before.claim_id));
  const first = { id, confirmation: result.confirmation };
  assert.equal((await end(guest, first)).status, 409);
  assert.equal((await end(admin, { ...first, role: 'admin' })).status, 400);
  assert.equal((await end(admin, { id })).status, 400);
  tick(result.expiresAt);
  assert.equal((await end(admin, first)).status, 409);
  const second = { id, confirmation: (await (await review(admin)).json()).result.confirmation };
  db.prepare("UPDATE tenant_memberships SET revoked_at=1, revoked_by='owner' WHERE consumer_id=?").run(admin.subject);
  assert.equal((await end(admin, second)).status, 403);
  const { confirmation } = (await (await review(guest)).json()).result;
  const responses = await Promise.all([end(guest, { id, confirmation }), end(guest, { id, confirmation })]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200,409]);
  assert.deepEqual((await responses.find(r => r.status === 200).json()).result, { id, endedAt: result.expiresAt });
  assert.deepEqual(history(), before);
  const audit = db.prepare("SELECT revoked_at, revoked_by FROM tenant_memberships WHERE role='player'").get();
  assert.equal(audit.revoked_at, result.expiresAt);
  assert.equal(audit.revoked_by, guest.subject);
  assert.deepEqual((await store.principal(game, player)).memberships.map(m => m.role), ['admin']);
  assert.deepEqual((await store.principal(docs, player)).memberships.map(m => m.role), ['developer']);
  assert.equal((await review(guest)).status, 409);
  const { result: [record] } = await (await post(guest, 't4bs/list', {})).json();
  assert.equal(record.status, 'accepted');
  assert.equal(record.player_ended_at, result.expiresAt);
  assert.equal((await post(player, 't4bs/accept', { token })).status, 409);
});

test('player review checks current verification and leaves direct and replacement grants intact', async t => {
  const { portal, store, actor, player, guest, db } = await fixture(t);
  portal.assign('t4bs', guest.subject, 'player');
  await assert.rejects(store.reviewPlayer(game, actor, guest.email), { status: 409 });
  const [{ id }] = await store.review(game, actor, { emails: [player.email] });
  const { token } = await store.approve(game, actor, id, player.email);
  await store.accept(game, player, token);
  const { confirmation } = await store.reviewPlayer(game, actor, player.email);
  const finish = () => store.endPlayer(game, actor, id, confirmation);
  db.prepare('UPDATE consumer_accounts SET email=? WHERE id=?').run('changed@example.com', player.subject);
  await assert.rejects(finish(), { status: 409 });
  await assert.rejects(store.reviewPlayer(game, actor, player.email), { status: 409 });
  db.prepare('UPDATE consumer_accounts SET email=? WHERE id=?').run(player.email, player.subject);
  db.prepare('UPDATE consumer_accounts SET email_verified_at=NULL WHERE id=?').run(player.subject);
  await assert.rejects(finish(), { status: 409 });
  db.prepare('UPDATE consumer_accounts SET email_verified_at=? WHERE id=?').run('2025-01-01T00:00:00Z', player.subject);
  await assert.rejects(finish(), { status: 409 });
  const fresh = await store.reviewPlayer(game, actor, player.email);
  db.prepare("UPDATE tenant_memberships SET source='assignment' WHERE consumer_id=?").run(player.subject);
  await assert.rejects(store.endPlayer(game, actor, id, fresh.confirmation), { status: 409 });
  assert.equal(db.prepare('SELECT count(*) AS n FROM tenant_memberships WHERE revoked_at IS NOT NULL').get().n, 0);
});

test('expiry, revocation and failed role writes cannot leave a usable grant', async (t) => {
  const { store, actor, player, tick, db } = await fixture(t);
  async function issue() {
    const [{ id }] = await store.review(game, actor, { emails: [player.email] });
    return store.approve(game, actor, id, player.email);
  }
  const first = await issue();
  await store.revoke(game, actor, first.id);
  await assert.rejects(store.accept(game, player, first.token), /invitation-unavailable/);
  const second = await issue();
  tick(second.expiresAt);
  await assert.rejects(store.accept(game, player, second.token), /invitation-unavailable/);
  assert.deepEqual((await store.list(game, actor)).map((row) => row.status).sort(), ['expired', 'revoked']);
  const third = await issue();
  db.exec("CREATE TRIGGER failed_role BEFORE INSERT ON tenant_memberships BEGIN SELECT RAISE(ABORT, 'test rollback'); END;");
  await assert.rejects(store.accept(game, player, third.token), /test rollback/);
  assert.equal((await store.list(game, actor)).find((row) => row.id === third.id).status, 'approved');
  assert.deepEqual((await store.principal(game, player)).memberships, []);
});
