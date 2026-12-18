// T29 (F27): model-usage ledger records model and usage per run, PII/secret-free, fail closed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MODEL, DEFAULT_LEDGER_PATH, UsageLedgerError, isDefaultModel, normalizeUsageEntry,
  recordUsage, readUsageLedger, summarizeUsageLedger,
} from './usage-ledger.mjs';

const tmp = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'usage-ledger-')), 'ledger.jsonl');
const base = { epic: 'E13', card: 'T29', agent: 'sem', runId: 'run-1', inputTokens: 120, outputTokens: 30 };
const rejects = (entry, code) => assert.throws(() => normalizeUsageEntry(entry), (e) => e instanceof UsageLedgerError && (!code || e.code === code), JSON.stringify(Object.keys(entry)));

test('records an entry with every required field and appends JSONL', () => {
  const file = tmp();
  const a = recordUsage({ ...base }, { file });
  const b = recordUsage({ ...base, runId: 'run-2', ts: '2026-12-18T20:00:00Z', costUsd: 0 }, { file });
  for (const k of ['ts', 'epic', 'card', 'agent', 'model', 'inputTokens', 'outputTokens', 'costUsd', 'runId']) assert.ok(k in a, k);
  assert.ok(!Number.isNaN(Date.parse(a.ts)));
  assert.equal(a.costUsd, 0);
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  assert.equal(lines.length, 2, 'append-only: second record adds a line');
  assert.deepEqual(JSON.parse(lines[1]).ts, '2026-12-18T20:00:00.000Z');
  assert.deepEqual(readUsageLedger(file), [a, b], 'JSONL round-trip');
  assert.equal(b.runId, 'run-2');
});

test('model defaults to gemma4 when omitted; a non-gemma4 model needs a justification', () => {
  assert.equal(DEFAULT_MODEL, 'gemma4');
  assert.equal(normalizeUsageEntry({ ...base }).model, 'gemma4');
  assert.equal(normalizeUsageEntry({ ...base, model: '' }).model, 'gemma4');
  assert.ok(isDefaultModel('gemma4:12b'));
  assert.ok(!isDefaultModel('deepseek/deepseek-v4.1-flash'));
  rejects({ ...base, model: 'deepseek/deepseek-v4.1-flash' }, 'non-default-model-needs-reason');
  const e = normalizeUsageEntry({ ...base, model: 'deepseek/deepseek-v4.1-flash', nonDefaultReason: 'gemma4 failed verification twice' });
  assert.equal(e.nonDefaultReason, 'gemma4 failed verification twice');
});

test('rejects raw email addresses, phone numbers and credentials in any field (fail closed)', () => {
  rejects({ ...base, agent: 'warren@example.com' }, 'email-not-allowed');
  rejects({ ...base, runId: 'call-+12025550143' }, 'phone-not-allowed');
  rejects({ ...base, model: 'other', nonDefaultReason: 'asked by 202-555-0143' }, 'phone-not-allowed');
  for (const s of ['sk-abcdef123456', 'gh' + 'p_abcdefghijklmnop', 'xoxb-123-abc', 'AK' + 'IAABCDEFGHIJKLMNOP', 'Bearer abc.def', 'dp.st.prd.abcdef']) {
    rejects({ ...base, agent: s }, 'secret-not-allowed');
  }
});

test('rejects free-text and contact fields and any field outside the allow-list', () => {
  for (const f of ['prompt', 'response', 'body', 'email', 'phone', 'name', 'secret', 'token', 'password']) rejects({ ...base, [f]: 'x' }, 'forbidden-field');
  rejects({ ...base, notes: 'hello' }, 'unexpected-field');
  rejects({ ...base, card: { prompt: 'x' } }, 'forbidden-field');
});

test('rejects invalid types and missing required fields; a rejected record writes nothing', () => {
  rejects({ ...base, inputTokens: -1 }, 'invalid-inputTokens');
  rejects({ ...base, outputTokens: 1.5 }, 'invalid-outputTokens');
  rejects({ ...base, costUsd: 'free' }, 'invalid-costUsd');
  rejects({ ...base, ts: 'yesterday' }, 'invalid-ts');
  rejects({ epic: 'E13' }, 'invalid-card');
  const file = tmp();
  assert.throws(() => recordUsage({ ...base, email: 'a@b.co' }, { file }));
  assert.equal(existsSync(file), false);
});

test('summarizeUsageLedger reports runs, gemma4 share, tokens and cost per epic and model', () => {
  const file = tmp();
  recordUsage({ ...base, runId: 'r1', inputTokens: 100, outputTokens: 10 }, { file });
  recordUsage({ ...base, runId: 'r2', model: 'gemma4:12b', inputTokens: 50, outputTokens: 5 }, { file });
  recordUsage({ ...base, runId: 'r3', model: 'deepseek/deepseek-v4.1-flash', nonDefaultReason: 'escalation', inputTokens: 200, outputTokens: 20, costUsd: 0.02 }, { file });
  recordUsage({ ...base, epic: 'E9', runId: 'r4' }, { file });
  const s = summarizeUsageLedger(readUsageLedger(file));
  assert.equal(s.runs, 4);
  assert.equal(s.gemma4Runs, 3);
  assert.equal(s.gemma4Share, 0.75);
  assert.equal(s.byEpic.E13.runs, 3);
  assert.equal(s.byEpic.E13.gemma4Share, 0.6667);
  assert.equal(s.byEpic.E13.inputTokens, 350);
  assert.equal(s.byEpic.E13.costUsd, 0.02);
  assert.equal(s.byModel['deepseek/deepseek-v4.1-flash'].runs, 1);
  assert.equal(s.byEpicModel.E13['gemma4'].outputTokens, 10);
  assert.equal(s.byEpic.E9.gemma4Share, 1);
  assert.equal(summarizeUsageLedger([]).runs, 0);
});

test('a malformed ledger line fails closed on read', () => {
  const file = tmp();
  writeFileSync(file, JSON.stringify(normalizeUsageEntry(base)) + '\nnot json\n');
  assert.throws(() => readUsageLedger(file), /malformed-line/);
});

test('default ledger path is a gitignored local file; the CLI records and summarizes', () => {
  assert.ok(DEFAULT_LEDGER_PATH.endsWith('.local'));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  assert.match(readFileSync(path.join(root, '.gitignore'), 'utf8'), /^\*\.local$/m);
  const cli = path.join(root, 'tools/pm/usage-ledger.mjs');
  const file = tmp();
  let p = spawnSync(process.execPath, [cli, 'record', '--epic', 'E13', '--card', 'T29', '--agent', 'sem', '--run-id', 'cli-1', '--input-tokens', '10', '--file', file], { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  p = spawnSync(process.execPath, [cli, 'record', '--epic', 'E13', '--card', 'T29', '--agent', 'me@example.com', '--run-id', 'cli-2', '--file', file], { encoding: 'utf8' });
  assert.equal(p.status, 1);
  assert.match(p.stderr, /email-not-allowed/);
  assert.doesNotMatch(p.stderr, /me@example\.com/, 'error never echoes the value');
  p = spawnSync(process.execPath, [cli, 'record', '--epic', 'E13', '--card', 'T29', '--agent', 'sem', '--run-id', 'cli-3', '--prompt', 'hi', '--file', file], { encoding: 'utf8' });
  assert.equal(p.status, 1);
  p = spawnSync(process.execPath, [cli, 'summary', '--json', '--file', file], { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  const s = JSON.parse(p.stdout);
  assert.equal(s.runs, 1);
  assert.equal(s.gemma4Share, 1);
});
