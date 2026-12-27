#!/usr/bin/env node
// PM: verify greenput T29 (brief F27): protected paths, gemma4 default, usage ledger, dedup and spam flags. Fail closed.
import { createReport, pass, fail, read, exists, runTests, ROOT } from './verify-lib.mjs';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const rep = createReport('T29 (F27)');
console.log('T29 Verification: guards\n');

await rep.check('AC1 protected-paths requires current owner review for other contributors; list lives in the repo', async () => {
  if (!exists('tools/ci/protected-paths.mjs')) return fail('tools/ci/protected-paths.mjs missing');
  const wf = exists('.github/workflows/protected-paths.yml') ? read('.github/workflows/protected-paths.yml') : '';
  if (!wf.includes('tools/ci/protected-paths.mjs')) return fail('CI workflow does not run protected-paths.mjs');
  const { isProtected } = await import('../ci/protected-paths.mjs');
  if (!isProtected('services/leads/src/index.js')) return fail('lead service missing from protected paths');
  return runTests(['tools/ci/protected-paths.test.mjs']);
});

await rep.check('AC2 gemma4 is the default model for agent work (AGENTS.md)', async () => {
  const a = read('AGENTS.md');
  return /Default to `gemma4/.test(a) ? pass('AGENTS.md sets gemma4 as the default') : fail('AGENTS.md does not set gemma4 as the default');
});

await rep.check('AC2b machine-local Hermes default model (when present)', async () => {
  const p = path.join(os.homedir(), 'chief', 'hermes', 'config.yaml');
  if (!existsSync(p)) return pass('no machine-local Hermes config here; AGENTS.md is the repo source');
  return /default:\s*gemma4/.test(readFileSync(p, 'utf8')) ? pass('Hermes default is gemma4') : fail('Hermes default is not gemma4');
});

await rep.check('AC3 a usage ledger records model and usage per run for this epic, with no secrets or PII', async () => {
  if (!exists('tools/pm/usage-ledger.mjs')) return fail('tools/pm/usage-ledger.mjs missing');
  const led = await import(pathToFileURL(path.join(ROOT, 'tools/pm/usage-ledger.mjs')).href);
  if (typeof led.recordUsage !== 'function' || typeof led.summarizeUsageLedger !== 'function') return fail('usage ledger does not export recordUsage/summarizeUsageLedger');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'verify-t29-'));
  const file = path.join(dir, 'ledger.jsonl');
  try {
    const rec = led.recordUsage({ epic: 'E13', card: 'T29', agent: 'sem', runId: 'verify-1', inputTokens: 1, outputTokens: 1 }, { file });
    if (rec.model !== 'gemma4') return fail('ledger does not default the model to gemma4');
    for (const bad of [{ email: 'a@example.com' }, { agent: 'a@example.com' }, { runId: '+12025550143' }, { agent: 'gh' + 'p_abcdefghijklmnop' }, { prompt: 'x' }]) {
      let threw = false;
      try { led.recordUsage({ epic: 'E13', card: 'T29', agent: 'sem', runId: 'verify-bad', ...bad }, { file }); } catch { threw = true; }
      if (!threw) return fail('ledger accepted a PII/secret/free-text entry: ' + Object.keys(bad).join(','));
    }
    const rows = led.readUsageLedger(file);
    if (rows.length !== 1) return fail('ledger wrote ' + rows.length + ' rows, expected 1 (rejected entries must write nothing)');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  if (!exists('tools/pm/usage-ledger.test.mjs')) return fail('tools/pm/usage-ledger.test.mjs missing');
  const t = runTests(['tools/pm/usage-ledger.test.mjs']);
  return t.status === 'PASS' ? pass('tools/pm/usage-ledger.mjs records PII/secret-free entries, gemma4 default; ' + t.detail) : t;
});

await rep.check('AC4a duplicate leads are flagged and not routed twice', async () => {
  const src = read('services/leads/src/routing.js');
  if (!/duplicate_of/.test(src) || !/findDuplicate/.test(src)) return fail('dedup not found in routing.js');
  if (!/dedup: same phone/.test(read('services/leads/test/booking.test.mjs'))) return fail('no dedup test');
  return pass('duplicate_of set, no booking or fee for duplicates');
});

await rep.check('AC4b spam (failed Turnstile or other spam signals) is flagged and never routed or billed', async () => {
  if (!exists('services/leads/src/spam.js')) return fail('services/leads/src/spam.js missing');
  const idx = read('services/leads/src/index.js');
  if (!/detectSpamSignals/.test(idx) || !/flagSpamLead/.test(idx)) return fail('intake does not run automated spam detection/flagging');
  if (!/status = 'spam'|status, |'spam'/.test(read('services/leads/src/spam.js'))) return fail('spam flag not persisted');
  if (!/reason: 'spam'/.test(read('services/leads/src/routing.js'))) return fail('routeLead does not refuse spam-flagged leads');
  if (!exists('services/leads/test/spam-dedup-t29.test.mjs')) return fail('services/leads/test/spam-dedup-t29.test.mjs missing');
  const t = runTests(['services/leads/test/spam-dedup-t29.test.mjs']);
  return t.status === 'PASS' ? pass('failed Turnstile and spam signals flagged spam, never routed or billed; ' + t.detail) : t;
});

const GUARD_SUITES = [
  'tools/ci/protected-paths.test.mjs',
  'tools/pm/usage-ledger.test.mjs',
  'tools/pm/gemma4-default.test.mjs',
  'services/leads/test/booking.test.mjs',
  'services/leads/test/spam-dedup-t29.test.mjs',
];

await rep.check('AC5 tests cover each guard', async () => {
  const missing = GUARD_SUITES.filter((f) => !exists(f));
  if (missing.length) return fail('missing guard test suite: ' + missing.join(', '));
  const parts = [];
  for (const f of GUARD_SUITES) {
    const r = runTests([f]); // no skip pattern: every test in every guard suite must run and pass
    if (r.status !== 'PASS') return fail(f + ': ' + r.detail);
    parts.push(f + ' ' + r.detail.replace(' tests passed', ''));
  }
  return pass(GUARD_SUITES.length + ' guard suites passed: ' + parts.join('; '));
});

process.exit(rep.finish());
