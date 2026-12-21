// greenput T17 / brief F15: DSAR client helpers and private.greenput.com/api/dsar/* passkey gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import {
  getDsarDataMap,
  listDsarRequests,
  listDsarAlerts,
  getDsarRequest,
  createDsarRequest,
  dsarRoute,
} from '../src/dsar.js';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const { getPrivateHandler } = await import('../../../services/tenant-site/src/private-hosts.js');
const greenputWorker = getPrivateHandler('greenput');

const ctx = { waitUntil() {}, passThroughOnException() {} };
const SECRET = 'unit-test-dsar-' + '0'.repeat(16);

function makeEnv(calls = []) {
  return {
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    OWNER_AUTH_SECRET: SECRET,
    OWNER_EMAILS: 'owner@example.org',
    TEST_OWNER_EMAILS: 'svc-test-owner@example.org',
    LEADS: {
      fetch: async (url, init = {}) => {
        const u = new URL(String(url));
        const hdrs = init.headers instanceof Headers ? Object.fromEntries(init.headers.entries()) : (init.headers ?? {});
        calls.push({ url: String(url), method: init.method ?? 'GET', headers: hdrs });
        return new Response(JSON.stringify({ ok: true, path: u.pathname }), {
          status: init.method === 'POST' ? 201 : 200,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      },
    },
    UPSTREAM_GREENPUT: { fetch: async () => new Response('LEGACY') },
  };
}

const ownerCookie = async () => OWNER_SESSION_COOKIE + '=' + (await signOwnerSession('owner@example.org', SECRET));
const readerCookie = async () => OWNER_SESSION_COOKIE + '=' + (await signOwnerSession('svc-test-owner@example.org', SECRET));

test('dsar client helpers forward to LEADS service binding', async () => {
  const calls = [];
  const { LEADS } = makeEnv(calls);

  await getDsarDataMap(LEADS);
  await listDsarRequests(LEADS, { status: 'verified', limit: 20 });
  await listDsarAlerts(LEADS);
  await getDsarRequest(LEADS, 'dsar_0123456789abcdef0123456789abcdef');
  await createDsarRequest(LEADS, { requestType: 'access', contact: 'x@example.com' });

  assert.deepEqual(
    calls.map((c) => [c.method, new URL(c.url).pathname]),
    [
      ['GET', '/dsar/data-map'],
      ['GET', '/dsar/requests'],
      ['GET', '/dsar/alerts'],
      ['GET', '/dsar/requests/dsar_0123456789abcdef0123456789abcdef'],
      ['POST', '/dsar/requests'],
    ],
  );
  await assert.rejects(() => getDsarDataMap(null), TypeError);
});

test('private.greenput.com/api/dsar/* enforces private-host only, passkey auth, svc-test-owner read-only (403 on writes), and owner writes', async () => {
  const calls = [];
  const env = makeEnv(calls);

  const apex = await greenputWorker.fetch(new Request('https://greenput.com/api/dsar/requests'), env, ctx);
  assert.equal(apex.status, 404);
  assert.equal(apex.headers.get('cache-control'), 'private, no-store');

  const anon = await greenputWorker.fetch(new Request('https://private.greenput.com/api/dsar/requests'), env, ctx);
  assert.equal(anon.status, 401);
  assert.equal(anon.headers.get('x-robots-tag'), 'noindex, nofollow');

  const uncfg = await dsarRoute(new Request('https://private.greenput.com/api/dsar/data-map'), {});
  assert.equal(uncfg.status, 403);

  const rCookie = await readerCookie();
  for (const path of ['/api/dsar/data-map', '/api/dsar/requests', '/api/dsar/alerts', '/api/dsar/requests/dsar_0123456789abcdef0123456789abcdef']) {
    const r = await greenputWorker.fetch(
      new Request('https://private.greenput.com' + path, { headers: { cookie: rCookie } }),
      env,
      ctx,
    );
    assert.equal(r.status, 200, 'reader GET failed for ' + path);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  }

  const rHead = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/dsar/alerts', { method: 'HEAD', headers: { cookie: rCookie } }),
    env,
    ctx,
  );
  assert.equal(rHead.status, 200);

  for (const writePath of ['/api/dsar/requests', '/api/dsar/requests/dsar_0123456789abcdef0123456789abcdef/erase', '/api/dsar/notices/1/ack']) {
    const w = await greenputWorker.fetch(
      new Request('https://private.greenput.com' + writePath, {
        method: 'POST',
        headers: { cookie: rCookie, 'content-type': 'application/json' },
        body: '{}',
      }),
      env,
      ctx,
    );
    assert.equal(w.status, 403);
    assert.deepEqual(await w.json(), { error: 'read-only' });
  }

  const oCookie = await ownerCookie();
  const oPost = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/dsar/requests', {
      method: 'POST',
      headers: { cookie: oCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ requestType: 'access', contact: 'user@example.com' }),
    }),
    env,
    ctx,
  );
  assert.equal(oPost.status, 201);
  const lastCall = calls[calls.length - 1];
  assert.match(lastCall.headers['x-dsar-actor-id'], /^owner_[0-9a-f]{16}$/);
  assert.doesNotMatch(lastCall.headers['x-dsar-actor-id'], /owner@example\.org/);
});
