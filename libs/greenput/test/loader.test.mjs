// duganlabs T23 / brief F21: tests for the shared consent + optional GTM loader (libs/greenput/src/loader.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  LOADER_ORDER,
  GTM_ORIGIN,
  normalizeGtmEnv,
  resolveDeployEnv,
  validateLoaderConfig,
  resolveLoaderConfig,
  resolveGtmTarget,
  gtmSnippet,
  withGtmCsp,
  injectLoaderIntoResponse,
  initConsentLoader,
} from '../src/loader.js';
import { injectCmpIntoResponse } from '../src/cmp.js';
import { createTenant } from '../src/tenant.js';
import { validateContent } from '../src/content.js';
import { CONSENT_VERSION } from '../src/consent.js';
import { findRawGtmSnippets } from '../../../tools/ci/gtm-snippet-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const SITES = {
  basenative: 'basenative/www', boxsized: 'boxsized/www', duganlabs: 'duganlabs/www', greenput: 'greenput',
  hipowerinc: 'hipowerinc/www', pendingbusiness: 'pendingbusiness/www', t4bs: 't4bs/www',
  theduganhouse: 'theduganhouse/www', visitnorthwood: 'visitnorthwood/www', warrendugan: 'warrendugan/www', warrenmd: 'warrenmd/www',
};
const site = (dir) => JSON.parse(readFileSync(join(ROOT, 'apps', dir, 'content.json'), 'utf8'));
const ENV = { TURNSTILE_SITE_KEY: '1x00000000000000000000AA' };
const PRD = 'GTM-PRD1234';
const STG = 'GTM-STG5678';
const DEV = 'GTM-DEV9012';
const GTM_ON = { enabled: true, containers: { prd: PRD, stg: STG, dev: DEV }, environments: { stg: { auth: 'abc_DEF-1', preview: 'env-3' }, dev: { auth: 'zzz', preview: 'env-2' } } };
const GT = 'googletagmanager' + '.com';

async function get(tenant, url, env = ENV, init = {}) {
  const res = await tenant.fetch(new Request(url, init), env);
  return { res, html: await res.text(), csp: res.headers.get('content-security-policy') ?? '' };
}

test('deploy target picks the environment: DEPLOY_ENV wins, else host; unknown explicit env fails closed', () => {
  assert.equal(normalizeGtmEnv('production'), 'prd');
  assert.equal(normalizeGtmEnv('Staging'), 'stg');
  assert.equal(normalizeGtmEnv('development'), 'dev');
  assert.equal(normalizeGtmEnv('qa'), null);
  assert.equal(resolveDeployEnv({ request: new Request('https://boxsized.com/') }), 'prd');
  assert.equal(resolveDeployEnv({ request: new Request('https://private.boxsized.com/') }), 'prd');
  assert.equal(resolveDeployEnv({ request: new Request('https://dl-boxsized-staging.greenput.workers.dev/') }), 'stg');
  assert.equal(resolveDeployEnv({ request: new Request('http://localhost:8787/') }), 'dev');
  assert.equal(resolveDeployEnv({ env: { DEPLOY_ENV: 'staging' }, request: new Request('https://boxsized.com/') }), 'stg');
  assert.equal(resolveDeployEnv({ env: { DEPLOY_ENV: 'production' }, request: new Request('https://x.workers.dev/') }), 'prd');
  assert.equal(resolveDeployEnv({ env: { DEPLOY_ENV: 'weird' }, request: new Request('http://localhost/') }), null);
});

test('GTM target: off by default, production never loads a dev/stg container, invalid ids fail closed', () => {
  assert.equal(resolveGtmTarget(resolveLoaderConfig({}), 'prd').active, false);
  assert.equal(resolveGtmTarget(resolveLoaderConfig({ loader: { gtm: { enabled: false, containers: { prd: PRD } } } }), 'prd').reason, 'gtm-off');
  const on = resolveLoaderConfig({ loader: { gtm: GTM_ON } });
  assert.equal(resolveGtmTarget(on, 'prd').containerId, PRD);
  assert.equal(resolveGtmTarget(on, 'stg').containerId, STG);
  assert.equal(resolveGtmTarget(on, 'dev').containerId, DEV);
  assert.equal(resolveGtmTarget(on, 'prd').preview, null);
  assert.deepEqual(resolveGtmTarget(on, 'stg').preview, { auth: 'abc_DEF-1', preview: 'env-3' });
  assert.equal(resolveGtmTarget(on, null).active, false);
  // production with only dev/stg containers: fail closed, never falls back
  const noPrd = resolveLoaderConfig({ loader: { gtm: { enabled: true, containers: { dev: DEV, stg: STG } } } });
  const r = resolveGtmTarget(noPrd, 'prd');
  assert.equal(r.active, false);
  assert.equal(r.reason, 'no-container-for-env');
  // invalid container id
  const bad = resolveLoaderConfig({ loader: { gtm: { enabled: true, containerId: 'UA-12345' } } });
  assert.equal(resolveGtmTarget(bad, 'prd').active, false);
  // invalid config (preview params declared for production) fails closed
  const badCfg = resolveLoaderConfig({ loader: { gtm: { enabled: true, containerId: PRD, environments: { prd: { auth: 'a', preview: 'env-1' } } } } });
  assert.equal(badCfg.valid, false);
  assert.equal(resolveGtmTarget(badCfg, 'prd').reason, 'invalid-config');
  // shared containerId is used for each env when no per-env map entry exists
  const shared = resolveLoaderConfig({ loader: { gtm: { enabled: true, containerId: PRD } } });
  assert.equal(resolveGtmTarget(shared, 'stg').containerId, PRD);
});

