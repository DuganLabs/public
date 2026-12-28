import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareCostSnapshots, readPortfolioCosts, readProjectCosts, readSiteCosts } from '../src/cost-read.js';

const capturedAt = '2025-01-20T12:34:56Z';
const line = { date: '2025-01-19', kind: 'expense', sourceType: 'meter', billed: true, category: 'cloudflare',
  grossMinor: 3200, discountMinor: 200, netMinor: 3000, id: 'private-id', coverageId: 'private-coverage',
  unit: 'requests', quantity: 87650, included: 300000, memo: 'private-note' };
const ledger = { currency: 'USD', asOf: '2025-01-20', charges: [{ ...line,
  allocations: [
    { project: 'greenput', basis: 'usage', grossMinor: 330, discountMinor: 15, netMinor: 315 },
    { project: 't4bs', basis: 'fixed', grossMinor: 200, discountMinor: 0, netMinor: 200 },
  ] }], plans: [{ project: 't4bs', date: '2025-01-19', kind: 'plan', category: 'aws', amountMinor: 9999 }] };
const source = entries => ({ getWithMetadata(key, format) { assert.equal(format, 'text'); return entries.get(key); } });

test('portfolio and separate merchant snapshots never share a lookup even for equal identifiers', async () => {
  const entries = prepareCostSnapshots(ledger, { capturedAt });
  assert.equal(entries.size, 12);
  const s = source(entries);
  const total = await readPortfolioCosts(s);
  assert.equal(total.totals.netMinor, 3000);
  assert.equal(total.unattributed.netMinor, 2485);
  assert.equal((await readSiteCosts(s, 'greenput')).netMinor, 315);
  assert.equal(await readProjectCosts(s, 'greenput'), null);
  assert.doesNotMatch(JSON.stringify([...entries.values()]), /private-/);
  const merchant = prepareCostSnapshots(ledger, { capturedAt, workspaces: ['greenput', 't4bs', 'W_99'] });
  assert.equal(merchant.size, 3);
  const one = merchant.get('cost-centers/v1/workspace/greenput');
  assert.doesNotMatch(one.value, /private-|87650|300000|t4bs|9999|3200|3000/);
  const value = await readProjectCosts(source(merchant), 'greenput');
  assert.equal(value.allocatedMinor, 315);
  assert.equal(value.usage[0].basis, 'usage');
  assert.equal((await readProjectCosts(source(merchant), 'W_99')).netMinor, null);
  assert.equal(await readPortfolioCosts(source(merchant)), null);
  assert.equal(await readSiteCosts(source(merchant), 't4bs'), null);
});

test('fail closed on invalid, future, mismatched, pooled or oversize snapshots', async () => {
  const records = prepareCostSnapshots(ledger, { capturedAt });
  const key = 'cost-centers/v1/project/greenput';
  const original = records.get(key);
  const data = JSON.parse(original.value);
  const bad = fields => ({ ...original, value: JSON.stringify({ ...data, ...fields }) });
  for (const record of [null, { ...original, value: '{' }, { ...original, value: ' '.repeat(140000) + original.value },
    { ...original, metadata: { capturedAt: '2999-01-20T12:34:56Z' } }, bad({ project: 't4bs' }),
    bad({ charges: ledger.charges }), bad({ plans: ledger.plans }), bad({ schema: 'future' }),
    bad({ currency: 'CAD' }), bad({ asOf: '2025-01-21' }), bad({ charges: [{ ...line, project: 'greenput', billed: false }] })]) {
    records.set(key, record);
    assert.equal(await readSiteCosts(source(records), 'greenput'), null);
  }
  let reads = 0;
  assert.equal(await readProjectCosts({ getWithMetadata() { reads++; } }, '../portfolio'), null);
  assert.equal(reads, 0);
});
