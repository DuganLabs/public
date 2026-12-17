import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withOwnerSessionProbe, OWNER_SESSION_PROBE_PATH, signOwnerSession, OWNER_SESSION_COOKIE } from '../src/index.js';

// Brief F5: an app Worker on private.<domain> asks the hub, over a service binding, who a
// dl_owner_session cookie belongs to. The hub never shares OWNER_AUTH_SECRET.
const SECRET = 'test-only-secret';
const env = { OWNER_AUTH_SECRET: SECRET, OWNER_EMAILS: 'owner@example.com,second@example.com', TEST_OWNER_EMAILS: 'reader@example.com' };
const site = { fetch: async () => new Response('site') };
const hub = withOwnerSessionProbe(site, { domain: 'pendingbusiness.com' });
const probe = (cookie, method = 'GET', url = 'https://owner.internal' + OWNER_SESSION_PROBE_PATH) =>
  hub.fetch(new Request(url, { headers: { cookie, 'x-owner-method': method } }), env);
const cookieFor = async (email) => `${OWNER_SESSION_COOKIE}=${await signOwnerSession(email, SECRET)}`;

test('probe: the primary owner, a second owner and the read-only test owner', async () => {
  let r = await probe(await cookieFor('owner@example.com'));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, email: 'owner@example.com', role: 'owner', primary: true });
  assert.equal(r.headers.get('cache-control'), 'no-store');
  r = await probe(await cookieFor('second@example.com'));
  assert.deepEqual(await r.json(), { ok: true, email: 'second@example.com', role: 'owner', primary: false });
  r = await probe(await cookieFor('reader@example.com'));
  assert.deepEqual(await r.json(), { ok: true, email: 'reader@example.com', role: 'reader', primary: false });
});

test('probe: the read-only test owner is refused for a write; owners are not', async () => {
  assert.equal((await probe(await cookieFor('reader@example.com'), 'POST')).status, 401);
  assert.equal((await probe(await cookieFor('owner@example.com'), 'DELETE')).status, 200);
});

test('probe: no cookie, a forged cookie, or a stranger is 401', async () => {
  assert.equal((await probe('')).status, 401);
  assert.equal((await probe(`${OWNER_SESSION_COOKIE}=forged.value`)).status, 401);
  assert.equal((await probe(await cookieFor('stranger@example.com'))).status, 401);
  const other = await signOwnerSession('owner@example.com', 'another-secret');
  assert.equal((await probe(`${OWNER_SESSION_COOKIE}=${other}`)).status, 401);
});

test('probe answers only on a *.internal host; public hosts reach the site untouched', async () => {
  const pub = await probe(await cookieFor('owner@example.com'), 'GET', 'https://private.pendingbusiness.com' + OWNER_SESSION_PROBE_PATH);
  assert.equal(await pub.text(), 'site');
  assert.equal((await probe('', 'GET', 'https://owner.internal/other')).status, 404);
});
