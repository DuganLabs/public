// Unit tests for the signup synthetic payload. Run: node --test tools/synthetic/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sites, closedSites, blockedSites, syntheticPayload, sitekeyAllows, widgets } from './signup-check.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { CONSENT_VERSION } from '../../libs/greenput/src/consent.js';

const entries = (fd) => Object.fromEntries([...fd.entries()]);

test('every site sends email, email consent and the shared consent version, plus a dummy token', () => {
  for (const s of sites()) {
    const p = entries(syntheticPayload(s));
    assert.equal(p.email, `synthetic+${s.source}@duganlabs.com`, s.domain);
    assert.equal(p.consent, 'yes', s.domain);
    assert.equal(p.consent_version, CONSENT_VERSION, s.domain);
    assert.equal(p['cf-turnstile-response'], 'synthetic-invalid-token', s.domain);
    assert.equal(p.sms_consent, undefined, `${s.domain}: SMS consent must never be sent`);
  }
});

const APEXES = ['basenative.com', 'boxsized.com', 'duganlabs.com', 'greenput.com', 'hipowerinc.com', 'pendingbusiness.com', 't4bs.com', 'theduganhouse.com', 'visitnorthwood.com', 'warrendugan.com', 'warrenmd.com'];

test('all 11 apexes are in the public form matrix with a sitekey whose widget allows the host', () => {
  assert.deepEqual(sites().map((s) => s.domain), APEXES);
  assert.deepEqual(closedSites(), []);
  for (const s of sites()) assert.ok(sitekeyAllows(s.sitekey, s.domain), `${s.domain}: ${s.sitekey} not allowed`);
  assert.ok(!sitekeyAllows(sites()[0].sitekey, 'example.com'));
  assert.ok(sitekeyAllows(Object.keys(widgets())[0], `www.${Object.values(widgets())[0][0]}`), 'a widget domain covers its subdomains');
});

test('hipowerinc.com: apex posts the plain email form; the pilot leadForm payload is for private.hipowerinc.com only', () => {
  const s = sites().find((x) => x.domain === 'hipowerinc.com');
  assert.ok(s.privateForm && !s.closed);
  assert.equal(s.leadForm, null);
  assert.deepEqual(Object.keys(entries(syntheticPayload(s))).sort(), ['cf-turnstile-response', 'consent', 'consent_version', 'email']);
  const p = entries(syntheticPayload(s, s.privateLeadForm));
  for (const f of s.privateLeadForm.fields) assert.ok(p[f], `missing ${f}`);
});

test('sites with leadForm fields send each required field from their own config', () => {
  const withForm = [...sites(), ...closedSites()].filter((s) => s.leadForm || s.privateLeadForm).map((s) => ({ ...s, leadForm: s.leadForm ?? s.privateLeadForm }));
  assert.ok(withForm.some((s) => s.domain === 'hipowerinc.com'), 'hipowerinc.com has a leadForm');
  for (const s of withForm) {
    const p = entries(syntheticPayload(s, s.leadForm));
    for (const f of s.leadForm.fields) {
      assert.ok(p[f], `${s.domain}: missing ${f}`);
      if (f === 'phone') assert.match(p.phone, /^[2-9]\d{9}$/);
      if (f === 'zip') assert.match(p.zip, /^\d{5}$/);
      if (f === 'service') assert.ok(s.leadForm.services.includes(p.service), `${s.domain}: service not in config`);
    }
  }
});

test('plain email-only sites send no extra lead-form fields', () => {
  for (const s of sites().filter((x) => !x.leadForm)) {
    const keys = Object.keys(entries(syntheticPayload(s))).sort();
    assert.deepEqual(keys, ['cf-turnstile-response', 'consent', 'consent_version', 'email'], s.domain);
  }
});

// duganlabs T59: the synthetic matrix skips a site whose production deploy is blocked in deploy.json.
// Runs --list against a throwaway copy of the repo's apps/ tree (never the real apps/, never the network).
const SCRIPT = fileURLToPath(new URL('./signup-check.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../', import.meta.url));
const FIXTURE = 'zzt59fixture';
const FIXTURE_DOMAIN = 'zzt59fixture.example';

function fixtureRoot(blocked) {
  const root = mkdtempSync(join(tmpdir(), 't59-'));
  cpSync(join(REPO, 'apps'), join(root, 'apps'), { recursive: true, filter: (src) => !/[\\/]node_modules([\\/]|$)/.test(src) });
  cpSync(join(REPO, 'libs'), join(root, 'libs'), { recursive: true });
  mkdirSync(join(root, 'tools', 'synthetic'), { recursive: true });
  cpSync(SCRIPT, join(root, 'tools', 'synthetic', 'signup-check.mjs'));
  const dir = join(root, 'apps', FIXTURE);
  mkdirSync(dir);
  writeFileSync(join(dir, 'content.json'), JSON.stringify({ name: 'T59 fixture', domain: FIXTURE_DOMAIN, source: FIXTURE }));
  writeFileSync(join(dir, 'wrangler.toml'), 'name = "dl-zzt59fixture"\n');
  const production = { env: null, url: 'https://' + FIXTURE_DOMAIN, ...(blocked ? { blocked: 'live steps pending: fixture' } : {}) };
  writeFileSync(join(dir, 'deploy.json'), JSON.stringify({ kind: 'worker', stages: { production } }));
  return root;
}
function listIn(root) {
  const r = spawnSync(process.execPath, [join(root, 'tools', 'synthetic', 'signup-check.mjs'), '--list'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return { domains: JSON.parse(r.stdout), stderr: r.stderr };
}

test('T59: --list omits a fixture site whose deploy.json blocks production, keeps all 11 live sites, and says so on stderr', () => {
  const root = fixtureRoot(true);
  try {
    const { domains, stderr } = listIn(root);
    assert.ok(!domains.includes(FIXTURE_DOMAIN), 'blocked fixture must not be in the matrix');
    assert.deepEqual(domains, APEXES);
    assert.match(stderr, /skip zzt59fixture\.example: apps\/zzt59fixture\/deploy\.json stages\.production\.blocked/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('T59: removing stages.production.blocked (the go-live PR) puts the site back in the matrix', () => {
  const root = fixtureRoot(false);
  try {
    const { domains, stderr } = listIn(root);
    assert.ok(domains.includes(FIXTURE_DOMAIN), 'unblocked fixture must be in the matrix');
    assert.equal(domains.length, APEXES.length + 1);
    for (const d of APEXES) assert.ok(domains.includes(d), d);
    assert.equal(stderr.trim(), '');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('T59: no site on main is blocked today, and the workflow builds its matrix from --list', () => {
  assert.deepEqual(blockedSites(), []);
  const wf = readFileSync(join(REPO, '.github', 'workflows', 'signup-synthetic.yml'), 'utf8');
  assert.match(wf, /signup-check\.mjs --list/);
});
