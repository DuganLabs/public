#!/usr/bin/env node
// PM: verify greenput T29 (brief F27): protected paths, gemma4 default, usage ledger, dedup and spam flags. Fail closed.
import { createReport, pass, fail, skip, read, exists, runTests } from './verify-lib.mjs';
import { readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rep = createReport('T29 (F27)');
console.log('T29 Verification: guards\n');

await rep.check('AC1 protected-paths gate in CI fails unapproved protected-path PRs; list lives in the repo', async () => {
  if (!exists('tools/ci/protected-paths.mjs')) return fail('tools/ci/protected-paths.mjs missing');
  const wf = exists('.github/workflows/protected-paths.yml') ? read('.github/workflows/protected-paths.yml') : '';
  if (!wf.includes('tools/ci/protected-paths.mjs')) return fail('CI workflow does not run protected-paths.mjs');
  if (!/services\/leads/.test(read('tools/ci/protected-paths.mjs'))) return fail('protected path list not found in the repo');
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

await rep.check('AC3 a usage ledger records model and usage per run for this epic', async () => {
  const candidates = ['tools/usage-ledger', 'docs/org/usage-ledger.md', 'tools/pm/usage-ledger.mjs'];
  const found = candidates.find((c) => exists(c));
  return found ? pass(found) : fail('no model-usage ledger in the repo (services/leads usage_ledger is the billing fee ledger, not model usage)');
});

await rep.check('AC4a duplicate leads are flagged and not routed twice', async () => {
  const src = read('services/leads/src/routing.js');
  if (!/duplicate_of/.test(src) || !/findDuplicate/.test(src)) return fail('dedup not found in routing.js');
  if (!/dedup: same phone/.test(read('services/leads/test/booking.test.mjs'))) return fail('no dedup test');
  return pass('duplicate_of set, no booking or fee for duplicates');
});

await rep.check('AC4b spam (failed Turnstile or other spam signals) is flagged and never routed or billed', async () => {
  const idx = read('services/leads/src/index.js');
  const flagged = /spam/i.test(idx.replace(/^\s*\/\/.*$/gm, ''));
  const bk = read('services/leads/src/booking.js');
  if (!flagged) return fail('a failed Turnstile is rejected but not flagged as spam; spam is only an operator link action' + (/status = 'spam'/.test(bk) ? ' (booking.js)' : ''));
  return pass('spam flagged at intake');
});

await rep.check('AC5 tests cover each guard', async () => {
  const r = runTests(['tools/ci/protected-paths.test.mjs', 'services/leads/test/booking.test.mjs'], { skipPattern: 'invoice preview' });
  if (r.status !== 'PASS') return r;
  return fail(r.detail + ', but no tests exist for the model-usage ledger or the gemma4 default');
});

process.exit(rep.finish());
