// Pure projection of an already authorized, normalized ledger. Never return raw
// records, source IDs, labels, URLs, notes, or a provider's workspace identifiers.
export const COST_PROJECTS = Object.freeze([
  'basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness',
  't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd',
]);
export const COST_CATEGORIES = Object.freeze([
  'cloudflare', 'aws', 'github', 'nx', 'twilio', 'stripe', 'doppler', 'domains',
  'other', 'ai', 'hosting', 'email', 'storage', 'monitoring', 'software', 'taxes',
]);
export const COST_UNITS = Object.freeze([
  'requests', 'minutes', 'seconds', 'credits', 'bytes', 'gb', 'gb_month', 'messages',
  'emails', 'calls', 'tokens', 'seats', 'domains', 'transactions', 'days', 'months', 'hours', 'units',
]);
const sources = ['invoice', 'receipt', 'statement', 'meter'];
const moneyKeys = ['grossMinor', 'discountMinor', 'netMinor'];

function requireValid(condition) {
  if (!condition) throw new TypeError('Invalid cost ledger or scope');
}

function record(row) {
  requireValid(row && typeof row === 'object' && !Array.isArray(row));
  requireValid(row.currency === undefined || row.currency === 'USD');
}

function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day)
    && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

function minor(value) {
  requireValid(Number.isSafeInteger(value) && value >= 0);
  return value;
}

function amounts({ grossMinor, discountMinor, netMinor }) {
  requireValid(minor(grossMinor) - minor(discountMinor) === minor(netMinor));
  return { grossMinor, discountMinor, netMinor };
}

function meter({ unit = null, quantity = null, included = null }) {
  const valid = n => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
  requireValid(unit === null ? quantity === null && included === null
    : COST_UNITS.includes(unit) && valid(quantity) && (included === null || valid(included)));
  return { unit, quantity, included };
}

// An allocation is an explicit split in cents, never an inferred distribution.
// "usage" uses metered shares, "fixed" agreed amounts, "equal" an even split.
// A split never inherits the source's usage quantity or included allowance.
function normalize(row, projects, asOf) {
  record(row);
  const { date, category, kind, sourceType, project = null, allocations = [] } = row;
  requireValid(validDay(date) && date <= asOf && COST_CATEGORIES.includes(category));
  requireValid(sources.includes(sourceType) && ['expense', 'pass_through'].includes(kind));
  // Usage counters and list-price estimates alone are not billing evidence.
  requireValid(sourceType === 'meter' ? row.billed === true : row.billed === undefined || row.billed === true);
  requireValid(project === null ? kind === 'expense' : projects.has(project));
  requireValid(Array.isArray(allocations) && (!project || !allocations.length));
  const charge = { date, category, kind, project, ...amounts(row), ...meter(row) };
  const remaining = amounts(row);
  const seen = new Set();
  const splits = [];
  for (const part of allocations) {
    record(part);
    requireValid(projects.has(part.project) && !seen.has(part.project));
    requireValid(['usage', 'fixed', 'equal'].includes(part.basis));
    seen.add(part.project);
    const split = { project: part.project, basis: part.basis, ...amounts(part) };
    for (const key of moneyKeys) remaining[key] = minor(remaining[key] - split[key]);
    splits.push(split);
  }
  splits.sort((a, b) => a.project.localeCompare(b.project));
  return { charge, splits, remaining, sourceType };
}

// id identifies a source line. coverageId identifies the underlying billable
// slice across imports (e.g. meter and invoice). Neither leaves this function.
function actuals(rows, projects, asOf) {
  const ids = new Map();
  const coverage = new Map();
  for (const row of rows) {
    const entry = normalize(row, projects, asOf);
    const { id, coverageId } = row;
    for (const key of [id, coverageId]) requireValid(typeof key === 'string' && key && key.trim() === key);
    requireValid(!ids.has(id) || ids.get(id) === coverageId);
    ids.set(id, coverageId);
    const previous = coverage.get(coverageId);
    const facts = JSON.stringify([entry.charge, entry.splits]);
    requireValid(!previous || previous.facts === facts);
    if (!previous || sources.indexOf(entry.sourceType) < sources.indexOf(previous.sourceType)) {
      coverage.set(coverageId, { ...entry, facts });
    }
  }
  return coverage.values();
}

