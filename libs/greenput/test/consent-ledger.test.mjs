// greenput T9 / brief F7: consent-ledger client helpers and private.greenput.com/api/consent/* auth/role gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import {
  registerDisclosure,
  getDisclosure,
  recordConsent,
  checkConsent,
  getConsentHistory,
  eraseConsentContacts,
  consentLedgerRoute,
} from '../src/consent-ledger.js';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const { getPrivateHandler } = await import('../../../services/tenant-site/src/private-hosts.js');
const greenputWorker = getPrivateHandler('greenput');

const ctx = { waitUntil() {}, passThroughOnException() {} };
const SECRET = 'unit-test-consent-secret-0123456789';

function makeEnv(calls = []) {
  return {
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    OWNER_AUTH_SECRET: SECRET,
    OWNER_EMAILS: 'owner@example.org',
    TEST_OWNER_EMAILS: 'svc-test-owner@example.org',
    LEADS: {
      fetch: async (url, init = {}) => {
        calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ?? null });
        return new Response(JSON.stringify({ ok: true, allowed: true, decision: 'allow', recordIds: [1] }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' },
        });
      },
    },
    UPSTREAM_GREENPUT: { fetch: async () => new Response('LEGACY') },
  };
}

const ownerCookie = async () => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('owner@example.org', SECRET)}`;
const readerCookie = async () => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('svc-test-owner@example.org', SECRET)}`;

test('client helpers forward requests to the LEADS service binding', async () => {
  const calls = [];
  const { LEADS } = makeEnv(calls);

  await registerDisclosure(LEADS, { versionId: 'v1', text: 'Consent text' });
  await getDisclosure(LEADS, 'v1');
  await recordConsent(LEADS, { subjectId: 'sub_abc', channel: 'email', purpose: 'marketing', eventType: 'grant', disclosureVersionId: 'v1', captureMethod: 'web_form' });
  await checkConsent(LEADS, { subjectId: 'sub_abc', channel: 'email', purpose: 'marketing', sellerId: 'acme' });
  await getConsentHistory(LEADS, { subjectId: 'sub_abc', channel: 'email', limit: 25 });
  await eraseConsentContacts(LEADS, { subjectId: 'sub_abc', reason: 'dsar_erasure' });

  assert.deepEqual(
    calls.map((c) => [c.method, new URL(c.url).pathname]),
    [
      ['POST', '/consent/disclosures'],
      ['GET', '/consent/disclosures/v1'],
      ['POST', '/consent/records'],
      ['POST', '/consent/check'],
      ['GET', '/consent/history'],
      ['POST', '/consent/erase'],
    ],
  );
  await assert.rejects(() => checkConsent(null, { subjectId: 'sub_abc', channel: 'email', purpose: 'marketing' }), TypeError);
});

test('private.greenput.com/api/consent/* enforces private-host only, auth, reader GET/HEAD only, and fail-closed roles', async () => {
  const calls = [];
  const env = makeEnv(calls);

  // 1. Public apex never serves /api/consent/*
  const apex = await greenputWorker.fetch(new Request('https://greenput.com/api/consent/check?subjectId=sub_1&channel=email&purpose=marketing'), env, ctx);
  assert.equal(apex.status, 404);
  assert.equal(apex.headers.get('cache-control'), 'private, no-store');

  // 2. Signed-out private host -> 401
  const anon = await greenputWorker.fetch(new Request('https://private.greenput.com/api/consent/check?subjectId=sub_1&channel=email&purpose=marketing'), env, ctx);
  assert.equal(anon.status, 401);
  assert.equal(anon.headers.get('cache-control'), 'private, no-store');
  assert.equal(anon.headers.get('x-robots-tag'), 'noindex, nofollow');

  // 3. Unconfigured auth -> 403
  const uncfg = await consentLedgerRoute(new Request('https://private.greenput.com/api/consent/check'), {});
  assert.equal(uncfg.status, 403);

  // 4. svc-test-owner (role: reader) may GET and HEAD read endpoints, but every non-GET/HEAD is 403
  const rCookie = await readerCookie();
  const rGet = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/consent/check?subjectId=sub_1&channel=email&purpose=marketing', { headers: { cookie: rCookie } }),
    env,
    ctx,
  );
  assert.equal(rGet.status, 200);
  assert.equal(rGet.headers.get('cache-control'), 'private, no-store');

  const rHead = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/consent/history?subjectId=sub_1', { method: 'HEAD', headers: { cookie: rCookie } }),
    env,
    ctx,
  );
  assert.equal(rHead.status, 200);
  assert.equal(await rHead.text(), '');

  const rPost = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/consent/records', {
      method: 'POST',
      headers: { cookie: rCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ subjectId: 'sub_1' }),
    }),
    env,
    ctx,
  );
  assert.equal(rPost.status, 403);
  assert.equal((await rPost.json()).error, 'read-only');

  const rErase = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/consent/erase', {
      method: 'POST',
      headers: { cookie: rCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ subjectId: 'sub_1' }),
    }),
    env,
    ctx,
  );
  assert.equal(rErase.status, 403);

  // 5. Unknown/missing role (e.g. localhost DEV_ACCESS_EMAIL without role) fails closed with 403
  const missingRole = await consentLedgerRoute(
    new Request('http://localhost:8787/api/consent/check?subjectId=sub_1&channel=email&purpose=marketing'),
    { DEV_ACCESS_EMAIL: 'dev@example.org', LEADS: env.LEADS },
  );
  assert.equal(missingRole.status, 403);
  assert.equal((await missingRole.json()).error, 'forbidden');

  // 6. Owner may POST and GET; unsupported methods return 405
  const oCookie = await ownerCookie();
  const oPost = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/consent/records', {
      method: 'POST',
      headers: { cookie: oCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ subjectId: 'sub_1', channel: 'email', purpose: 'marketing', eventType: 'grant', disclosureVersionId: 'v1', captureMethod: 'web_form' }),
    }),
    env,
    ctx,
  );
  assert.equal(oPost.status, 200);
  assert.equal(oPost.headers.get('cache-control'), 'private, no-store');

  const oDel = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/consent/records', {
      method: 'DELETE',
      headers: { cookie: oCookie },
    }),
    env,
    ctx,
  );
  assert.equal(oDel.status, 405);

  // 7. Missing LEADS binding -> 503
  const noBinding = await consentLedgerRoute(
    new Request('https://private.greenput.com/api/consent/check?subjectId=sub_1', { headers: { cookie: oCookie } }),
    { OWNER_AUTH_SECRET: SECRET, OWNER_EMAILS: 'owner@example.org' },
  );
  assert.equal(noBinding.status, 503);
});
