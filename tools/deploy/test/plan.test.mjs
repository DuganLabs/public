import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fingerprint, normalizeJs } from '../fingerprint.mjs';
import { plan, forceReason, keyPrefix, cacheKey, fpFromKey, makeLookup } from '../plan.mjs';

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'plan-'));
  const w = (rel, body) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), body); };
  w('tools/deploy/deploy.sh', '#!/usr/bin/env bash\n');
  const app = (name, extra = {}, bundle = 'export default {}') => {
    w(`apps/${name}/wrangler.toml`, `name = "${name}"\n`);
    w(`apps/${name}/deploy.json`, JSON.stringify({ kind: 'worker', config: `apps/${name}/wrangler.toml`, artifact: `dist/apps/${name}/index.js`, stages: { staging: {}, production: {} }, ...extra }));
    w(`dist/apps/${name}/index.js`, bundle);
  };
  return { root, w, app, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('fingerprint: stable, bundle-sensitive, config-sensitive', () => {
  const r = repo(); r.app('a');
  const f1 = fingerprint('a', r.root);
  assert.match(f1, /^[0-9a-f]{64}$/);
  assert.equal(fingerprint('a', r.root), f1);
  r.w('dist/apps/a/index.js', 'export default {x:1}');
  const f2 = fingerprint('a', r.root);
  assert.notEqual(f2, f1);
  r.w('apps/a/wrangler.toml', 'name = "a"\n[vars]\nX = "1"\n');
  assert.notEqual(fingerprint('a', r.root), f2);
  r.done();
});

test('fingerprint: ignores wrangler README and the Pages random function id', () => {
  const r = repo();
  r.app('a'); r.w('dist/apps/a/README.md', 'generated at 1');
  const f = fingerprint('a', r.root);
  r.w('dist/apps/a/README.md', 'generated at 2');
  assert.equal(fingerprint('a', r.root), f, 'worker artifact is a single file; README is not part of it');
  assert.equal(normalizeJs(Buffer.from('init_functionsRoutes_0_9221037562827142()')).toString(), normalizeJs(Buffer.from('init_functionsRoutes_0_4776970470701254()')).toString());
  const tmpA = '// ../.wrangler/tmp/pages-12LqaD/functionsRoutes-0.9221037562827142.mjs';
  const tmpB = '// ../.wrangler/tmp/pages-O0Sir5/functionsRoutes-0.4776970470701254.mjs';
  assert.equal(normalizeJs(Buffer.from(tmpA)).toString(), normalizeJs(Buffer.from(tmpB)).toString());
  r.app('p', { kind: 'pages', artifact: 'dist/apps/p' });
  r.w('dist/apps/p/_worker.js/index.js', 'init_functionsRoutes_0_111111()');
  const p1 = fingerprint('p', r.root);
  r.w('dist/apps/p/_worker.js/index.js', 'init_functionsRoutes_0_222222()');
  assert.equal(fingerprint('p', r.root), p1);
  r.w('dist/apps/p/_worker.js/index.js', 'init_functionsRoutes_1_222222()');
  assert.notEqual(fingerprint('p', r.root), p1, 'a different route index is a real change');
  r.done();
});

test('fingerprint: [assets] directory files are inputs', () => {
  const r = repo();
  r.w('apps/a/worker/wrangler.toml', 'name = "a"\n\n[assets]\ndirectory = "../pages"\nbinding = "ASSETS"\n\n[vars]\nX = "1"\n');
  r.w('apps/a/worker/deploy.json', JSON.stringify({ kind: 'worker', config: 'apps/a/worker/wrangler.toml', artifact: 'dist/apps/a/index.js', stages: { staging: {}, production: {} } }));
  r.w('dist/apps/a/index.js', 'export default {}');
  r.w('apps/a/pages/brand/brand.css', ':root { color: red; }');
  r.w('apps/a/other/ignored.txt', 'v1');
  r.w('apps/a/pages/node_modules/pkg/index.js', 'v1');
  const f1 = fingerprint('a/worker', r.root);
  assert.match(f1, /^[0-9a-f]{64}$/);
  r.w('apps/a/other/ignored.txt', 'v2');
  assert.equal(fingerprint('a/worker', r.root), f1, 'files outside [assets] directory do not change fingerprint');
  r.w('apps/a/pages/node_modules/pkg/index.js', 'v2');
  assert.equal(fingerprint('a/worker', r.root), f1, 'node_modules inside [assets] directory is ignored');
  r.w('apps/a/pages/brand/brand.css', ':root { color: blue; }');
  const f2 = fingerprint('a/worker', r.root);
  assert.notEqual(f2, f1, 'modifying an asset file flips the fingerprint');
  r.w('apps/a/pages/index.html', '<h1>Hi</h1>');
  assert.notEqual(fingerprint('a/worker', r.root), f2, 'adding an asset file flips the fingerprint');
  r.done();
});

test('fingerprint: D1 migrations and seed are inputs; missing artifact is uncertain (null)', () => {
  const r = repo();
  r.app('d', { d1: { database: 'db', seed: 'seed.sql' } });
  r.w('apps/d/wrangler.toml', 'name = "d"\n[[d1_databases]]\nmigrations_dir = "migrations"\n');
  r.w('apps/d/migrations/0001.sql', 'create table t(a);');
  r.w('apps/d/seed.sql', 'select 1;');
  const f = fingerprint('d', r.root);
  r.w('apps/d/migrations/0002.sql', 'alter table t add b;');
  const f2 = fingerprint('d', r.root);
  assert.notEqual(f2, f);
  r.w('apps/d/seed.sql', 'select 2;');
  assert.notEqual(fingerprint('d', r.root), f2);
  rmSync(join(r.root, 'dist/apps/d'), { recursive: true });
  assert.equal(fingerprint('d', r.root), null);
  assert.equal(fingerprint('nope', r.root), null);
  r.done();
});

test('state keys: a prefix never matches a longer app name', () => {
  const fp = 'a'.repeat(64);
  const k = cacheKey('production', 't4bs-game', fp, '9-1');
  assert.ok(!k.startsWith(keyPrefix('production', 't4bs')));
  assert.equal(fpFromKey(k, 'production', 't4bs-game'), fp);
  assert.equal(fpFromKey(k, 'production', 't4bs'), null);
  assert.equal(fpFromKey(k, 'staging', 't4bs-game'), null);
  assert.equal(fpFromKey(`${keyPrefix('staging', 'x')}nothex__1`, 'staging', 'x'), null);
});

test('forceReason: override sources and the safe default', () => {
  const base = { eventName: 'push', forceInput: '', skipVar: '', commitMessage: 'fix: thing', labels: [] };
  assert.equal(forceReason(base), null);
  assert.match(forceReason({ ...base, skipVar: 'false' }), /DEPLOY_SKIP_UNCHANGED/);
  assert.match(forceReason({ ...base, eventName: 'workflow_dispatch', forceInput: 'true' }), /force_deploy/);
  assert.equal(forceReason({ ...base, eventName: 'workflow_dispatch', forceInput: 'false' }), null);
  assert.equal(forceReason({ ...base, eventName: 'push', forceInput: 'true' }), null, 'input only counts on dispatch');
  assert.match(forceReason({ ...base, commitMessage: 'fix (#9)\n\n[force-deploy]' }), /commit message/);
  assert.match(forceReason({ ...base, commitMessage: '[Force Deploy] x' }), /commit message/);
  assert.match(forceReason({ ...base, labels: ['bug', 'force-deploy'] }), /label/);
  assert.match(forceReason({ ...base, labels: null }), /safe default/);
});

const FP = (c) => c.repeat(64);
function planFor(r, lookup, extra = {}) {
  const fps = { a: FP('a'), b: FP('b'), c: null, ...extra.fps };
  return plan({ apps: ['a', 'b', 'c', 'x'], force: extra.force ?? null, root: r.root, runId: '7-1', lookup, fp: (app) => fps[app] ?? null });
}

test('plan: skips only unchanged stages; everything uncertain deploys', async () => {
  const r = repo();
  for (const n of ['a', 'b', 'c']) r.app(n);
  r.app('x', { stages: { staging: { blocked: 'no staging env' }, production: {} } });
  const recorded = { 'staging:a': FP('a'), 'production:a': FP('0'), 'staging:b': FP('b'), 'production:b': FP('b'), 'staging:c': FP('c') };
  const res = await planFor(r, async (stage, app) => recorded[`${stage}:${app}`] ?? null, { fps: { x: FP('d') } });
  assert.deepEqual(res.staging_apps, ['c'], 'a and b unchanged on staging; c has no fingerprint; x staging blocked');
  assert.deepEqual(res.production_apps, ['a', 'c', 'x'], 'a changed vs production record; b unchanged; c uncertain; x has no record');
  assert.equal(res.keys.production.a, cacheKey('production', 'a', FP('a'), '7-1'));
  assert.equal(res.keys.production.c, undefined, 'no fingerprint, no marker');
  r.done();
});

test('plan: lookup errors deploy; force deploys all non-blocked stages', async () => {
  const r = repo();
  for (const n of ['a', 'b', 'c']) r.app(n);
  r.app('x', { stages: { staging: { blocked: 'no staging env' }, production: {} } });
  const boom = async () => { throw new Error('API down'); };
  const e = await planFor(r, boom);
  assert.deepEqual(e.staging_apps, ['a', 'b', 'c']);
  assert.deepEqual(e.production_apps, ['a', 'b', 'c', 'x']);
  const same = async (stage, app) => ({ a: FP('a'), b: FP('b') })[app] ?? null;
  const unforced = await planFor(r, same);
  assert.deepEqual(unforced.staging_apps, ['c']);
  const forced = await planFor(r, same, { force: 'test' });
  assert.deepEqual(forced.staging_apps, ['a', 'b', 'c']);
  assert.deepEqual(forced.production_apps, ['a', 'b', 'c', 'x']);
  r.done();
});

test('makeLookup: newest main cache by prefix; errors throw', async () => {
  const real = globalThis.fetch;
  const calls = [];
  const fp = FP('e');
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('boom')) return { ok: false, status: 500 };
    return { ok: true, json: async () => ({ actions_caches: [{ key: cacheKey('production', 'a', fp, '1-1') }] }) };
  };
  try {
    const got = await makeLookup('o/r', 't')('production', 'a');
    assert.equal(got, fp);
    const u = new URL(calls[0]);
    assert.equal(u.searchParams.get('key'), keyPrefix('production', 'a'));
    assert.equal(u.searchParams.get('ref'), 'refs/heads/main');
    assert.equal(u.searchParams.get('sort'), 'created_at');
    await assert.rejects(makeLookup('o/boom', 't')('production', 'a'));
  } finally { globalThis.fetch = real; }
});
