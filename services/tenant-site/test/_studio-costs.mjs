import { prepareCostSnapshots } from '../../../libs/usage/src/cost-read.js';

export function exampleCosts(date = '2026-01-02') {
  const sample = { date, kind: 'expense', sourceType: 'invoice', discountMinor: 0 };
  const ledger = {
    currency: 'USD', asOf: date, charges: [
      { ...sample, project: 'greenput', category: 'twilio', id: 'withheld-source', coverageId: 'a',
        quantity: 42, unit: 'messages', included: 250, grossMinor: 472, discountMinor: 100, netMinor: 372 },
      { ...sample, project: 'greenput', category: 'stripe', id: 'fee', coverageId: 'b', kind: 'pass_through',
        grossMinor: 83, netMinor: 83 },
      { ...sample, project: 't4bs', category: 'storage', id: 't', coverageId: 'c', grossMinor: 8733, netMinor: 8733 },
      { ...sample, category: 'hosting', id: 'shared', coverageId: 'd', grossMinor: 1200, netMinor: 1200,
        allocations: [{ project: 'greenput', basis: 'usage', grossMinor: 315, discountMinor: 0, netMinor: 315 }] },
      { ...sample, category: 'github', id: 'measured', coverageId: 'e', sourceType: 'meter', billed: true,
        unit: 'minutes', quantity: 721, included: 1500, grossMinor: 301, discountMinor: 301, netMinor: 0 },
    ], plans: [
      { date, category: 'domains', kind: 'estimate', amountMinor: 1899, cadence: 'annual' },
      { date, project: 'greenput', category: 'email', kind: 'plan', amountMinor: 690, cadence: 'monthly' },
    ],
  };
  const records = prepareCostSnapshots(ledger, { capturedAt: date + 'T18:00:00Z' });
  const reads = [];
  return { records, ledger, reads, source: { getWithMetadata(key) { reads.push(key); return records.get(key); } } };
}
