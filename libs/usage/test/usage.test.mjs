// duganlabs T18 / brief F16: fixture-backed tests for the read-only usage-meter collector.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { METERS, collectUsage, credentialState } from '../src/collect.js';
import { renderJson, renderMarkdown } from '../src/report.js';
import { redact } from '../src/redact.js';
import { run } from '../src/cli.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, 'fixtures');
const CLI = join(HERE, '..', 'src', 'cli.js');
const f = (n) => join(FIX, n);
const NOW = new Date('2026-12-19T16:00:00Z');
const ALL = { github: f('github-actions.json'), nx: f('nx-cloud.json'), grok: f('grok-snapshots.json'), local: f('local-hermes.json'), openrouterKey: f('openrouter-key.json'), openrouterCredits: f('openrouter-credits.json') };
const IDS = ['github_actions_minutes', 'nx_cloud_credits', 'grok_bot_pool', 'local_ollama_hermes', 'openrouter_key_credits'];
// Placeholder credentials for tests: low-entropy, descriptive, never real.
const GOOD_KEY = 'placeholder-test-credential';
const meter = (r, id) => r.meters.find((m) => m.id === id);

function noNetwork() {
  const calls = [];
  const impl = async (url, init) => { calls.push({ url, method: init?.method }); throw new Error('network must not be used'); };
  impl.calls = calls;
  return impl;
}
function stubFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, method: init?.method, auth: init?.headers?.Authorization });
    const r = routes[url];
    if (!r) return { ok: false, status: 404, json: async () => ({}) };
    if (r.throw) throw new Error('boom ' + GOOD_KEY);
    return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => { if (r.badJson) throw new Error('bad'); return r.body; } };
  };
  impl.calls = calls;
  return impl;
}
const GH_URL = 'https://api.github.com/organizations/DuganLabs/settings/billing/usage';
const OR_KEY = 'https://openrouter.ai/api/v1/key';
const OR_CREDITS = 'https://openrouter.ai/api/v1/credits';

test('defines exactly the five F16 meters', () => {
  assert.deepEqual(METERS.map((m) => m.id), IDS);
});

test('nothing configured: every meter is unknown with null value and reason not_configured, no network', async () => {
  const fetchImpl = noNetwork();
  const r = await collectUsage({ envVars: {}, fetchImpl, now: NOW });
  assert.equal(r.meters.length, 5);
  for (const m of r.meters) {
    assert.equal(m.status, 'unknown', m.id);
    assert.equal(m.reason, 'not_configured', m.id);
    assert.equal(m.value, null, m.id);
  }
  assert.deepEqual(r.summary, { measured: 0, unknown: 5 });
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(r.generatedAt, NOW.toISOString());
  assert.equal(r.readOnly, true);
  assert.equal(r.zeroSpend, true);
});

test('github actions: measured from usageItems (actions minutes only)', async () => {
  const m = meter(await collectUsage({ files: { github: ALL.github }, envVars: {}, now: NOW }), 'github_actions_minutes');
  assert.equal(m.status, 'measured');
  assert.equal(m.value, 130.5);
  assert.equal(m.unit, 'minutes');
  assert.equal(m.period, '2026-12');
});

