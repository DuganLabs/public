// app-dir.mjs resolves an app (Nx project) name to its directory in every layout the F27 path-only moves produce.
// The real-repo test is the guard: any later move that leaves a deploy.json unreachable by its project name fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { appDir, siteNames } from '../app-dir.mjs';
import { fingerprint } from '../fingerprint.mjs';
import { plan } from '../plan.mjs';

const REPO = join(import.meta.dirname, '../../..');

function fixture(dirs) {
  const root = mkdtempSync(join(tmpdir(), 'appdir-'));
  const w = (rel, body) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), body); };
  w('tools/deploy/deploy.sh', '#!/usr/bin/env bash\n');
  for (const [name, dir, extra] of dirs) {
    w(dir + '/project.json', JSON.stringify({ name }));
    w(dir + '/wrangler.toml', 'name = "' + name + '"\n');
    w(dir + '/deploy.json', JSON.stringify({ kind: 'worker', config: dir + '/wrangler.toml', artifact: 'dist/apps/' + name + '/index.js', stages: { staging: {}, production: {} }, ...extra }));
    w('dist/apps/' + name + '/index.js', 'export default {}');
  }
  return { root, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('appDir: flat, www, and a moved app whose Nx name is not renamed yet', () => {
  const f = fixture([['flat', 'apps/flat'], ['site', 'apps/site/www'], ['t4bs-game', 'apps/t4bs/private'], ['site-private', 'apps/site/private']]);
  assert.equal(appDir('flat', f.root), 'apps/flat');
  assert.equal(appDir('site', f.root), 'apps/site/www');
  assert.equal(appDir('t4bs-game', f.root), 'apps/t4bs/private', 'found by project.json name, not by <stem>-<sub>');
  assert.equal(appDir('site-private', f.root), 'apps/site/private');
  assert.throws(() => appDir('nope', f.root), /no directory for app/);
  f.done();
});

test('fingerprint and plan find deploy.json at apps/<stem>/<sub>, and plan honours a blocked stage there', async () => {
  const f = fixture([['site', 'apps/site/www', { stages: { staging: {}, production: { blocked: 'not live yet' } } }], ['t4bs-game', 'apps/t4bs/private']]);
  assert.match(fingerprint('site', f.root), /^[0-9a-f]{64}$/);
  assert.match(fingerprint('t4bs-game', f.root), /^[0-9a-f]{64}$/);
  const out = await plan({ apps: ['site', 't4bs-game'], force: null, root: f.root, runId: 'r', lookup: async () => null });
  assert.deepEqual(out.production_apps, ['t4bs-game'], 'a blocked production stage in a moved app must still be skipped');
  assert.deepEqual(out.staging_apps, ['site', 't4bs-game']);
  assert.match(out.rows.find((r) => r.app === 'site').production, /blocked/);
  f.done();
});

test('appDir and siteNames resolve retired tenants under services/tenant-site/tenants/<slug>', () => {
  const root = mkdtempSync(join(tmpdir(), 'appdir-tenants-'));
  const w = (rel, body) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), body); };
  w('apps/alpha/www/content.json', '{}');
  w('apps/beta/content.json', '{}');
  w('services/tenant-site/tenants/gamma/content.json', '{}');
  assert.equal(appDir('gamma', root), 'services/tenant-site/tenants/gamma');
  assert.deepEqual(siteNames(root), ['alpha', 'beta', 'gamma']);
  rmSync(root, { recursive: true, force: true });
});

test('real repo: every tracked deploy.json is found from its own project name', () => {
  const files = execFileSync('git', ['ls-files', '*deploy.json'], { cwd: REPO, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(files.length >= 5, 'expected the site and app deploy.json files, got ' + files.length);
  assert.ok(siteNames(REPO).length >= 11, 'expected all 11 tenant sites, got ' + siteNames(REPO).length);
  for (const f of files) {
    const dir = dirname(f);
    let name;
    try { name = JSON.parse(readFileSync(join(REPO, dir, 'project.json'), 'utf8')).name; } catch { continue; }
    assert.equal(appDir(name, REPO), dir, f + ': project "' + name + '" resolves to a different directory');
  }
});
