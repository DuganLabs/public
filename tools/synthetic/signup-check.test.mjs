// Unit tests for the signup synthetic payload. Run: node --test tools/synthetic/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sites, closedSites, blockedSites, syntheticPayload, sitekeyAllows, widgets } from './signup-check.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
  mkdirSync(join(root, 'services', 'tenant-site'), { recursive: true });
  cpSync(join(REPO, 'services', 'tenant-site', 'tenants'), join(root, 'services', 'tenant-site', 'tenants'), { recursive: true });
  cpSync(join(REPO, 'services', 'tenant-site', 'wrangler.toml'), join(root, 'services', 'tenant-site', 'wrangler.toml'));
  cpSync(join(REPO, 'services', 'tenant-site', 'deploy.json'), join(root, 'services', 'tenant-site', 'deploy.json'));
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

// greenput/T828534 (F33): each --site run reports whether that apex's signup was exercised or
// Cloudflare challenged the runner. Runs the real CLI against a stubbed global fetch (no network).
const STUB = `
const scenario = '__SCENARIO__';
const res = (status, body, headers = {}) => new Response(body, { status, headers });
const page = '<form id="lead" method="post" action="/api/lead" data-sitekey="' + '__SITEKEY__' + '"><input type="email" name="email"></form>';
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method ?? 'GET').toUpperCase();
  const accept = new Headers(init.headers ?? {}).get('accept') ?? '';
  if (scenario === 'challenged-get') return res(403, '<html><title>Just a moment...</title></html>', { 'cf-mitigated': 'challenge' });
  if (method === 'GET' && u.pathname === '/lead-form') return res(302, '', { location: '/login' });
  if (method === 'GET') return res(200, page, { 'content-security-policy': 'script-src https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com' });
  if (u.hostname.startsWith('private.')) return res(401, '{}');
  if (scenario === 'challenged-post' && accept.includes('application/json')) return res(403, '<html>cf-chl- widget</html>');
  if (scenario === 'broken-post') return res(500, '{"error":"server"}');
  if (accept.includes('application/json')) return res(400, '{"error":"verify"}');
  return res(303, '', { location: 'https://' + u.hostname + '/?error=verify#lead' });
};
`;

function runSite(domain, scenario) {
  const dir = mkdtempSync(join(tmpdir(), 't828534-'));
  try {
    const stub = join(dir, 'stub.mjs');
    const summary = join(dir, 'summary.md');
    const sitekey = sites().find((s) => s.domain === domain)?.sitekey ?? '';
    writeFileSync(stub, STUB.replace('__SCENARIO__', scenario).replace('__SITEKEY__', sitekey));
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, SCRIPT, '--site', domain], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
    });
    const summaryText = (() => { try { return readFileSync(summary, 'utf8'); } catch { return ''; } })();
    return { status: r.status, out: r.stdout + r.stderr, summary: summaryText };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

for (const domain of ['greenput.com', 'hipowerinc.com']) {
  test(`T828534: ${domain} reports "exercised" when the form, CSP and intake checks ran`, () => {
    const r = runSite(domain, 'exercised');
    assert.equal(r.status, 0, r.out);
    assert.ok(r.out.includes(`SIGNUP-COVERAGE ${domain}: exercised`), r.out);
    assert.ok(!r.out.includes('challenged (not exercised)'), r.out);
    assert.ok(r.summary.includes(`- SIGNUP-COVERAGE ${domain}: exercised`), 'the job summary gets the same row');
  });
}

for (const scenario of ['challenged-get', 'challenged-post']) {
  test(`T828534: a Cloudflare challenge (${scenario}) reports "challenged (not exercised)", stays a warning, and exits 0`, () => {
    const r = runSite('greenput.com', scenario);
    assert.equal(r.status, 0, r.out);
    assert.ok(r.out.includes('SIGNUP-COVERAGE greenput.com: challenged (not exercised)'), r.out);
    assert.ok(!r.out.includes('SIGNUP-COVERAGE greenput.com: exercised'), 'a challenged apex is never reported as exercised');
    assert.ok(r.summary.includes('- SIGNUP-COVERAGE greenput.com: challenged (not exercised)'));
  });
}

test('T828534: a broken intake still exits 1 and prints no coverage line', () => {
  const r = runSite('greenput.com', 'broken-post');
  assert.equal(r.status, 1, r.out);
  assert.ok(!r.out.includes('SIGNUP-COVERAGE'), r.out);
});
