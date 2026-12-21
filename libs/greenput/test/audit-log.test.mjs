// greenput T13 / brief F11: compliance audit log client helpers and private.greenput.com/api/audit/* passkey gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import {
  listAuditEntries,
  verifyAuditLog,
  exportAuditLog,
  auditLogRoute,
} from '../src/audit-log.js';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const { getPrivateHandler } = await import('../../../services/tenant-site/src/private-hosts.js');
const greenputWorker = getPrivateHandler('greenput');

const ctx = { waitUntil() {}, passThroughOnException() {} };
const SECRET = 'unit-test-audit-secret-0123456789';

function makeEnv(calls = []) {
  return {
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    OWNER_AUTH_SECRET: SECRET,
    OWNER_EMAILS: 'owner@example.org',
    TEST_OWNER_EMAILS: 'svc-test-owner@example.org',
    LEADS: {
      fetch: async (url, init = {}) => {
        const u = new URL(String(url));
        calls.push({ url: String(url), method: init.method ?? 'GET' });
        if (u.pathname === '/audit/export' && u.searchParams.get('format') === 'ndjson') {
          return new Response('{"id":1,"eventCategory":"consent_grant"}\n', {
            status: 200,
            headers: {
              'content-type': 'application/x-ndjson; charset=utf-8',
              'content-disposition': 'attachment; filename="compliance-audit-log.ndjson"',
              'x-audit-head-hash': 'a'.repeat(64),
              'x-audit-valid': 'true',
              'x-audit-count': '1',
            },
          });
        }
        return new Response(JSON.stringify({ ok: true, valid: true, entries: [], headHash: '0'.repeat(64) }), {
          status: 200,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'x-audit-head-hash': '0'.repeat(64),
            'x-audit-valid': 'true',
          },
        });
      },
    },
    UPSTREAM_GREENPUT: { fetch: async () => new Response('LEGACY') },
  };
}

const ownerCookie = async () => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('owner@example.org', SECRET)}`;
const readerCookie = async () => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('svc-test-owner@example.org', SECRET)}`;

test('audit-log client helpers forward to LEADS service binding', async () => {
  const calls = [];
  const { LEADS } = makeEnv(calls);

  await listAuditEntries(LEADS, { category: 'consent_grant', limit: 25 });
  await verifyAuditLog(LEADS, { expectedCount: 1 });
  const exp = await exportAuditLog(LEADS, { format: 'ndjson' });

  assert.equal(exp.ok, true);
  assert.match(exp.contentType, /application\/x-ndjson/);
  assert.equal(exp.valid, 'true');
  assert.deepEqual(
    calls.map((c) => [c.method, new URL(c.url).pathname]),
    [
      ['GET', '/audit/entries'],
      ['GET', '/audit/verify'],
      ['GET', '/audit/export'],
    ],
  );
  await assert.rejects(() => verifyAuditLog(null), TypeError);
});

test('private.greenput.com/api/audit/* enforces private-host only, passkey auth, svc-test-owner GET/HEAD only, and read-only', async () => {
  const calls = [];
  const env = makeEnv(calls);

  // 1. Public apex never serves /api/audit/*
  const apex = await greenputWorker.fetch(new Request('https://greenput.com/api/audit/verify'), env, ctx);
  assert.equal(apex.status, 404);
  assert.equal(apex.headers.get('cache-control'), 'private, no-store');

  // 2. Signed-out private host -> 401
  const anon = await greenputWorker.fetch(new Request('https://private.greenput.com/api/audit/entries'), env, ctx);
  assert.equal(anon.status, 401);
  assert.equal(anon.headers.get('x-robots-tag'), 'noindex, nofollow');

  // 3. Unconfigured auth -> 403
  const uncfg = await auditLogRoute(new Request('https://private.greenput.com/api/audit/verify'), {});
  assert.equal(uncfg.status, 403);

  // 4. svc-test-owner (role: reader) may GET/HEAD entries, verify, and export (JSON & NDJSON), but non-GET/HEAD -> 403
  const rCookie = await readerCookie();
  for (const path of ['/api/audit/entries', '/api/audit/verify', '/api/audit/export?format=json', '/api/audit/export?format=ndjson']) {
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
    new Request('https://private.greenput.com/api/audit/verify', { method: 'HEAD', headers: { cookie: rCookie } }),
    env,
    ctx,
  );
  assert.equal(rHead.status, 200);
  assert.equal(await rHead.text(), '');

  const rPost = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/audit/events', {
      method: 'POST',
      headers: { cookie: rCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ eventCategory: 'admin_action' }),
    }),
    env,
    ctx,
  );
  assert.equal(rPost.status, 403);

  // 5. Owner may GET/HEAD, and /api/audit/* stays strictly read-only (POST -> 405, unknown path -> 404)
  const oCookie = await ownerCookie();
  const oGet = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/audit/verify', { headers: { cookie: oCookie } }),
    env,
    ctx,
  );
  assert.equal(oGet.status, 200);

  const oPost = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/audit/events', {
      method: 'POST',
      headers: { cookie: oCookie, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    }),
    env,
    ctx,
  );
  assert.equal(oPost.status, 405);

  const oBadPath = await greenputWorker.fetch(
    new Request('https://private.greenput.com/api/audit/unknown', { headers: { cookie: oCookie } }),
    env,
    ctx,
  );
  assert.equal(oBadPath.status, 404);
});
