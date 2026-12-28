import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCostReport, COST_PROJECTS } from '../src/cost-centers.js';

// Synthetic accounting fixtures only. No provider, customer or credential reads.
const day = '2024-02-29';
const portfolio = { portfolio: true };
const scope = { project: 'greenput' };
const ledger = (charges = [], plans = []) => ({ asOf: day, currency: 'USD', charges, plans });
const amount = (grossMinor, discountMinor = 0) => ({ grossMinor, discountMinor, netMinor: grossMinor - discountMinor });
const charge = (extra = {}) => ({
  id: 'private-line', coverageId: 'private-slice', project: 'greenput', date: day, category: 'github',
  sourceType: 'invoice', kind: 'expense', ...amount(500, 150), ...extra,
});
const pool = () => charge({
  id: 'private-bill', coverageId: 'private-pool', project: null, category: 'cloudflare',
  ...amount(1700, 200), unit: 'requests', quantity: 95200, included: 40000,
  allocations: [
    { project: 'greenput', basis: 'usage', ...amount(300, 10) },
    { project: 't4bs', basis: 'fixed', ...amount(1050, 90) },
  ],
});
const plan = { date: '2024-03-01', category: 'domains', kind: 'plan', amountMinor: 200 };
const rejected = (feed, access = portfolio) =>
  assert.throws(() => buildCostReport(feed, access), { message: 'Invalid cost ledger or scope' });

test('all eleven sites are listed even without charges, with no invented zeros', () => {
  const r = buildCostReport(ledger(), portfolio);
  assert.deepEqual(r.projects.map(p => p.project), COST_PROJECTS);
  assert.equal(r.projects.length, 11);
  assert.ok(COST_PROJECTS.includes('theduganhouse') && COST_PROJECTS.includes('visitnorthwood'));
  for (const p of [...r.projects, r.totals, r.unattributed]) {
    assert.equal(p.status, 'unknown');
    assert.equal(p.netMinor, null);
    assert.equal(p.passThroughMinor, null);
    assert.deepEqual(p.usage, []);
  }
});

test('actual free and fully discounted entries have distinct evidence, both measured', () => {
  const waived = charge({ ...amount(680, 680), unit: 'minutes', quantity: 31.5, included: 40 });
  const free = charge({ id: 'b', coverageId: 'y', project: 't4bs', ...amount(0) });
  const r = buildCostReport(ledger([waived, free]), portfolio);
  const project = id => r.projects.find(p => p.project === id);
  assert.equal(project('t4bs').grossMinor, 0);
  assert.equal(project('t4bs').status, 'measured');
  assert.equal(project('greenput').status, 'measured');
  assert.equal(project('greenput').netMinor, 0);
  assert.deepEqual(project('greenput').usage, [{
    date: day, category: 'github', sourceType: 'invoice', kind: 'direct', basis: null,
    ...amount(680, 680), unit: 'minutes', quantity: 31.5, included: 40,
  }]);
  assert.equal(r.totals.netMinor, 0);
  assert.equal(project('warrenmd').netMinor, null);
});

test('direct, allocated and unattributed expense reconcile, pooled quantities stay central', () => {
  const r = buildCostReport(ledger([charge(), pool()]), portfolio);
  const gp = r.projects.find(p => p.project === 'greenput');
  assert.deepEqual([gp.directMinor, gp.allocatedMinor, gp.netMinor], [350, 290, 640]);
  assert.deepEqual([r.totals.directMinor, r.totals.allocatedMinor, r.totals.netMinor], [350, 1250, 1850]);
  assert.deepEqual([r.unattributed.grossMinor, r.unattributed.discountMinor, r.unattributed.netMinor], [350, 100, 250]);
  for (const key of ['grossMinor', 'discountMinor', 'netMinor']) {
    assert.equal(r.projects.reduce((n, p) => n + (p[key] ?? 0), r.unattributed[key]), r.totals[key]);
  }
  assert.equal(r.totals.usage[1].quantity, 95200);
  assert.equal(r.unattributed.usage[0].quantity, null);
  assert.equal(gp.usage[1].basis, 'usage');
  assert.equal(gp.usage[1].included, null);
});

test('a scoped projection is invariant to other projects, shared totals, usage and private fields', () => {
  const own = charge({ providerId: 'private-provider', memo: 'private-free-text' });
  const ownPlan = { ...plan, project: 'greenput', description: 'private-plan' };
  const original = buildCostReport(ledger([own, pool()], [ownPlan]), scope);
  const shared = pool();
  Object.assign(shared, amount(7200, 400), { quantity: 123, included: 77 });
  shared.allocations.pop();
  const other = charge({ id: 'another', coverageId: 'separate', project: 't4bs', ...amount(98765) });
  const feed = ledger([other, own, shared], [plan, { ...plan, project: 't4bs' }, ownPlan]);
  const r = buildCostReport(feed, scope);
  assert.deepEqual(r, original);
  assert.deepEqual(Object.keys(r).sort(), ['asOf', 'currency', 'projects', 'schema']);
  assert.equal(r.projects.length, 1);
  assert.equal(r.projects[0].plans.length, 1);
  assert.doesNotMatch(JSON.stringify(r), /t4bs|private|95200|40000|1700|1500|98765/);
  assert.doesNotMatch(JSON.stringify(buildCostReport(feed, portfolio)), /private/);
});

