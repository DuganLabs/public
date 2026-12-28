import test from 'node:test';
import assert from 'node:assert/strict';
import { baseSecurityHeaders, htmlHeaders } from '@duganlabs/basenative/headers';
import { expectedTenantRoutes, checkTenantRoutes, verifyTenantRouteReceipt, checkHostReceipt } from './_tenant-routes.mjs';

const artifact = { sha256: 'a'.repeat(64), uncompressedBytes: 1234 };
const expected = expectedTenantRoutes(artifact.sha256);
const totals = { publicHosts: 32, routeChecks: 64, privateRoutePatterns: 13 };
const nonce = 'synthetic-nonce';
const html = `<style nonce="${nonce}"></style><script nonce="${nonce}"></script><main></main><footer data-bn="appearance"></footer>`;

function fixture(alter = x => x) {
  const remaining = new Map(expected.rows.map(r => [r.method + ' ' + r.hostname + r.path, r]));
  let calls = 0;
  const run = async (path, init) => {
    assert.deepEqual(init, { method: init.method, redirect: 'manual', credentials: 'omit' });
    const key = init.method + ' ' + path, row = remaining.get(key);
    assert.ok(row, 'unexpected/duplicate or private fixture request');
    remaining.delete(key); calls++;
    const headers = row.location ? { ...baseSecurityHeaders(), location: row.location }
      : htmlHeaders(nonce, { allowFonts: true, allowScript: init.method === 'GET' });
    headers['x-greenput-tenant'] = row.slug;
    const response = { status: row.status, headers, body: row.body === 'document' ? html : null };
    const changed = alter(response, row);
    return new Response(changed.body, { status: changed.status, headers: changed.headers });
  };
  return { run, count: () => calls, remaining };
}

test('local receipt executes every configured public host/method while listing all private patterns separately', async () => {
  const x = fixture();
  const result = await checkTenantRoutes({ ...x, workerSha256: artifact.sha256 });
  assert.equal(x.count(), 64);
  assert.equal(x.remaining.size, 0);
  const receipt = { status: 'passed', ...artifact, routes: result };
  assert.deepEqual(checkHostReceipt(artifact, () => receipt), totals);
  assert.equal(new Set(result.rows.map(r => r.hostname)).size, 32);
  assert.ok(result.privatePatterns.every(p => p.startsWith('private.')));
  assert.ok(result.rows.every(r => !r.hostname.startsWith('private.')));
});

test('actual responses fail for wrong tenant, status, redirect, cookies, nonempty HEAD and bad CSP/nonce', async () => {
  const cases = [
    [(r, row) => row.method === 'GET' ? { ...r, headers: { ...r.headers, 'x-greenput-tenant': 'wrong' } } : r, /wrong tenant/],
    [r => ({ ...r, status: 404 }), /unexpected status/],
    [(r, row) => row.location ? { ...r, headers: { ...r.headers, location: 'https://wrong.example.invalid/' } } : r, /wrong redirect/],
    [r => ({ ...r, headers: { ...r.headers, 'set-cookie': 'synthetic=1' } }), /unexpected cookie/],
    [(r, row) => row.method === 'HEAD' ? { ...r, body: html } : r, /unexpected body/],
    [(r, row) => row.csp ? { ...r, headers: { ...r.headers, 'content-security-policy': "default-src *" } } : r, /unexpected public CSP/],
    [(r, row) => row.body === 'document' ? { ...r, body: html.replace(`<script nonce="${nonce}"`, '<script nonce="different"') } : r, /unmatched CSP nonce/],
  ];
  for (const [alter, error] of cases) await assert.rejects(checkTenantRoutes({ run: fixture(alter).run, workerSha256: artifact.sha256 }), error);
});

test('stored receipt rejects source-only, incomplete, stale digest, wrong bytes, missing/duplicate/incorrect rows or private inventory', () => {
  const complete = { status: 'passed', ...artifact, routes: expected };
  assert.deepEqual(verifyTenantRouteReceipt(complete, artifact), totals);
  assert.throws(() => verifyTenantRouteReceipt({ status: 'incomplete' }, artifact), /incomplete/);
  assert.throws(() => verifyTenantRouteReceipt(complete, { ...artifact, sha256: null }), /compiled Worker digest/);
  assert.throws(() => verifyTenantRouteReceipt(complete, { ...artifact, sha256: 'b'.repeat(64) }), /digest mismatch/);
  assert.throws(() => verifyTenantRouteReceipt(complete, { ...artifact, uncompressedBytes: 1235 }), /byte count mismatch/);
  for (const change of [r => r.rows.pop(), r => { r.rows[1] = r.rows[0]; }, r => { r.rows[0].slug = 'wrong'; },
    r => { r.rows[0].workerSha256 = 'b'.repeat(64); }, r => { r.rows[0].csp = 'none'; }, r => { r.rows[0].status = 301; },
    r => { r.privatePatterns.pop(); }, r => { r.rows[0].hostname = 'private.basenative.com'; }]) {
    const receipt = structuredClone(complete); change(receipt.routes);
    assert.throws(() => verifyTenantRouteReceipt(receipt, artifact), /does not match/);
  }
});
