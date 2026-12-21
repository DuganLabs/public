// duganlabs T61 (F34): new-app --preflight is a read-only go-live check of the repo-side onboarding steps.
// Every scaffold lives in a temp repo (never under apps/ of this checkout) and is removed at the end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { TURNSTILE_WIDGETS } from '../../greenput/src/signup.js';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const newApp = join(repo, 'tools/scripts/new-app.mjs');
const DOMAIN = 'zz-preflight.example'; // reserved TLD: no real domain data
const NAME = 'zz-preflight';

// Preload that makes the process unable to write files or touch the network: the guard under test for
// "writes no file, makes no network call". Its own negative controls below prove it bites.
const GUARD = 'data:text/javascript,' + encodeURIComponent(
  "import fs from 'node:fs'; import net from 'node:net'; import dns from 'node:dns'; import http from 'node:http'; import https from 'node:https'; import { syncBuiltinESMExports } from 'node:module';" +
  "const deny = (w) => () => { throw new Error('PREFLIGHT-GUARD: ' + w); };" +
  "for (const k of ['writeFileSync','appendFileSync','mkdirSync','rmSync','rmdirSync','unlinkSync','renameSync','copyFileSync','cpSync','truncateSync','symlinkSync','createWriteStream']) fs[k] = deny('write ' + k);" +
  "for (const k of ['writeFile','appendFile','mkdir','rm','unlink','rename','copyFile']) fs.promises[k] = deny('write ' + k);" +
  "net.Socket.prototype.connect = deny('network connect'); dns.lookup = deny('dns'); dns.promises.lookup = deny('dns'); http.request = deny('http'); https.request = deny('https'); globalThis.fetch = deny('fetch');" +
  'syncBuiltinESMExports();');

const run = (args, cwd, { guard = false } = {}) => spawnSync(process.execPath, [...(guard ? ['--import', GUARD] : []), ...args], { cwd, encoding: 'utf8' });
const preflight = (cwd, opts) => run([newApp, DOMAIN, '--preflight'], cwd, opts);

/** Every file under dir with a content hash and mtime: equal before and after means nothing was written. */
function snapshot(dir, out = {}) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const st = statSync(p);
    if (st.isDirectory()) { out[p + '/'] = true; snapshot(p, out); } else out[p] = createHash('sha256').update(readFileSync(p)).digest('hex') + ':' + st.mtimeMs;
  }
  return out;
}

/** Temp repo with a fresh scaffold; libs/greenput/src/signup.js is the widget map the preflight reads (it lists the domain only when asked). */
function scaffold({ listed = false } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'new-app-preflight-'));
  const r = run([newApp, DOMAIN], cwd);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const app = join(cwd, 'apps', NAME);
  const key = JSON.parse(readFileSync(join(app, 'content.json'), 'utf8')).signup.turnstileSitekey;
  setWidgets(cwd, listed ? { ...TURNSTILE_WIDGETS, [key]: [...TURNSTILE_WIDGETS[key], DOMAIN] } : TURNSTILE_WIDGETS);
  return { cwd, app, key };
}
function setWidgets(cwd, widgets) {
  mkdirSync(join(cwd, 'libs/greenput/src'), { recursive: true });
  writeFileSync(join(cwd, 'libs/greenput/src/signup.js'), 'export const TURNSTILE_WIDGETS = ' + JSON.stringify(widgets) + ';\n');
}
const jsonFile = (p, edit) => { const v = JSON.parse(readFileSync(p, 'utf8')); edit(v); writeFileSync(p, JSON.stringify(v, null, 2) + '\n'); };
/** The scaffold finished by hand: widget lists the domain, brand built, production unblocked. */
function goLive(site) {
  const real = join(repo, 'services/tenant-site/tenants/t4bs/brand');
  mkdirSync(join(site.app, 'brand'), { recursive: true });
  for (const f of readdirSync(real)) copyFileSync(join(real, f), join(site.app, 'brand', f));
  jsonFile(join(site.app, 'content.json'), (c) => { c.brand = { primary: '#1d1d1f', mark: 'zz', description: 'Throwaway.' }; });
  jsonFile(join(site.app, 'deploy.json'), (d) => { delete d.stages.production.blocked; });
}
const line = (out, label) => out.split('\n').find((l) => /^ {2}(ok|open) {1,2}/.test(l) && l.includes(label));
const state = (out, label) => line(out, label)?.trim().split(/\s+/)[0];
const L = { tenant: 'content.json tenant contract (validateTenant)', widget: 'lists ' + DOMAIN + ' in TURNSTILE_WIDGETS', brand: 'brand assets', deploy: 'deploy.json production unblocked', pm: 'pm board' };
const cleanup = (...dirs) => { for (const d of dirs) { rmSync(d, { recursive: true, force: true }); assert.equal(existsSync(d), false, 'the throwaway site is removed'); } };

