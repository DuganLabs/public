import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveExperience } from '../src/experiences.js';
import { createRegistrationStore, resolveExperiencePrincipal } from '../src/invitations.js';
import { tenantSessionRoutes } from '../src/handoff.js';
import { registrationDb } from './registration-d1.mjs';

const issuer = 'account.greenput.com';
const host = 'play.t4bs.com';
const issueKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

function setup(t) {
  const portal = registrationDb(t, ['053-tenant-handoffs']);
  const player = portal.account('player');
  const store = createRegistrationStore(portal.DB);
  const context = { portal, store, sessionKey: issueKey() };
  const call = (domain, action, body, headers) => tenantSessionRoutes(
    new Request('https://' + domain + '/api/session/' + action, {
      method: body ? 'POST' : 'GET', headers, body,
    }), { ...context, tenant: resolveExperience(domain).tenant },
  );
  const start = (hostname = host) => call(issuer, 'authorize', JSON.stringify({ hostname }), {
    cookie: player.cookie, origin: 'https://' + issuer, 'content-type': 'application/json',
  });
  const claim = (proof, target = host, source = issuer) =>
    call(target, 'claim', new URLSearchParams({ proof }), { origin: 'https://' + source });
  const current = (cookie, target = host) => call(target, 'current', null, { cookie });
  const logout = (cookie) => call(host, 'logout', '{}', { origin: 'https://' + host, cookie });
  return { context, portal, player, start, claim, current, logout };
}

test('authorization requires the exact destination, verified session and explicit current role', async (t) => {
  const { start, player, portal, context } = setup(t);
  assert.equal((await start()).status, 403);
  portal.assign('t4bs', player.subject, 'player');
  for (const invalid of [host + '.example.com', 'https://' + host, host + ':443',
    'app.pendingbusiness.com', 'private.t4bs.com', 'admin.t4bs.com', 'account.basenative.com']) {
    assert.equal((await start(invalid)).status, 403);
  }
  context.sessionKey = undefined;
  assert.equal((await start()).status, 503);
  context.sessionKey = issueKey();
  portal.db.exec('UPDATE consumer_accounts SET email_verified_at=NULL');
  assert.equal((await start()).status, 401);
});

test('proof and host session are single-purpose, isolated, expiring and checked against current grants', async (t) => {
  const { start, claim, current, player, portal, context } = setup(t);
  portal.assign('t4bs', player.subject, 'player');
  const response = await start();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { action, proof } = await response.json();
  assert.equal(action, 'https://' + host + '/api/session/claim');
  assert.equal((await claim(proof, 'account.t4bs.com')).status, 403);
  assert.equal((await claim(proof, host, 'example.com')).status, 403);
  const attempts = await Promise.all([claim(proof), claim(proof)]);
  assert.deepEqual(attempts.map((result) => result.status).sort(), [303, 403]);
  const success = attempts.find((result) => result.status === 303);
  assert.equal(success.headers.get('location'), '/');
  const header = success.headers.get('set-cookie');
  assert.match(header, /^__Host-gp-tenant=[a-zA-Z0-9_-]+; Secure; HttpOnly; SameSite=Lax; Path=\/; Max-Age=900$/);
  const cookie = header.split(';')[0];
  const snapshot = JSON.stringify(portal.db.prepare('SELECT * FROM tenant_handoffs').all());
  for (const value of [proof, player.email, player.token, cookie.split('=')[1]]) assert.ok(!snapshot.includes(value));
  assert.equal((await current(cookie, 'account.t4bs.com')).status, 401);
  assert.equal((await current(cookie + '; ' + cookie)).status, 401);
  assert.equal((await current(cookie)).status, 200);
  const request = new Request('https://' + host, { headers: { cookie } });
  const identity = await resolveExperiencePrincipal(request, resolveExperience(host).tenant, context);
  assert.deepEqual(identity.memberships, [{ siteId: 't4bs', role: 'player', active: true }]);
  assert.ok(!Object.hasOwn(identity, 'email'));
  const original = context.sessionKey;
  context.sessionKey = issueKey();
  assert.equal((await current(cookie)).status, 401);
  context.sessionKey = original;
  portal.db.exec("UPDATE tenant_memberships SET revoked_at=1,revoked_by='operator'");
  assert.equal((await current(cookie)).status, 401);
});

test('global logout, local logout, expiry and unverified identities invalidate access', async (t) => {
  const { start, claim, current, player, portal, logout } = setup(t);
  portal.assign('t4bs', player.subject, 'player');
  const issue = async () => (await (await start()).json()).proof;
  const session = async () => (await claim(await issue())).headers.get('set-cookie').split(';')[0];
  const expired = await issue();
  portal.db.exec('UPDATE tenant_handoffs SET issued_at=1,expires_at=2');
  assert.equal((await claim(expired)).status, 403);
  const first = await session();
  assert.equal((await logout(first)).status, 303);
  assert.equal((await current(first)).status, 401);
  const second = await session();
  const notClaimed = await issue();
  portal.tokens.delete('portal:' + player.token);
  assert.equal((await current(second)).status, 401);
  assert.equal((await claim(notClaimed)).status, 403);
  const scrubbed = portal.db.prepare('SELECT COUNT(*) AS total FROM tenant_handoffs WHERE sealed_session IS NULL').get();
  assert.equal(scrubbed.total, 2);
});