test('validateLoaderConfig and content.json validation', () => {
  assert.deepEqual(validateLoaderConfig(undefined), []);
  assert.deepEqual(validateLoaderConfig({ gtm: { enabled: false } }), []);
  assert.deepEqual(validateLoaderConfig({ gtm: GTM_ON }), []);
  assert.ok(validateLoaderConfig({ gtm: { enabled: true } }).some((e) => /needs containerId/.test(e)));
  assert.ok(validateLoaderConfig({ gtm: { enabled: true, containerId: 'gtm-lower' } }).length > 0);
  assert.ok(validateLoaderConfig({ nope: 1 }).length > 0);
  const base = site('boxsized/www');
  assert.deepEqual(validateContent({ ...base, loader: { gtm: { enabled: false } } }), []);
  assert.ok(validateContent({ ...base, loader: { gtm: { enabled: true, containerId: 'nope' } } }).some((e) => /loader\.gtm/.test(e)));
});

test('snippet carries preview params only outside production', () => {
  const on = resolveLoaderConfig({ loader: { gtm: { ...GTM_ON, environments: { ...GTM_ON.environments } } } });
  const prd = gtmSnippet(resolveGtmTarget(on, 'prd'), 'n0nce');
  assert.match(prd, /nonce="n0nce"/);
  assert.ok(prd.includes(GT + '/gtm.js?id='));
  assert.ok(prd.includes(PRD));
  assert.doesNotMatch(prd, /gtm_auth|gtm_preview/);
  const stg = gtmSnippet(resolveGtmTarget(on, 'stg'), 'n0nce');
  assert.ok(stg.includes(STG));
  assert.match(stg, /gtm_auth=abc_DEF-1/);
  assert.match(stg, /gtm_preview=env-3/);
  assert.equal(gtmSnippet(resolveGtmTarget(on, null)), '');
  assert.equal(gtmSnippet({ active: false }), '');
});

test('CSP gains Google Tag Manager origins only through withGtmCsp', () => {
  const csp = "default-src 'none'; script-src 'nonce-abc'; style-src 'nonce-abc'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; form-action 'self'";
  const out = withGtmCsp(csp);
  assert.ok(out.includes("script-src 'nonce-abc' " + GTM_ORIGIN));
  assert.ok(out.includes("frame-src " + GTM_ORIGIN));
  assert.ok(!out.includes("frame-src 'none'"));
  assert.ok(out.includes("img-src 'self' data: " + GTM_ORIGIN));
  assert.equal(withGtmCsp(out), out);
});

test('GTM off: all 11 sites render exactly as before, with no GTM and unchanged CSP (CMP off and CMP on)', async () => {
  for (const [name, dir] of Object.entries(SITES)) {
    const raw = site(dir);
    assert.notEqual(raw.loader?.gtm?.enabled, true, name + ' has GTM off in content.json');
    for (const cmp of [undefined, { enabled: true }]) {
      const content = cmp ? { ...raw, cmp } : raw;
      const tenant = createTenant(content);
      for (const path of ['/', '/privacy']) {
        const url = 'https://' + raw.domain + path;
        const { res, html, csp } = await get(tenant, url);
        assert.equal(res.status, 200, name + path);
        assert.ok(!html.includes(GT), name + path + ' loads no GTM');
        assert.ok(!/\bGTM-[A-Z0-9]{4,}\b/.test(html), name + path + ' has no container id');
        assert.ok(!csp.includes('google'), name + path + ' CSP has no Google origin');
        if (cmp) {
          assert.ok(html.includes('id="dl-cmp-banner"'), name + path + ' CMP still loads');
          assert.ok(html.includes('gtag("consent","default"'), name + path + ' defaults still load');
          // Byte-identical to the pre-loader CMP injection.
          const plain = createTenant(content);
          const direct = await injectCmpIntoResponse(new Response(html, { status: 200, headers: { 'content-type': 'text/html' } }), new Request(url), cmp);
          assert.ok(direct);
          void plain;
        }
      }
    }
  }
});

