// T29 (F27): gemma4 is the default model for agent work unless a brief justifies a higher tier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MODEL, isDefaultModel, normalizeUsageEntry, recordUsage, readUsageLedger, summarizeUsageLedger } from './usage-ledger.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const agents = readFileSync(path.join(root, 'AGENTS.md'), 'utf8');

test('AGENTS.md declares gemma4 as the default model', () => {
  assert.match(agents, /Default to `gemma4/);
  assert.doesNotMatch(agents, /Antigravity|OpenRouter Tier|gemma4:12b/i);
  assert.equal(DEFAULT_MODEL, 'gemma4');
});

test('the usage ledger applies the gemma4 default and tracks justified exceptions', () => {
  assert.ok(isDefaultModel(DEFAULT_MODEL));
  assert.ok(isDefaultModel('gemma4:12b'));
  assert.ok(!isDefaultModel('deepseek/deepseek-v4.1-flash'));
  assert.equal(normalizeUsageEntry({ epic: 'E13', card: 'T29', agent: 'sem', runId: 'x' }).model, 'gemma4');
  assert.throws(() => normalizeUsageEntry({ epic: 'E13', card: 'T29', agent: 'sem', runId: 'x', model: 'deepseek/deepseek-v4.1-flash' }), /non-default-model-needs-reason/);
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'gemma4-')), 'l.jsonl');
  recordUsage({ epic: 'E13', card: 'T29', agent: 'sem', runId: 'a' }, { file });
  recordUsage({ epic: 'E13', card: 'T29', agent: 'sem', runId: 'b', model: 'deepseek/deepseek-v4.1-flash', nonDefaultReason: 'brief F99 justifies tier 2' }, { file });
  const rows = readUsageLedger(file);
  assert.equal(rows[0].model, 'gemma4');
  assert.equal(rows[1].nonDefaultReason, 'brief F99 justifies tier 2');
  assert.equal(summarizeUsageLedger(rows).gemma4Share, 0.5);
});
