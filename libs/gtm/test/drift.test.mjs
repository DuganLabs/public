// duganlabs T24 / brief F22: drift detection tests (fixture-backed, offline, zero live GTM API calls).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { LIB_ROOT, findLeaks, generateContainer, loadSources } from '../src/generate.js';
import { DRIFT_EXIT, compareContainer, detectDrift, executeAutoRevert, normalizeContainer } from '../src/drift.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const CLI = join(LIB_ROOT, 'src', 'cli.js');
const SECRET = 'FAKE-READONLY-CREDENTIAL-do-not-print';
const roots = [];
const clone = (v) => JSON.parse(JSON.stringify(v));

function tmpRoot(apps = ['example', 'sample-b', 'opted-out']) {
  const root = mkdtempSync(join(tmpdir(), 'gtm-t24-'));
  roots.push(root);
  cpSync(join(LIB_ROOT, 'base'), join(root, 'base'), { recursive: true });
  mkdirSync(join(root, 'apps'));
  for (const a of apps) cpSync(join(FIXTURES, 'apps', a + '.json'), join(root, 'apps', a + '.json'));
  return root;
}
function cli(args, env = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, GTM_SERVICE_ACCOUNT_JSON: '', GTM_READONLY_SERVICE_ACCOUNT_JSON: '', ...env } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
function snapDir(entries) {
  const d = mkdtempSync(join(tmpdir(), 'gtm-t24-snap-'));
  roots.push(d);
  for (const [name, payload] of Object.entries(entries)) writeFileSync(join(d, name), JSON.stringify(payload));
  return d;
}
/** Live-style copy: different ids, live metadata, same semantics. */
function liveLike(p) {
  const c = clone(p);
  const v = c.containerVersion;
  c.accountId = '123'; c.containerId = '456'; c.path = 'accounts/123/containers/456/versions/7';
  v.containerVersionId = '7'; v.fingerprint = '1700000000000';
  const tmap = new Map();
  v.trigger.forEach((t, i) => { tmap.set(t.triggerId, String(100 + i)); t.triggerId = String(100 + i); t.accountId = '123'; t.fingerprint = '1'; });
  v.tag.forEach((t, i) => { t.tagId = String(50 + i); t.fingerprint = '2'; t.firingTriggerId = t.firingTriggerId.map((id) => tmap.get(id)); });
  v.variable.forEach((x, i) => { x.variableId = String(70 + i); x.fingerprint = '3'; });
  return c;
}
const allSnaps = (s, mutate = (p) => p) => {
  const e = {};
  for (const app of ['example', 'sample-b']) for (const env of ['dev', 'stg', 'prd']) {
    const p = generateContainer(s, app, env);
    if (p) e[app + '.' + env + '.json'] = mutate(liveLike(p), app, env);
  }
  return e;
};
test.after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

test('repo: zero opted-in apps, so drift is a clean no-op (exit 0) and reads no credentials', () => {
  const r = cli(['drift', '--live'], { GTM_READONLY_SERVICE_ACCOUNT_JSON: SECRET });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /drift check skipped \(no apps opted in/);
  assert.ok(!r.out.includes(SECRET));
});

test('normalize strips volatile metadata and resolves trigger ids to names', () => {
  const s = loadSources(tmpRoot());
  const p = generateContainer(s, 'example', 'prd');
  assert.equal(JSON.stringify(normalizeContainer(liveLike(p)).version), JSON.stringify(normalizeContainer(p).version));
});

test('clean match: live-style snapshot equals repo -> exit 0, clean run recorded', () => {
  const root = tmpRoot();
  const s = loadSources(root);
  const d = snapDir(allSnaps(s));
  const r = cli(['drift', '--root', root, '--snapshot', d]);
  assert.equal(r.code, 0, r.err + r.out);
  assert.match(r.out, /drift check clean/);
  assert.match(r.out, /clean run recorded/);
  const j = cli(['drift', '--root', root, '--snapshot', d, '--format', 'json']);
  assert.equal(j.code, 0);
  assert.equal(JSON.parse(j.out).status, 'clean');
});

