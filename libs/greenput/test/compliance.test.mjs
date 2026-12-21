// greenput T19 (brief F17): compliance client helpers and private.greenput.com/api/compliance/* passkey gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import {
  getComplianceRegister,
  getComplianceRopa,
  getSubprocessors,
  getContractorTermsStatus,
  acceptContractorTermsViaBinding,
  complianceRoute,
} from '../src/compliance.js';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const { getPrivateHandler } = await import('../../../services/tenant-site/src/private-hosts.js');
const greenputWorker = getPrivateHandler('greenput');

const ctx = { waitUntil() {}, passThroughOnException() {} };
const SECRET = 'unit-test-compliance-' + '0'.repeat(16);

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
        calls.push({ url: String(url), path: u.pathname + u.search, method: init.method ?? 'GET', headers: hdrs });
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

test('compliance client helpers forward to LEADS service binding', async () => {
  const calls = [];
  const { LEADS } = makeEnv(calls);

  await getComplianceRegister(LEADS);
  await getComplianceRopa(LEADS);
  await getSubprocessors(LEADS);
  await getContractorTermsStatus(LEADS, { tenantId: 1 });
  await acceptContractorTermsViaBinding(LEADS, { contractorId: 1, tcpaGateAck: true, revocationAck: true });

  assert.deepEqual(
    calls.map((c) => c.method + ' ' + c.path),
    [
      'GET /compliance/register',
      'GET /compliance/ropa',
      'GET /compliance/subprocessors',
      'GET /compliance/terms/status?tenantId=1',
      'POST /compliance/terms/accept',
    ],
  );
});

test('complianceRoute: returns null for non-compliance paths and 404 on public apex', async () => {
  const rNull = await complianceRoute(
    new Request('https://private.greenput.com/api/other'),
    makeEnv(),
    { content: { domain: 'greenput.com' } },
  );
  assert.equal(rNull, null);

  const rApex = await greenputWorker.fetch(
    new Request('https://greenput.com/api/compliance/ropa'),
    makeEnv(),
    ctx,
  );
  assert.equal(rApex.status, 404);
});

test('complianceRoute: fails closed when unauthenticated', async () => {
  const r = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/compliance/ropa'),
    makeEnv(),
    ctx,
  );
  assert.equal(r.status, 401);
});

test('complianceRoute: svc-test-owner (reader) can GET/HEAD but POST returns 403 read-only', async () => {
  const calls = [];
  const env = makeEnv(calls);
  const cookie = await readerCookie();

  const rGet = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/compliance/ropa', { headers: { cookie } }),
    env,
    ctx,
  );
  assert.equal(rGet.status, 200);
  assert.equal(rGet.headers.get('cache-control'), 'private, no-store');
  assert.equal(rGet.headers.get('x-robots-tag'), 'noindex, nofollow');

  const rHead = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/compliance/subprocessors', { method: 'HEAD', headers: { cookie } }),
    env,
    ctx,
  );
  assert.equal(rHead.status, 200);

  const rPost = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/compliance/terms/accept', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ contractorId: 1, tcpaGateAck: true, revocationAck: true }),
    }),
    env,
    ctx,
  );
  assert.equal(rPost.status, 403);
  const body = await rPost.json();
  assert.equal(body.error, 'read-only');
  assert.equal(calls.length, 2);
});

test('complianceRoute: owner can GET and POST with opaque hashed actor id (no raw email forwarded)', async () => {
  const calls = [];
  const env = makeEnv(calls);
  const cookie = await ownerCookie();

  const rPost = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/compliance/terms/accept', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ contractorId: 1, tcpaGateAck: true, revocationAck: true }),
    }),
    env,
    ctx,
  );
  assert.equal(rPost.status, 201);
  assert.equal(calls.length, 1);
  assert.match(calls[0].headers['x-compliance-actor-id'], /^owner_[0-9a-f]{16}$/);
  assert.ok(!calls[0].headers['x-compliance-actor-id'].includes('owner@example.org'));
});