test('only explicit pass-through expenses are shown separately, forecasts never enter actual totals', () => {
  const paid = charge({ kind: 'pass_through', category: 'twilio' });
  const estimate = { ...plan, project: 'greenput', kind: 'estimate', cadence: 'annual' };
  const r = buildCostReport(ledger([paid], [plan, estimate]), portfolio);
  const gp = r.projects.find(p => p.project === 'greenput');
  assert.deepEqual(r.plans, [{ ...plan, cadence: null }]);
  assert.equal(gp.plans[0].kind, 'estimate');
  assert.equal(gp.plans[0].cadence, 'annual');
  for (const row of [gp, r.totals]) {
    assert.equal(row.passThroughMinor, 350);
    assert.equal(row.netMinor, null);
    assert.equal(row.status, 'unknown');
  }
  for (const kind of ['customer_funds', 'revenue', 'estimate', 'plan']) rejected(ledger([charge({ kind })]));
  rejected(ledger([], [{ ...plan, kind: 'expense' }]));
  rejected(ledger([], [{ ...plan, cadence: 'private-note' }]));
});

test('replays and overlapping evidence count once, conflicts are rejected independent of input order', () => {
  const bill = pool();
  const meter = { ...bill, id: 'other-source', sourceType: 'meter', billed: true, allocations: [...bill.allocations].reverse() };
  rejected(ledger([{ ...meter, billed: undefined }]));
  rejected(ledger([{ ...meter, billed: false }]));
  const expected = buildCostReport(ledger([bill]), portfolio);
  for (const rows of [[bill, bill, meter], [meter, bill, meter]]) {
    assert.deepEqual(buildCostReport(ledger(rows), portfolio), expected);
  }
  rejected(ledger([bill, { ...bill, coverageId: 'different' }]));
  rejected(ledger([bill, { ...meter, ...amount(1900, 200) }]));
  rejected(ledger([meter, { ...bill, quantity: 11 }]));
  rejected(ledger([bill, { ...meter, allocations: [] }]));
  rejected(ledger([charge(), charge({ project: 't4bs' })]));
});

test('a project requires server-approved scope, including dynamic workspaces', () => {
  const project = '00000000-0000-4000-8000-000000000001';
  const projects = [project, 'GP_Workspace-2'];
  const data = ledger([charge({ project })]);
  assert.throws(() => buildCostReport(data));
  for (const option of [{}, { project }, { projects, project, portfolio: true }, { projects: [], portfolio: true },
    { projects: [project, project], project }, { projects: ['invalid!'], project: 'invalid!' }]) rejected(data, option);
  assert.equal(buildCostReport(data, { projects, project }).projects[0].netMinor, 350);
  assert.equal(buildCostReport(data, { projects, portfolio: true }).projects[1].status, 'unknown');
  assert.equal(buildCostReport(data, { projects, project: 'GP_Workspace-2' }).projects[0].project, 'GP_Workspace-2');
  rejected(data, { projects, project: 'gp_workspace-2' });
  rejected(data, { projects: ['private/path'], project: 'private/path' });
  rejected(data, scope);
});

test('unallocated sources are never spread implicitly, and a split cannot overdraw any money column', () => {
  const source = pool();
  const r = buildCostReport(ledger([{ ...source, allocations: [] }]), portfolio);
  assert.equal(r.unattributed.netMinor, 1500);
  assert.ok(r.projects.every(p => p.netMinor === null));
  const a = source.allocations[0];
  for (const allocations of [[a, a], [{ ...a, ...amount(1600) }], [{ ...a, ...amount(300, 220) }],
    [{ ...a, basis: 'private-note' }], [{ ...a, project: 'outside' }], [{ ...a, netMinor: 50 }]]) {
    rejected(ledger([{ ...source, allocations }]));
  }
  rejected(ledger([{ ...source, project: 't4bs' }]));
});

test('invalid dates, provenance, currency, precision, and additive overflow fail closed', () => {
  for (const extra of [{ date: '2024-02-30' }, { date: '2024-03-01' }, { id: '' }, { coverageId: null },
    { category: 'private-note' }, { sourceType: 'private-note' }, { unit: 'minutes', quantity: -5 },
    { currency: 'EUR' }, { grossMinor: 900 }, amount(1.1), amount(-1), amount(1, 2),
    amount(Number.MAX_SAFE_INTEGER + 1)]) rejected(ledger([charge(extra)]));
  rejected({ ...ledger(), currency: 'EUR' });
  rejected({ ...ledger(), asOf: 'not a day' });
  rejected(ledger([charge(), charge({ id: 'b', coverageId: 'y', ...amount(Number.MAX_SAFE_INTEGER) })]));
});