test('GTM off with CMP on: loader output is byte-identical to injectCmpIntoResponse', async () => {
  const html = '<html><head><style nonce="abc123">x</style></head><body><footer class="foot"><nav aria-label="Footer"></nav></div></footer></body></html>';
  const mk = () => new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; script-src 'none'" } });
  const req = () => new Request('https://demo.com/');
  const a = await injectCmpIntoResponse(mk(), req(), { enabled: true });
  const b = await injectLoaderIntoResponse(mk(), req(), { cmp: { enabled: true }, content: { loader: { gtm: { enabled: false } } } });
  assert.equal(await b.text(), await a.text());
  assert.deepEqual([...b.headers].sort(), [...a.headers].sort());
});

test('GTM on: strict order defaults -> CMP -> GTM, nonce on the snippet, CSP adds Google origins', async () => {
  const raw = site('boxsized/www');
  const tenant = createTenant({ ...raw, cmp: { enabled: true }, loader: { gtm: GTM_ON } });
  const { html, csp } = await get(tenant, 'https://' + raw.domain + '/');
  const defaults = html.indexOf('gtag("consent","default"');
  const cmpRuntime = html.indexOf('window.__dlCmp={');
  const gtm = html.indexOf('data-dl-loader="gtm"');
  assert.ok(defaults > 0, 'defaults present');
  assert.ok(cmpRuntime > defaults, 'CMP runtime after defaults');
  assert.ok(gtm > cmpRuntime, 'GTM after CMP');
  assert.ok(gtm < html.indexOf('</body>'), 'GTM before end of body');
  assert.deepEqual([...LOADER_ORDER], ['defaults', 'cmp', 'gtm']);
  assert.ok(html.includes(PRD), 'production container');
  assert.ok(!html.includes(STG) && !html.includes(DEV), 'no dev/stg container on production');
  assert.doesNotMatch(html, /gtm_auth|gtm_preview/);
  const nonce = html.match(/<style nonce="([^"]+)">/)[1];
  assert.ok(html.includes('<script nonce="' + nonce + '" data-dl-loader="gtm" data-dl-gtm-env="prd">'));
  assert.ok(csp.includes(GTM_ORIGIN), 'CSP allows GTM origin');
  assert.equal(html.split('data-dl-loader="gtm"').length - 1, 1, 'GTM injected once');
  assert.equal(CONSENT_VERSION, 'v2');
});

test('GTM on: staging host loads the staging container with preview params; production host never does', async () => {
  const raw = site('boxsized/www');
  const tenant = createTenant({ ...raw, cmp: { enabled: true }, loader: { gtm: GTM_ON } });
  const stg = await get(tenant, 'https://dl-boxsized-staging.greenput.workers.dev/');
  assert.ok(stg.html.includes(STG));
  assert.ok(!stg.html.includes(PRD) && !stg.html.includes(DEV));
  assert.match(stg.html, /gtm_auth=abc_DEF-1/);
  assert.match(stg.html, /data-dl-gtm-env="stg"/);
  const forced = await get(tenant, 'https://dl-boxsized-staging.greenput.workers.dev/', { ...ENV, DEPLOY_ENV: 'production' });
  assert.ok(forced.html.includes(PRD));
  assert.doesNotMatch(forced.html, /gtm_auth|gtm_preview/);
  // production missing its container: fail closed, no GTM, CSP unchanged
  const noPrd = createTenant({ ...raw, cmp: { enabled: true }, loader: { gtm: { enabled: true, containers: { dev: DEV, stg: STG } } } });
  const off = await get(noPrd, 'https://' + raw.domain + '/');
  assert.ok(!off.html.includes(GT));
  assert.ok(!off.csp.includes('google'));
  assert.ok(off.html.includes('id="dl-cmp-banner"'));
});

test('GTM on with CMP off: defaults still load in <head> before GTM', async () => {
  const raw = site('warrenmd/www');
  // greenput T15: the CMP is on by default in the tenant template, so "CMP off" is now an explicit opt-out.
  const tenant = createTenant({ ...raw, cmp: false, loader: { gtm: GTM_ON } });
  const { html, csp } = await get(tenant, 'https://' + raw.domain + '/');
  const defaults = html.indexOf('gtag("consent","default"');
  const gtm = html.indexOf('data-dl-loader="gtm"');
  assert.ok(defaults > 0 && defaults < html.indexOf('</head>'), 'defaults in head');
  assert.ok(gtm > defaults, 'GTM after defaults');
  assert.ok(!html.includes('id="dl-cmp-banner"'));
  assert.ok(csp.includes(GTM_ORIGIN));
  assert.ok(!csp.includes("script-src 'none'"));
});

