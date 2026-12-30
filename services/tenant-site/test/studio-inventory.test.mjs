import test from 'node:test';
import assert from 'node:assert/strict';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { fixture } from './_studio-fixture.mjs';
import { STUDIO_ROUTE_EVIDENCE_KEY, readStudioRouteEvidence, studioRoutesView } from '../src/studio-inventory.js';

const now = Date.parse('2026-12-28T16:00:00Z');
const target = 'admin.duganlabs.com/operations/routes';
const observedAt = '2026-12-28T15:00:00Z';
const observation = Object.freeze({
  siteId: 'duganlabs', hostname: 'duganlabs.com', environment: 'production',
  path: '/*', status: 'edge-mapped', observedAt,
});
const snapshot = (rows, capturedAt = observedAt) => ({
  async getWithMetadata(key, type) {
    assert.equal(key, STUDIO_ROUTE_EVIDENCE_KEY);
    assert.equal(type, 'text');
    return {
      value: JSON.stringify({ schema: 'duganlabs.studio-route-evidence/v1', rows }),
      metadata: { capturedAt },
    };
  },
});

test('route inventory renders only first-party intent without claiming deployment', async () => {
  const view = await studioRoutesView(undefined, { now });
  const { s } = view.content;
  const registered = Object.values(TENANT_EXPERIENCES);
  const count = registered.reduce((sum, tenant) => sum + tenant.routes.length, 0);
  assert.ok(s.includes(registered.length + ' product domains · ' + count + ' intended hostnames'));
  for (const tenant of registered) {
    for (const route of tenant.routes) assert.ok(s.includes(route.hostname), route.hostname);
  }
  assert.match(s, /Observed status unknown/);
  assert.doesNotMatch(s, /Stale|Edge mapping observed|HTTP response verified/);
  for (const name of ['Production', 'Staging', 'Preview', 'Local', 'QA']) {
    assert.match(s, new RegExp(name + '[\\s\\S]*?No route observations recorded'));
  }
  assert.deepEqual(view.links, [{ href: '/operations', label: 'Studio operations' }]);
  assert.equal([...s.matchAll(/<details/g)].length, registered.length);
  assert.doesNotMatch(s, /<form|<script|<button|href="https?:/);
});

test('dated observation state stays separate from canonical access and snapshot freshness', async () => {
  const rows = [
    observation,
    { ...observation, environment: 'staging', path: '/', status: 'http-verified', observedAt: '2026-12-26T16:00:00Z' },
    { ...observation, hostname: 'admin.duganlabs.com', path: '/', status: 'not-exactly-mapped' },
  ];
  const src = snapshot(rows);
  const { content: { s }, links } = await studioRoutesView(src, { now, costsAvailable: true });
  assert.ok(s.includes('Production /*: Edge mapping observed'));
  assert.ok(s.includes('Staging /: HTTP response verified · 2026-12-26 16:00 UTC · Stale'));
  assert.ok(s.includes('Production /: Exact edge mapping not found'));
  assert.match(s, /Intended Administration · application · Intended roles: owner, admin/);
  assert.match(s, /Captured 2026-12-28 15:00 UTC/);
  assert.match(s, /Staging[\s\S]*?1 route observation · 1 stale/);
  assert.ok(links.some(l => l.href === '/operations/costs'));
});

test('route evidence rejects unknown host, path, extra data, future time and ambiguous duplicates', async () => {
  for (const rows of [
    [observation, observation],
    [{ ...observation, hostname: 'tenant.invalid' }],
    [{ ...observation, siteId: 'greenput' }],
    [{ ...observation, path: '/secret-credential' }],
    [{ ...observation, status: 'http-verified' }],
    [{ ...observation, environment: 'another' }],
    [{ ...observation, observedAt: '2026-12-29T12:00:00Z' }],
    [{ ...observation, observedAt: '2026-11-31T12:00:00Z' }],
    [{ ...observation, raw: 'not-projected' }],
  ]) {
    assert.equal(await readStudioRouteEvidence(snapshot(rows), now), null);
  }
  assert.equal(await readStudioRouteEvidence(snapshot([], '2026-12-29T12:00:00Z'), now), null);
  const busted = { async getWithMetadata() { throw new Error('cannot read'); } };
  assert.match((await studioRoutesView(busted, { now })).content.s, /No valid route evidence snapshot/);
});

test('Studio route view stays read-only and fails closed before reading evidence', async t => {
  const { get, run, env, owner, signed, db } = await fixture();
  t.after(() => db.close());
  let reads = 0;
  env.STUDIO_USAGE = {
    async getWithMetadata(...args) {
      reads++;
      return snapshot([observation]).getWithMetadata(...args);
    },
  };
  const denied = [
    [await get(target, ''), 303],
    [await get(target, await signed('reader@example.com')), 403],
    [await get(target + '?tenant=t4bs'), 404],
    [await get('admin.greenput.com/operations/routes'), 404],
    [await get('admin.duganlabs.com:444/operations/routes'), 404],
    [await run(target, { method: 'POST', headers: { cookie: owner } }), 405],
  ];
  for (const [response, status] of denied) {
    assert.equal(response.status, status);
    assert.doesNotMatch(await response.text(), /Domains and environments|Edge mapping observed/);
  }
  assert.equal(reads, 0);
  env.STUDIO_OPERATIONS_ENABLED = 'false';
  assert.equal((await get(target)).status, 404);
  env.STUDIO_OPERATIONS_ENABLED = 'true';
  assert.equal(reads, 0);
  const before = db.prepare('SELECT total_changes() AS n').get().n;
  const response = await get(target);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  assert.match(await response.text(), /Domains and environments[\s\S]*Edge mapping observed/);
  assert.equal(reads, 1);
  const head = await run(target, { method: 'HEAD', headers: { cookie: owner } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(before, db.prepare('SELECT total_changes() AS n').get().n);
});