test('a fresh scaffold fails the preflight: ok and open per step, manual owners, exit 1', () => {
  const site = scaffold();
  try {
    const before = snapshot(site.cwd);
    const r = preflight(site.cwd);
    assert.equal(r.status, 1, r.stderr + r.stdout);
    assert.equal(state(r.stdout, L.tenant), 'ok', r.stdout);
    assert.equal(state(r.stdout, L.pm), 'ok');
    assert.equal(state(r.stdout, L.widget), 'open');
    assert.equal(state(r.stdout, L.brand), 'open');
    assert.equal(state(r.stdout, L.deploy), 'open');
    assert.match(r.stdout, /still blocked: live steps pending/);
    assert.match(r.stdout, /3 repo-side step\(s\) open/);
    // Every non-repo step names its owner.
    const manual = r.stdout.split('\n').filter((l) => l.startsWith('  manual: '));
    assert.equal(manual.length, 5);
    for (const [step, owner] of [['Cloudflare zone', 'Warren'], ['DNS:', 'SEM'], ['D1 tenant row', 'CAO'], ['Doppler config', 'CTO'], ['Turnstile:', 'CTO']]) {
      assert.ok(manual.some((l) => l.startsWith('  manual: ' + owner) && l.includes(step)), step + ' is manual: ' + owner);
    }
    // The preflight never writes: the temp repo is byte- and mtime-identical.
    assert.deepEqual(snapshot(site.cwd), before);
  } finally { cleanup(site.cwd); }
});

test('a scaffold with every repo-side step done passes: exit 0, all ok, manual steps still listed', () => {
  const site = scaffold({ listed: true });
  try {
    goLive(site);
    const before = snapshot(site.cwd);
    const r = preflight(site.cwd);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    for (const k of Object.keys(L)) assert.equal(state(r.stdout, L[k]), 'ok', k + '\n' + r.stdout);
    assert.equal(r.stdout.split('\n').filter((l) => /^ {2}open/.test(l)).length, 0);
    assert.equal(r.stdout.split('\n').filter((l) => l.startsWith('  manual: ')).length, 5);
    assert.deepEqual(snapshot(site.cwd), before);
  } finally { cleanup(site.cwd); }
});

// Mutation check: break each repo-side step of the passing site on its own; exactly that line must go open and the exit must be 1.
const MUTATIONS = {
  'signup switched off (tenant contract)': [(s) => jsonFile(join(s.app, 'content.json'), (c) => { c.signup.enabled = false; }), 'tenant', /signup\.enabled/],
  'content.json names another domain (tenant contract)': [(s) => jsonFile(join(s.app, 'content.json'), (c) => { c.domain = 'other.example'; }), 'tenant', /domain: content\.json says/],
  'widget no longer lists the domain': [(s) => setWidgets(s.cwd, TURNSTILE_WIDGETS), 'widget', /not listed/],
  'content.brand removed': [(s) => jsonFile(join(s.app, 'content.json'), (c) => { delete c.brand; }), 'brand', /content\.brand is not set/],
  'one brand file missing': [(s) => rmSync(join(s.app, 'brand/og-home.png')), 'brand', /missing og-home\.png/],
  'production blocked again': [(s) => jsonFile(join(s.app, 'deploy.json'), (d) => { d.stages.production.blocked = 'live steps pending'; }), 'deploy', /still blocked/],
  'deploy.json deleted': [(s) => rmSync(join(s.app, 'deploy.json')), 'deploy', /deploy\.json is missing/],
  'pm board missing': [(s) => rmSync(join(s.app, 'pm/cards'), { recursive: true }), 'pm', /missing cards/],
};
for (const [name, [mutate, which, why]] of Object.entries(MUTATIONS)) {
  test('mutation: ' + name + ' turns only its step open and exits 1', () => {
    const site = scaffold({ listed: true });
    try {
      goLive(site);
      assert.equal(preflight(site.cwd).status, 0, 'baseline passes');
      mutate(site);
      const r = preflight(site.cwd);
      assert.equal(r.status, 1, r.stdout);
      for (const k of Object.keys(L)) assert.equal(state(r.stdout, L[k]), k === which ? 'open' : 'ok', k + '\n' + r.stdout);
      assert.match(r.stdout, why);
    } finally { cleanup(site.cwd); }
  });
}