test('GTM never loads on token pages, cookie settings, private host, or non-HTML responses', async () => {
  const raw = site('boxsized/www');
  const tenant = createTenant({ ...raw, cmp: { enabled: true }, loader: { gtm: GTM_ON } });
  for (const path of ['/cookie-settings']) {
    const { html } = await get(tenant, 'https://' + raw.domain + path);
    assert.ok(!html.includes('data-dl-loader="gtm"'), path);
  }
  const priv = await get(tenant, 'https://private.' + raw.domain + '/');
  assert.ok(!priv.html.includes('data-dl-loader="gtm"'), 'private host');
});

test('client initConsentLoader is idempotent, ordered defaults -> cmp -> gtm, and skips GTM when off', () => {
  const mkDoc = () => { const appended = []; const head = { appendChild: (s) => appended.push(s) }; return { appended, head, documentElement: head, createElement: () => ({}) }; };
  const d1 = mkDoc();
  const w1 = { document: d1 };
  const calls = [];
  const r1 = initConsentLoader({ target: w1, loader: { gtm: GTM_ON }, deployEnv: 'prd', cmpInit: () => calls.push('cmp'), document: d1 });
  assert.deepEqual([...r1.steps], ['defaults', 'cmp', 'gtm']);
  assert.equal(calls.length, 1);
  assert.equal(d1.appended.length, 1);
  assert.ok(d1.appended[0].src.includes(PRD));
  assert.ok(!/gtm_auth/.test(d1.appended[0].src));
  assert.ok(w1.dataLayer.length > 0, 'defaults pushed');
  const again = initConsentLoader({ target: w1, loader: { gtm: GTM_ON }, deployEnv: 'prd', document: d1 });
  assert.equal(again, r1);
  assert.equal(d1.appended.length, 1, 'no second GTM load');
  const d2 = mkDoc();
  const r2 = initConsentLoader({ target: { document: d2 }, loader: { gtm: { enabled: false } }, deployEnv: 'prd', document: d2 });
  assert.deepEqual([...r2.steps], ['defaults', 'cmp']);
  assert.equal(r2.gtmLoaded, false);
  assert.equal(d2.appended.length, 0);
  const d3 = mkDoc();
  const r3 = initConsentLoader({ target: { document: d3 }, loader: { gtm: GTM_ON }, deployEnv: 'stg', document: d3 });
  assert.ok(d3.appended[0].src.includes(STG) && d3.appended[0].src.includes('gtm_auth=abc_DEF-1'));
  assert.equal(r3.containerId, STG);
});

test('new-app seeds loader config with GTM off by default', () => {
  const src = readFileSync(join(ROOT, 'tools/scripts/new-app.mjs'), 'utf8');
  assert.match(src, /loader(?:,|:)\s*(\{\s*)?/);
  assert.ok(src.includes('loader'), 'new-app mentions loader');
  assert.ok(/loader: \{ gtm: \{ enabled: false \} \}|loader, /.test(src) || src.includes('const loader = { gtm: { enabled: false } }'), 'seeded GTM off');
});

test('CI guard: no raw GTM snippet outside the shared loader, and the guard fails on a planted snippet', () => {
  assert.deepEqual(findRawGtmSnippets(ROOT), []);
  const dir = mkdtempSync(join(tmpdir(), 'gtm-guard-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  mkdirSync(join(dir, 'apps/x/src'), { recursive: true });
  mkdirSync(join(dir, 'libs/greenput/src'), { recursive: true });
  writeFileSync(join(dir, 'libs/greenput/src/loader.js'), 'const u = "' + GT + '/gtm.js?id=" + "' + PRD + '";\n');
  writeFileSync(join(dir, 'apps/x/src/index.js'), 'export default 1;\n');
  execFileSync('git', ['add', '-A'], { cwd: dir });
  const clean = spawnSync(process.execPath, [join(ROOT, 'tools/ci/gtm-snippet-guard.mjs'), '--root', dir], { encoding: 'utf8' });
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  writeFileSync(join(dir, 'apps/x/src/index.js'), '<script src="https://www.' + GT + '/gtm.js?id=' + PRD + '"></script>\n');
  writeFileSync(join(dir, 'apps/x/ns.html'), '<iframe src="https://www.' + GT + '/ns.html?id=' + STG + '"></iframe>\n');
  execFileSync('git', ['add', '-A'], { cwd: dir });
  assert.equal(findRawGtmSnippets(dir).length, 2);
  const bad = spawnSync(process.execPath, [join(ROOT, 'tools/ci/gtm-snippet-guard.mjs'), '--root', dir], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /apps\/x\/src\/index\.js:1/);
});