test('github actions: measured from a plain minutes field, including a real zero', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-'));
  try {
    writeFileSync(join(dir, 'z.json'), JSON.stringify({ minutes: 0 }));
    const m = meter(await collectUsage({ files: { github: join(dir, 'z.json') }, envVars: {} }), 'github_actions_minutes');
    assert.equal(m.status, 'measured');
    assert.equal(m.value, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('github actions: unknown fallback for missing, malformed and bad-shape files', async () => {
  for (const [file, reason] of [[f('nope.json'), 'file_not_found'], [f('malformed.json'), 'malformed_source'], [f('github-bad-shape.json'), 'malformed_source']]) {
    const m = meter(await collectUsage({ files: { github: file }, envVars: {} }), 'github_actions_minutes');
    assert.equal(m.status, 'unknown');
    assert.equal(m.reason, reason);
    assert.equal(m.value, null);
  }
});

test('nx cloud credits: measured and unknown fallback', async () => {
  const ok = meter(await collectUsage({ files: { nx: ALL.nx }, envVars: {} }), 'nx_cloud_credits');
  assert.equal(ok.status, 'measured');
  assert.equal(ok.value, 1250);
  assert.equal(ok.metrics.creditsIncluded, 30000);
  const bad = meter(await collectUsage({ files: { nx: ALL.github }, envVars: {} }), 'nx_cloud_credits');
  assert.equal(bad.status, 'unknown');
  assert.equal(bad.reason, 'malformed_source');
  assert.equal(bad.value, null);
  const none = meter(await collectUsage({ envVars: {} }), 'nx_cloud_credits');
  assert.equal(none.reason, 'not_configured');
});

test('grok bot pool: latest snapshot wins, measured; unknown fallback', async () => {
  const m = meter(await collectUsage({ files: { grok: ALL.grok }, envVars: {} }), 'grok_bot_pool');
  assert.equal(m.status, 'measured');
  assert.equal(m.value, 79.3);
  assert.equal(m.metrics.snapshots, 2);
  assert.equal(m.capturedAt, '2026-12-06T01:30:00.000Z');
  const dir = mkdtempSync(join(tmpdir(), 'usage-'));
  try {
    writeFileSync(join(dir, 'empty.json'), JSON.stringify({ snapshots: [] }));
    writeFileSync(join(dir, 'bad.json'), JSON.stringify({ capturedAt: 'yesterday', poolPercent: 140 }));
    const e = meter(await collectUsage({ files: { grok: join(dir, 'empty.json') }, envVars: {} }), 'grok_bot_pool');
    assert.equal(e.status, 'unknown'); assert.equal(e.reason, 'no_snapshots'); assert.equal(e.value, null);
    const b = meter(await collectUsage({ files: { grok: join(dir, 'bad.json') }, envVars: {} }), 'grok_bot_pool');
    assert.equal(b.status, 'unknown'); assert.equal(b.reason, 'malformed_source'); assert.equal(b.value, null);
  } finally { rmSync(dir, { recursive: true, force: true });
  }
});

test('local ollama/hermes: measured token totals; unknown fallback', async () => {
  const m = meter(await collectUsage({ files: { local: ALL.local }, envVars: {} }), 'local_ollama_hermes');
  assert.equal(m.status, 'measured');
  assert.equal(m.value, 2100);
  assert.deepEqual(m.metrics, { requests: 4, promptTokens: 1700, completionTokens: 400, totalTokens: 2100 });
  const bad = meter(await collectUsage({ files: { local: f('malformed.json') }, envVars: {} }), 'local_ollama_hermes');
  assert.equal(bad.status, 'unknown'); assert.equal(bad.reason, 'malformed_source'); assert.equal(bad.value, null);
  const dir = mkdtempSync(join(tmpdir(), 'usage-'));
  try {
    writeFileSync(join(dir, 'neg.json'), JSON.stringify({ entries: [{ agent: 'x', promptTokens: -1 }] }));
    const n = meter(await collectUsage({ files: { local: join(dir, 'neg.json') }, envVars: {} }), 'local_ollama_hermes');
    assert.equal(n.status, 'unknown'); assert.equal(n.value, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('openrouter: measured from saved key + credits responses; unknown fallback', async () => {
  const m = meter(await collectUsage({ files: { openrouterKey: ALL.openrouterKey, openrouterCredits: ALL.openrouterCredits }, envVars: {} }), 'openrouter_key_credits');
  assert.equal(m.status, 'measured');
  assert.equal(m.value, 1.25);
  assert.equal(m.metrics.totalCreditsUsd, 10);
  assert.equal(m.metrics.creditsRemainingUsd, 8.75);
  assert.equal(m.metrics.usageDailyUsd, 0.1);
  const bad = meter(await collectUsage({ files: { openrouterKey: ALL.nx }, envVars: {} }), 'openrouter_key_credits');
  assert.equal(bad.status, 'unknown'); assert.equal(bad.reason, 'malformed_source'); assert.equal(bad.value, null);
  const badCredits = meter(await collectUsage({ files: { openrouterKey: ALL.openrouterKey, openrouterCredits: f('malformed.json') }, envVars: {} }), 'openrouter_key_credits');
  assert.equal(badCredits.status, 'unknown'); assert.equal(badCredits.value, null);
});

test('all five measured together', async () => {
  const r = await collectUsage({ files: ALL, envVars: {}, fetchImpl: noNetwork(), now: NOW });
  assert.deepEqual(r.summary, { measured: 5, unknown: 0 });
});

test('per-agent attribution is present for every meter in JSON and Markdown', async () => {
  const r = await collectUsage({ files: ALL, envVars: {}, now: NOW });
  const agentsFor = (id) => r.attribution.filter((a) => a.meter === id);
  for (const id of IDS) assert.ok(agentsFor(id).length >= 1, id);
  assert.deepEqual(agentsFor('local_ollama_hermes').map((a) => [a.agent, a.value]), [['hermes-mini', 1750], ['ollama-tower', 350]]);
  assert.deepEqual(agentsFor('grok_bot_pool').map((a) => a.agent), ['Chief', 'SEM', 'group chats']);
  assert.equal(agentsFor('github_actions_minutes')[0].agent, 'ci');
  // a measured meter without a split is attributed to "unattributed", never invented agents
  const noSplit = await collectUsage({ files: { openrouterKey: ALL.openrouterKey }, envVars: {} });
  assert.deepEqual(agentsFor.call(null, 'openrouter_key_credits').length > 0, true);
  const orow = noSplit.attribution.find((a) => a.meter === 'openrouter_key_credits');
  assert.equal(orow.agent, 'unattributed');
  assert.equal(orow.value, 1.25);
  // unknown meters carry an unknown attribution row
  const empty = await collectUsage({ envVars: {} });
  for (const a of empty.attribution) { assert.equal(a.status, 'unknown'); assert.equal(a.value, null); assert.equal(a.agent, null); }
  assert.equal(empty.attribution.length, 5);
  const md = renderMarkdown(r);
  assert.match(md, /## Per-agent attribution/);
  assert.match(md, /\| hermes-mini \| local_ollama_hermes \| measured \| 1750 \|/);
  const json = JSON.parse(renderJson(r));
  assert.ok(Array.isArray(json.attribution));
});

test('network reads are off by default even when credentials exist', async () => {
  const fetchImpl = noNetwork();
  const r = await collectUsage({ envVars: { OPENROUTER_API_KEY: GOOD_KEY, GH_TOKEN: GOOD_KEY }, fetchImpl });
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(meter(r, 'openrouter_key_credits').reason, 'not_configured');
});

test('live read-only GETs: github and openrouter measured via injected fetch, only GET is used', async () => {
  const fetchImpl = stubFetch({
    [GH_URL]: { body: { usageItems: [{ product: 'actions', quantity: 42, unitType: 'Minutes' }] } },
    [OR_KEY]: { body: { data: { usage: 2.5 } } },
    [OR_CREDITS]: { body: { data: { total_credits: 5, total_usage: 2.5 } } },
  });
  const r = await collectUsage({ allowNetwork: true, envVars: { GITHUB_TOKEN: GOOD_KEY, OPENROUTER_API_KEY: GOOD_KEY }, fetchImpl });
  assert.equal(meter(r, 'github_actions_minutes').value, 42);
  assert.equal(meter(r, 'openrouter_key_credits').value, 2.5);
  assert.equal(meter(r, 'openrouter_key_credits').metrics.creditsRemainingUsd, 2.5);
  assert.equal(fetchImpl.calls.length, 3);
  for (const c of fetchImpl.calls) assert.equal(c.method, 'GET');
  assert.deepEqual(fetchImpl.calls.map((c) => c.url).sort(), [GH_URL, OR_CREDITS, OR_KEY].sort());
  // no inference/completions endpoint is ever contacted
  assert.ok(!fetchImpl.calls.some((c) => /completions|chat|generation/.test(c.url)));
});

test('fail closed: missing credential with network enabled -> unknown credential_missing, no request', async () => {
  const fetchImpl = noNetwork();
  const r = await collectUsage({ allowNetwork: true, envVars: {}, fetchImpl });
  for (const id of ['github_actions_minutes', 'openrouter_key_credits']) {
    assert.equal(meter(r, id).status, 'unknown');
    assert.equal(meter(r, id).reason, 'credential_missing');
    assert.equal(meter(r, id).value, null);
  }
  assert.equal(fetchImpl.calls.length, 0);
});

test('fail closed: malformed credential -> unknown credential_malformed, no request', async () => {
  for (const bad of ['short', 'has space inside value', '   ', 'tab\tinside-value-xx']) {
    const fetchImpl = noNetwork();
    const r = await collectUsage({ allowNetwork: true, envVars: { OPENROUTER_API_KEY: bad, GH_TOKEN: bad }, fetchImpl });
    const expected = bad.trim() === '' ? 'credential_missing' : 'credential_malformed';
    assert.equal(meter(r, 'openrouter_key_credits').reason, expected, JSON.stringify(bad));
    assert.equal(meter(r, 'github_actions_minutes').reason, expected, JSON.stringify(bad));
    assert.equal(fetchImpl.calls.length, 0);
  }
  assert.equal(credentialState({}, ['X']).state, 'missing');
  assert.equal(credentialState({ X: GOOD_KEY }, ['X']).state, 'ok');
});

test('live read failures become unknown, never zero', async () => {
  const env = { GITHUB_TOKEN: GOOD_KEY, OPENROUTER_API_KEY: GOOD_KEY };
  let r = await collectUsage({ allowNetwork: true, envVars: env, fetchImpl: stubFetch({ [GH_URL]: { status: 403 }, [OR_KEY]: { status: 401 } }) });
  assert.equal(meter(r, 'github_actions_minutes').reason, 'http_error');
  assert.equal(meter(r, 'openrouter_key_credits').reason, 'http_error');
  r = await collectUsage({ allowNetwork: true, envVars: env, fetchImpl: stubFetch({ [GH_URL]: { throw: true }, [OR_KEY]: { throw: true } }) });
  assert.equal(meter(r, 'github_actions_minutes').reason, 'request_failed');
  assert.equal(meter(r, 'openrouter_key_credits').reason, 'request_failed');
  r = await collectUsage({ allowNetwork: true, envVars: env, fetchImpl: stubFetch({ [GH_URL]: { badJson: true }, [OR_KEY]: { badJson: true } }) });
  assert.equal(meter(r, 'github_actions_minutes').reason, 'malformed_source');
  for (const m of r.meters) if (m.status === 'unknown') assert.equal(m.value, null);
  // credits endpoint failing does not lose the key usage
  r = await collectUsage({ allowNetwork: true, envVars: env, fetchImpl: stubFetch({ [OR_KEY]: { body: { data: { usage: 3 } } }, [OR_CREDITS]: { status: 500 } }) });
  assert.equal(meter(r, 'openrouter_key_credits').status, 'measured');
  assert.equal(meter(r, 'openrouter_key_credits').metrics.totalCreditsUsd, undefined);
});

test('zero secrets or PII in JSON and Markdown output', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-'));
  try {
    const leakHex = 'a'.repeat(32);
    const leakMail = 'someone' + '@' + 'example-mail.test';
    const leakPrefixed = 'sk-or-v1-' + 'placeholderplaceholder';
    writeFileSync(join(dir, 'local.json'), JSON.stringify({ entries: [
      { agent: 'agent ' + GOOD_KEY, promptTokens: 1, completionTokens: 1 },
      { agent: leakHex, promptTokens: 1, completionTokens: 1 },
      { agent: leakMail, promptTokens: 1, completionTokens: 1 },
      { agent: leakPrefixed, promptTokens: 1, completionTokens: 1 },
      { agent: 'Bearer ' + 'placeholder-bearer-value', promptTokens: 1, completionTokens: 1 },
    ] }));
    const env = { OPENROUTER_API_KEY: GOOD_KEY, GITHUB_TOKEN: GOOD_KEY };
    const r = await collectUsage({ files: { ...ALL, local: join(dir, 'local.json') }, envVars: env, now: NOW });
    for (const out of [renderJson(r, env), renderMarkdown(r, env)]) {
      for (const leak of [GOOD_KEY, leakHex, leakMail, leakPrefixed, 'placeholder-bearer-value', 'fixture-key-label']) assert.ok(!out.includes(leak), 'leaked ' + leak);
    }
    // live path: error details never echo credentials
    const live = await collectUsage({ allowNetwork: true, envVars: env, fetchImpl: stubFetch({ [OR_KEY]: { throw: true }, [GH_URL]: { throw: true } }) });
    assert.ok(!renderJson(live, env).includes(GOOD_KEY));
    assert.ok(!renderJson(live, env).includes('boom'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.equal(redact('plain agent name'), 'plain agent name');
});

function cli(args, env = {}) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
}
const CLI_FILES = ['--github-actions', ALL.github, '--nx-cloud', ALL.nx, '--grok-snapshot', ALL.grok, '--local-usage', ALL.local, '--openrouter-key', ALL.openrouterKey, '--openrouter-credits', ALL.openrouterCredits];

test('CLI end to end: --json with fixtures', () => {
  const p = cli(['report', '--json', '--now', NOW.toISOString(), ...CLI_FILES]);
  assert.equal(p.status, 0, p.stderr);
  const r = JSON.parse(p.stdout);
  assert.equal(r.schema, 'duganlabs.usage-report/v1');
  assert.deepEqual(r.summary, { measured: 5, unknown: 0 });
  assert.equal(r.generatedAt, NOW.toISOString());
});

test('CLI end to end: --markdown and --format both; default is markdown', () => {
  const md = cli(['--markdown', ...CLI_FILES]);
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /^# Usage meters/);
  assert.match(md.stdout, /\| measured \| 79\.3 \| percent/);
  const both = cli(['--format', 'both', ...CLI_FILES]);
  assert.equal(both.status, 0);
  assert.match(both.stdout, /"schema": "duganlabs.usage-report\/v1"/);
  assert.match(both.stdout, /## Per-agent attribution/);
  const def = cli([]);
  assert.equal(def.status, 0);
  assert.match(def.stdout, /^# Usage meters/);
  assert.match(def.stdout, /\| unknown \| unknown \| minutes \| — \| not_configured/);
});

test('CLI end to end: --format=json inline, --out writes a file, unknown meters keep exit 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-'));
  try {
    const out = join(dir, 'report.json');
    const p = cli(['--format=json', '--out', out, '--nx-cloud', f('missing.json')]);
    assert.equal(p.status, 0, p.stderr);
    assert.equal(p.stdout, '');
    const r = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(meter(r, 'nx_cloud_credits').reason, 'file_not_found');
    assert.equal(r.summary.unknown, 5);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CLI usage errors exit 2; --help exits 0; output never echoes secrets', async () => {
  for (const args of [['--bogus'], ['--format', 'xml'], ['frobnicate'], ['--nx-cloud'], ['--now', 'nope'], ['--openrouter-credits', ALL.openrouterCredits]]) {
    const p = cli(args);
    assert.equal(p.status, 2, args.join(' '));
  }
  assert.equal(cli(['--help']).status, 0);
  let out = '', err = '';
  const code = await run(['--json'], { out: (s) => { out += s; }, err: (s) => { err += s; } }, { OPENROUTER_API_KEY: GOOD_KEY });
  assert.equal(code, 0);
  assert.ok(!out.includes(GOOD_KEY) && !err.includes(GOOD_KEY));
  const bad = cli(['--' + GOOD_KEY], { OPENROUTER_API_KEY: GOOD_KEY });
  assert.equal(bad.status, 2);
  assert.ok(!bad.stderr.includes(GOOD_KEY));
});