test('normal drift: added, removed and modified entities -> exit 2 and zero-PII/zero-secret report', async () => {
  const root = tmpRoot();
  const s = loadSources(root);
  const d = snapDir(allSnaps(s, (p, app, env) => {
    if (app === 'example' && env === 'prd') {
      p.containerVersion.variable[0].parameter[0].value = 'changed';
      p.containerVersion.variable.pop();
      p.containerVersion.tag.push({ tagId: '99', name: 'dl - manual tag', type: 'googtag', firingTriggerId: ['100'], consentSettings: { consentStatus: 'needed', consentType: { type: 'list', list: [{ type: 'template', value: 'analytics_storage' }] } }, notes: 'contact ops@example.com' });
    }
    return p;
  }));
  const r = cli(['drift', '--root', root, '--snapshot', d, '--format', 'both']);
  assert.equal(r.code, DRIFT_EXIT.drift, r.out + r.err);
  const text = r.out + r.err;
  assert.match(text, /variable .* modified/);
  assert.match(text, /tag "dl - manual tag" added/);
  assert.ok(!text.includes('ops@example.com'));
  assert.deepEqual(findLeaks(text), []);
  const res = await detectDrift(s, { app: 'example', env: 'prd', snapshots: [{ app: 'example', environment: 'prd', source: 'snapshot', payload: generateContainer(s, 'example', 'prd') }] });
  assert.equal(res.exitCode, 0);
});

test('consent downgrade: removed consent type, notSet, pre-consent trigger, rogue tag -> exit 3 critical', () => {
  const s = loadSources(tmpRoot());
  const repo = generateContainer(s, 'example', 'prd');
  const tag = (p) => p.containerVersion.tag.find((t) => t.name === 'dl - google tag');
  // removed consent type
  let live = clone(repo); tag(live).consentSettings.consentType.list = [];
  let c = compareContainer(repo, live);
  assert.equal(c.status, 'consent-downgrade');
  assert.match(c.consentDowngrades[0].reason, /required consent type removed: analytics_storage/);
  // notSet
  live = clone(repo); tag(live).consentSettings = { consentStatus: 'notSet' };
  c = compareContainer(repo, live);
  assert.equal(c.status, 'consent-downgrade');
  // removed settings
  live = clone(repo); delete tag(live).consentSettings;
  assert.equal(compareContainer(repo, live).status, 'consent-downgrade');
  // pre-consent trigger: built-in All Pages
  live = clone(repo); tag(live).firingTriggerId = ['2147479553'];
  c = compareContainer(repo, live);
  assert.equal(c.status, 'consent-downgrade');
  assert.match(c.consentDowngrades[0].reason, /pre-consent trigger/);
  // pre-consent trigger defined in the container (gtm.js custom event)
  live = clone(repo);
  live.containerVersion.trigger.push({ triggerId: '9', name: 'manual - page view', type: 'pageview' });
  tag(live).firingTriggerId = ['9'];
  assert.equal(compareContainer(repo, live).status, 'consent-downgrade');
  // rogue non-essential tag without consent settings
  live = clone(repo);
  live.containerVersion.tag.push({ tagId: '77', name: 'manual - pixel', type: 'html', firingTriggerId: ['1'] });
  c = compareContainer(repo, live);
  assert.equal(c.status, 'consent-downgrade');
  assert.match(c.consentDowngrades.map((x) => x.reason).join(' '), /rogue non-essential tag/);
  // workspace + live wrappers
  const w = compareContainer(repo, { containerVersion: repo.containerVersion });
  assert.equal(w.status, 'clean');
});

test('consent downgrade via CLI exits 3', () => {
  const root = tmpRoot();
  const s = loadSources(root);
  const d = snapDir(allSnaps(s, (p, app, env) => {
    if (app === 'example' && env === 'prd') p.containerVersion.tag[0].consentSettings = { consentStatus: 'notNeeded' };
    return p;
  }));
  const r = cli(['drift', '--root', root, '--snapshot', d]);
  assert.equal(r.code, 3, r.out + r.err);
  assert.match(r.err, /CONSENT DOWNGRADE \(critical\)/);
});

