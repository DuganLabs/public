// Pure, read-only projections for authenticated callers. Separate namespaces
// prevent a merchant ID matching a first-party slug from selecting its data.
import { buildCostReport, COST_PROJECTS } from './cost-centers.js';

const schema = 'duganlabs.cost-snapshot/v1';
const siteKey = 'cost-centers/v1/project/';
const merchantKey = 'cost-centers/v1/workspace/';
const portfolioKey = 'cost-centers/v1/portfolio';
const maxLength = 128 * 1024;

function validTime(capturedAt, day) {
  return typeof capturedAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(capturedAt)
    && Date.parse(capturedAt) <= Date.now()
    && new Date(capturedAt).toISOString().slice(0, 19) === capturedAt.slice(0, 19)
    && typeof day === 'string' && day <= capturedAt.slice(0, 10);
}

async function read(source, key, project) {
  try {
    const record = await source?.getWithMetadata?.(key, 'text');
    if (typeof record?.value !== 'string' || record.value.length > maxLength) return null;
    const data = JSON.parse(record.value);
    if (data?.schema !== schema || data.project !== project || !Array.isArray(data.charges)
        || !Array.isArray(data.plans) || !validTime(record.metadata?.capturedAt, data.asOf)) return null;
    // Measure the existing 35-day window from the coverage date at midnight
    // UTC. Re-importing old charges must not reset their age. Use the server
    // clock for both the first-party pages and the merchant billing response.
    const stale = Date.now() - Date.parse(data.asOf) > 35 * 86400000;
    if (project === null) return { ...buildCostReport(data, { portfolio: true }), stale };
    // Accept only materialized project rows. A global pool or another
    // project's plan cannot be accidentally stored as a private allocation.
    if (data.plans.some(p => p.project !== project) || data.charges.some(c => c.project !== project &&
        !(c.project == null && c.allocations?.length === 1 && c.allocations[0].project === project &&
          ['grossMinor', 'discountMinor', 'netMinor'].every(k => c[k] === c.allocations[0][k]) &&
          c.quantity == null && c.included == null))) return null;
    const report = buildCostReport(data, { projects: [project], project });
    return { asOf: report.asOf, currency: report.currency, stale, ...report.projects[0] };
  } catch {
    return null;
  }
}

export function readPortfolioCosts(source) {
  return read(source, portfolioKey, null);
}

export async function readSiteCosts(source, site) {
  return COST_PROJECTS.includes(site) ? read(source, siteKey + site, site) : null;
}

export async function readProjectCosts(source, project) {
  if (typeof project !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(project)) return null;
  return read(source, merchantKey + project, project);
}

// Owner-side preparation only. Return records for review, never write to a
// store. Reduce each allocation to its own cents before crossing a boundary.
export function prepareCostSnapshots(ledger, { capturedAt, workspaces } = {}) {
  const merchant = workspaces !== undefined;
  if (!validTime(capturedAt, ledger.asOf)) throw new TypeError('Invalid cost snapshot date');
  const report = buildCostReport(ledger, { portfolio: true, projects: merchant ? workspaces : COST_PROJECTS });
  const records = new Map();
  function put(key, project, charges, plans) {
    const value = JSON.stringify({ schema, project, asOf: report.asOf, currency: report.currency, charges, plans });
    if (value.length > maxLength) throw new RangeError('Cost snapshot is too large');
    records.set(key, { value, metadata: { capturedAt } });
  }
  const raw = (line, i, project) => {
    const { date, category, sourceType, grossMinor, discountMinor, netMinor, unit, quantity, included } = line;
    const money = { grossMinor, discountMinor, netMinor };
    const row = { id: String(i), coverageId: String(i), date, category, sourceType, ...money, billed: sourceType === 'meter' ? true : undefined,
      kind: line.kind === 'pass_through' ? 'pass_through' : 'expense' };
    return line.kind === 'allocated' ? { ...row, allocations: [{ project, basis: line.basis, ...money }] }
      : { ...row, project, unit, quantity, included };
  };
  for (const { project, usage, plans } of report.projects) {
    put((merchant ? merchantKey : siteKey) + project, project, usage.map((row, i) => raw(row, i, project)),
      plans.map(p => ({ ...p, project })));
  }
  if (!merchant) {
    // Keep first-party source lines intact for reconciliation, but never copy
    // provider IDs, notes, labels or invoice payloads into the runtime store.
    const charges = (ledger.charges ?? []).map(row => {
      const { id, coverageId, date, category, sourceType, project, kind, grossMinor, discountMinor, netMinor,
        unit, quantity, included, allocations } = row;
      return { id, coverageId, date, category, sourceType, billed: sourceType === 'meter' ? true : undefined, project, kind, grossMinor, discountMinor, netMinor,
        unit, quantity, included, allocations: allocations?.map(({ project, basis, grossMinor, discountMinor, netMinor }) =>
          ({ project, basis, grossMinor, discountMinor, netMinor })) };
    });
    const aliases = new Map();
    const alias = id => {
      if (!aliases.has(id)) aliases.set(id, String(aliases.size));
      return aliases.get(id);
    };
    for (const line of charges) {
      line.id = alias(line.id);
      line.coverageId = alias(line.coverageId);
    }
    put(portfolioKey, null, charges, [...report.plans, ...report.projects.flatMap(p =>
      p.plans.map(row => ({ ...row, project: p.project })))]);
  }
  return records;
}