function summary() {
  return {
    status: 'unknown', grossMinor: null, discountMinor: null, netMinor: null,
    directMinor: null, allocatedMinor: null, passThroughMinor: null, usage: [],
  };
}

function add(target, line) {
  if (!target) return;
  target.usage.push(line);
  if (line.kind === 'pass_through') {
    target.passThroughMinor = minor((target.passThroughMinor ?? 0) + line.netMinor);
    return;
  }
  target.status = 'measured';
  for (const key of moneyKeys) target[key] = minor((target[key] ?? 0) + line[key]);
  target.directMinor = minor((target.directMinor ?? 0) + (line.kind === 'direct' ? line.netMinor : 0));
  target.allocatedMinor = minor((target.allocatedMinor ?? 0) + (line.kind === 'allocated' ? line.netMinor : 0));
}

/**
 * Scope and the project allowlist must come from server authorization, never
 * the ledger or a query string. No default portfolio scope. Totals describe
 * only the recorded expenses, with pass-through costs and plans kept separate.
 */
export function buildCostReport(ledger, scope) {
  record(ledger);
  record(scope);
  const { currency, asOf, charges = [], plans = [] } = ledger;
  const { projects = COST_PROJECTS, portfolio, project } = scope;
  requireValid(currency === 'USD' && validDay(asOf) && Array.isArray(charges) && Array.isArray(plans));
  requireValid(Array.isArray(projects) && projects.length);
  const allowed = new Set(projects);
  requireValid(allowed.size === projects.length);
  for (const slug of allowed) requireValid(typeof slug === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(slug));
  requireValid(portfolio === true
    ? Object.hasOwn(scope, 'portfolio') && !Object.hasOwn(scope, 'project')
    : !Object.hasOwn(scope, 'portfolio') && Object.hasOwn(scope, 'project') && allowed.has(project));
  const visible = new Map((portfolio ? projects : [project]).map(slug =>
    [slug, { project: slug, ...summary(), plans: [] }]));
  const report = { schema: 'duganlabs.cost-centers/v1', currency, asOf, projects: [...visible.values()] };
  if (portfolio) Object.assign(report, { totals: summary(), unattributed: summary(), plans: [] });

  for (const { charge, sourceType, splits, remaining } of actuals(charges, allowed, asOf)) {
    const { date, category, project: owner } = charge;
    const metadata = { date, category, sourceType };
    const kind = owner ? (charge.kind === 'expense' ? 'direct' : 'pass_through') : 'shared';
    const line = { ...metadata, kind, ...amounts(charge), ...meter(charge), basis: null };
    add(report.totals, line);
    if (owner) {
      add(visible.get(owner), line);
      continue;
    }
    for (const split of splits) {
      add(visible.get(split.project), {
        ...metadata, kind: 'allocated', ...amounts(split), ...meter({}), basis: split.basis,
      });
      if (portfolio) report.totals.allocatedMinor = minor(report.totals.allocatedMinor + split.netMinor);
    }
    if (!splits.length || remaining.grossMinor > 0) {
      add(report.unattributed, {
        ...metadata, kind: 'unattributed', ...remaining, ...meter(splits.length ? {} : charge), basis: null,
      });
    }
  }
  for (const plan of plans) {
    record(plan);
    const { project: owner = null, date, category, kind, amountMinor, cadence = null } = plan;
    requireValid(owner === null || allowed.has(owner));
    requireValid(validDay(date) && COST_CATEGORIES.includes(category) && ['plan', 'estimate'].includes(kind));
    requireValid(cadence === null || ['monthly', 'annual', 'once'].includes(cadence));
    const item = { date, category, kind, cadence, amountMinor: minor(amountMinor) };
    (owner ? visible.get(owner)?.plans : report.plans)?.push(item);
  }
  return report;
}
