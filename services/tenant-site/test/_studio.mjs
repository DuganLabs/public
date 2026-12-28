// Synthetic projections of the existing report, ledger and CI marker formats.
// No files, provider reads, environment credentials or live ledger entries.
import { buildReport, METERS } from '../../../libs/usage/src/collect.js';
import { summarizeUsageLedger } from '../../../tools/pm/usage-ledger.mjs';
import { cacheKey } from '../../../tools/deploy/plan.mjs';

export function studioSource(capturedAt = '2024-03-15T12:30:00.000Z') {
  const report = buildReport(METERS.map((m, i) => ({
    ...m, status: 'measured', value: i + 1, byAgent: [],
    capturedAt: m.unit === 'usd' ? null : capturedAt,
    metrics: m.unit === 'usd' ? { usageUsd: 5, usageMonthlyUsd: 1.25 } : {},
  })), new Date(capturedAt));
  const summary = summarizeUsageLedger([
    { ts: capturedAt, epic: 'E1', card: 'T1', runId: 'a', agent: 'sem', inputTokens: 84, outputTokens: 35 },
    { ts: capturedAt, epic: 'E1', card: 'T2', runId: 'b', agent: 'tpm', model: 'withheld',
      nonDefaultReason: 'Synthetic example', costUsd: 0.0042 },
  ]);
  const { runs, gemma4Runs, inputTokens, outputTokens, costUsd } = summary;
  const ledger = { runs, gemma4Runs, inputTokens, outputTokens, costUsd };
  const markers = { actions_caches: [
    { key: cacheKey('production', 'tenant-site-worker', 'a'.repeat(64), '123-1'),
      ref: 'refs/heads/main', created_at: '2024-03-14T01:22:00Z' },
    { key: cacheKey('staging', 'leads', 'b'.repeat(64), '456-2'),
      ref: 'refs/heads/main', created_at: '2024-03-14T03:44:00Z' },
  ] };
  const reads = [];
  const snapshots = new Map([['deployment-markers/v1', markers], ['pm-usage/v1', ledger]]);
  const source = {
    get(key, type) {
      reads.push([key, type]);
      return key === 'usage-report/v1' ? report : null;
    },
    getWithMetadata(key, type) {
      reads.push([key, type]);
      return { value: JSON.stringify(snapshots.get(key)), metadata: { capturedAt } };
    },
  };
  return { source, report, ledger, markers, reads };
}