test('preflight on a domain that was never scaffolded exits 1 and writes nothing', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'new-app-preflight-none-'));
  try {
    const before = snapshot(cwd);
    const r = preflight(cwd, { guard: true });
    assert.equal(r.status, 1, r.stderr + r.stdout);
    assert.match(r.stdout, /apps\/zz-preflight\/content\.json is missing/);
    assert.equal(state(r.stdout, L.tenant), 'open');
    assert.deepEqual(snapshot(cwd), before);
    assert.equal(existsSync(join(cwd, 'apps')), false);
  } finally { cleanup(cwd); }
});

test('preflight runs with file writes and the network blocked (and the block is real)', () => {
  const site = scaffold();
  const empty = mkdtempSync(join(tmpdir(), 'new-app-preflight-guard-'));
  try {
    const r = preflight(site.cwd, { guard: true });
    assert.equal(r.status, 1, r.stderr + r.stdout); // open steps, not a guard failure
    assert.doesNotMatch(r.stderr, /PREFLIGHT-GUARD/);
    assert.equal(state(r.stdout, L.pm), 'ok');
    // Negative controls: the same guard stops a scaffold write and a fetch, so a passing preflight above proves it did neither.
    const w = run([newApp, 'zz-guard.example', '--no-sync'], empty, { guard: true });
    assert.notEqual(w.status, 0);
    assert.match(w.stderr, /PREFLIGHT-GUARD: write/);
    assert.equal(existsSync(join(empty, 'apps')), false);
    const f = spawnSync(process.execPath, ['--import', GUARD, '-e', "fetch('http://127.0.0.1:9/').catch((e) => { console.error(String(e)); process.exit(3); })"], { encoding: 'utf8' });
    assert.equal(f.status, 1, f.stdout + f.stderr);
    assert.match(f.stderr, /PREFLIGHT-GUARD: fetch/);
  } finally { cleanup(site.cwd, empty); }
});

test('the brand file list the preflight checks matches what pnpm brand:build writes (services/tenant-site/tenants/t4bs/brand)', () => {
  const src = readFileSync(newApp, 'utf8');
  const list = JSON.parse(src.match(/const BRAND_FILES = (\[[^\]]+\]);/)[1].replaceAll("'", '"'));
  const actual = readdirSync(join(repo, 'services/tenant-site/tenants/t4bs/brand')).filter((f) => !/^brand\.[^.]+\.(css|json)$/.test(f));
  assert.deepEqual([...list].sort(), actual.sort());
});

test('the checklist points at --preflight and the usage line lists it', () => {
  const c = spawnSync(process.execPath, [newApp, DOMAIN, '--checklist'], { encoding: 'utf8' });
  assert.equal(c.status, 0);
  assert.match(c.stdout, /Before the go-live PR: node tools\/scripts\/new-app\.mjs zz-preflight\.example --preflight/);
  const u = spawnSync(process.execPath, [newApp], { encoding: 'utf8' });
  assert.equal(u.status, 2);
  assert.match(u.stderr, /\[--preflight\]/);
});