test('fail closed: opted-in app without snapshot, and --live with missing read-only credentials (names only)', () => {
  const root = tmpRoot();
  let r = cli(['drift', '--root', root]);
  assert.equal(r.code, 1);
  assert.match(r.err, /needs --snapshot/);
  r = cli(['drift', '--root', root, '--live']);
  assert.equal(r.code, 1);
  assert.match(r.err, /fail closed/);
  assert.match(r.err, /GTM_READONLY_SERVICE_ACCOUNT_JSON/);
  r = cli(['drift', '--root', root, '--live'], { GTM_READONLY_SERVICE_ACCOUNT_JSON: SECRET, GTM_ACCOUNT_ID_EXAMPLE: 'a', GTM_ACCOUNT_ID_SAMPLE_B: 'a', ...Object.fromEntries(['EXAMPLE', 'SAMPLE_B'].flatMap((a) => ['DEV', 'STG', 'PRD'].map((e) => ['GTM_CONTAINER_ID_' + a + '_' + e, 'c']))) });
  assert.equal(r.code, 1);
  assert.match(r.err, /zero live GTM API calls/);
  assert.ok(!(r.out + r.err).includes(SECRET));
});

test('mocked fetcher: live read through injected read-only fetcher, errors redacted', async () => {
  const s = loadSources(tmpRoot());
  const envVars = { GTM_READONLY_SERVICE_ACCOUNT_JSON: SECRET };
  for (const a of ['EXAMPLE', 'SAMPLE_B']) { envVars['GTM_ACCOUNT_ID_' + a] = 'acct'; for (const e of ['DEV', 'STG', 'PRD']) envVars['GTM_CONTAINER_ID_' + a + '_' + e] = 'cont'; }
  const calls = [];
  const fetcher = async ({ app, environment }) => { calls.push(app + '/' + environment); return { live: liveLike(generateContainer(s, app, environment)), workspace: liveLike(generateContainer(s, app, environment)) }; };
  const ok = await detectDrift(s, { live: true, fetcher, envVars });
  assert.equal(ok.exitCode, 0);
  assert.equal(calls.length, 4);
  assert.ok(ok.report.checked.some((c) => c.endsWith('/workspace')));
  const drift = await detectDrift(s, { app: 'example', env: 'dev', live: true, envVars, fetcher: async ({ app, environment }) => { const p = liveLike(generateContainer(s, app, environment)); p.containerVersion.variable.pop(); return p; } });
  assert.equal(drift.exitCode, 2);
  await assert.rejects(detectDrift(s, { live: true, envVars: {}, fetcher }), /fail closed/);
  await assert.rejects(detectDrift(s, { app: 'example', env: 'dev', live: true, envVars, fetcher: async () => { throw new Error('bad ' + SECRET); } }), (e) => !e.message.includes(SECRET));
});

test('auto-revert is OFF by default; enabled gives a dry-run plan; executes only via injected transport', async () => {
  const root = tmpRoot();
  const s = loadSources(root);
  const snaps = [{ app: 'example', environment: 'prd', source: 'snapshot', payload: (() => { const p = generateContainer(s, 'example', 'prd'); const c = clone(p); c.containerVersion.variable.pop(); return c; })() }];
  const off = await detectDrift(s, { app: 'example', env: 'prd', snapshots: snaps });
  assert.equal(off.report.autoRevert.enabled, false);
  assert.equal(off.report.autoRevert.plans.length, 0);
  await assert.rejects(executeAutoRevert(off.report, { transport: async () => ({ status: 200 }) }), /off/);
  const on = await detectDrift(s, { app: 'example', env: 'prd', snapshots: snaps, autoRevert: true, pr: '1' });
  assert.equal(on.exitCode, 2);
  assert.equal(on.report.autoRevert.plans.length, 1);
  assert.equal(on.report.autoRevert.plans[0].mode, 'dry-run');
  assert.match(on.report.autoRevert.plans[0].command, /cli\.js publish --app example --env prd --pr 1/);
  await assert.rejects(executeAutoRevert(on.report, {}), /no GTM API transport/);
  const seen = [];
  const done = await executeAutoRevert(on.report, { transport: async (req) => { seen.push(req); return { status: 200 }; } });
  assert.equal(done[0].status, 200);
  assert.equal(seen[0].action, 'republish-repo-container');
  const d = snapDir({ 'example.prd.json': snaps[0].payload });
  const r = cli(['drift', '--root', root, '--app', 'example', '--env', 'prd', '--snapshot', d, '--auto-revert']);
  assert.equal(r.code, 2);
  assert.match(r.err, /auto-revert \(dry-run/);
});
