// A read-only projection of approved portfolio sources. The Worker never
// invokes usage collectors or reads provider credentials to render a page.
import { bnGroupedList, html } from '@duganlabs/basenative';
import { bnProjectBoard } from '@duganlabs/basenative/project-board';
import { bnWorkspaceColumns, bnWorkspaceSection } from '@duganlabs/basenative/evidence';
import { fetchLeadsScorecard, sanitizeRows } from '@duganlabs/pm/scorecard';
import { buildPortfolio } from '@duganlabs/pm/portfolio';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { checkedBoards, portfolioTaskUrl } from './engineering.js';
import { OWNER_MOUNTS } from './private-hosts.js';

export function privateWorkspace(tenant) {
  const base = 'https://private.' + tenant.domain + (OWNER_MOUNTS[tenant.siteId] ?? '');
  return base + (tenant.siteId === 'duganlabs' ? '/pm/duganlabs' : '/pm');
}

const revision = value => Number.isSafeInteger(value) && value > 0;

// Publication is a database setting. The signup stays active between
// promotion and launch, and again after a pause. Neither proves deployment.
function publication(row) {
  const { active, coming_soon, draft_version: draft, marketing_version: marketing, signup_version: signup } = row;
  const initial = coming_soon === 1 && signup === null && marketing === null && draft === null;
  const consistent = revision(active) && (initial || (
    revision(signup) && signup === row.signup &&
    (marketing === null || (revision(marketing) && marketing !== signup && marketing === row.promoted)) &&
    (coming_soon === 1 ? active === signup : coming_soon === 0 && active === marketing)
  ));
  if (!consistent) return 'Publication unknown · Check the active and selected revisions before release';
  const display = coming_soon ? 'Coming soon' + (marketing ? ' · Revision ' + marketing + ' held for launch' : '')
    : 'Configured public revision ' + marketing;
  if (draft === null || draft === marketing) return display;
  return display + (revision(draft) && draft === row.draft && draft !== signup
    ? ' · Draft ' + draft : ' · Draft unknown · Check the saved revision');
}

// A verified empty result is different from a failed catalog lookup. A
// failed lookup supplies no destinations, but other owner tools can render.
export async function portfolioSites(db) {
  const owned = Object.values(TENANT_EXPERIENCES);
  let page;
  try {
    page = await db.prepare(`SELECT t.slug, t.coming_soon, t.draft_version,
      t.signup_version, t.marketing_version, a.version AS active, s.version AS signup,
      m.version AS promoted, d.version AS draft FROM tenants t
      JOIN tenant_hostnames h ON h.tenant_id=t.id AND h.role='public_apex' AND h.hostname=t.slug||'.com'
      JOIN tenant_site_configs a ON a.tenant_id=t.id AND a.status='published'
      LEFT JOIN tenant_site_configs s ON s.tenant_id=t.id AND s.version=t.signup_version
      LEFT JOIN tenant_site_configs m ON m.tenant_id=t.id AND m.version=t.marketing_version
        AND m.published_at IS NOT NULL AND m.status IN ('published','archived')
      LEFT JOIN tenant_site_configs d ON d.tenant_id=t.id AND d.version=t.draft_version
      WHERE t.slug IN (${owned.map(() => '?').join(',')})
      AND 1=(SELECT count(*) FROM tenant_site_configs c WHERE c.tenant_id=t.id AND c.status='published')
      ORDER BY t.slug`).bind(...owned.map(item => item.siteId)).all();
  } catch {
    return null;
  }
  if (!Array.isArray(page?.results) || page.results.length > owned.length || page.error ||
      ('success' in page && page.success !== true)) return null;
  const sites = [];
  const seen = new Set();
  for (const row of page.results) {
    if (typeof row?.slug !== 'string' || !Object.hasOwn(TENANT_EXPERIENCES, row.slug) || seen.has(row.slug)) return null;
    seen.add(row.slug);
    const target = TENANT_EXPERIENCES[row.slug];
    const policy = { open: 'Open registration', 'invite-only': 'By invitation', 'owner-only': 'Owner only' };
    sites.push({ title: target.domain, mark: target.siteId, href: 'https://admin.' + target.domain + '/',
      detail: publication(row) + ' · ' + policy[target.registration] });
  }
  return sites;
}

// Link to this build's real editor mount or the protected board, never a
// hypothetical destination inferred from the requested workspace.
export async function workspaceItems(sites, editorFor) {
  if (sites === null) return null;
  return Promise.all(sites.map(async site => {
    const tenant = TENANT_EXPERIENCES[site.mark];
    const editor = await editorFor?.(tenant);
    return { ...site, href: editor ?? privateWorkspace(tenant),
      detail: site.detail + (editor ? ' · Open editor' : ' · Open board') };
  }));
}

async function publicationGroup(sites, editorFor) {
  if (sites === null) return { title: 'Publication by domain', items: [
    { title: 'Site catalog unavailable', detail: 'Site links are hidden until the publication records can be checked.' },
    { title: 'Retry site catalog', href: '/operations' },
  ] };
  const owned = Object.values(TENANT_EXPERIENCES);
  const missing = owned.filter(site => !sites.some(item => item.title === site.domain));
  const items = [{
    title: sites.length + ' of ' + owned.length + ' sites listed',
    detail: 'Database settings only. Verify deployment, the public route and rollback separately.',
  }];
  if (missing.length) items.push({
    title: 'Publication unavailable',
    detail: missing.map(site => site.domain).join(' · ') + '. Check the apex mapping and require one published configuration per site.',
  });
  return { title: 'Publication by domain', items: [...items, ...await workspaceItems(sites, editorFor)] };
}

const day = 24 * 60 * 60 * 1000;
const week = 7 * day;
// Meter cadence in libs/usage/src/collect.js. A new report can contain old readings.
const meters = [
  ['github_actions_minutes', 'GitHub Actions', 'minutes', week],
  ['nx_cloud_credits', 'Nx Cloud', 'credits', week],
  ['grok_bot_pool', 'Grok Bot pool', 'percent', day / 2],
  ['local_ollama_hermes', 'Local model usage', 'tokens', week],
  ['openrouter_key_credits', 'OpenRouter key usage', 'usd', day],
];
const unknown = 'Unknown';
const amount = value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
const isCount = value => Number.isSafeInteger(value) && value >= 0;
function timestamp(value, latest = Date.now()) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(value)) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time > latest) return null;
  const iso = new Date(time).toISOString();
  if (iso.slice(0, 19) !== value.slice(0, 19)) return null;
  return { time, label: iso.slice(0, 16).replace('T', ' ') + ' UTC' };
}
function asOf(stamp, cadence, now = Date.now()) {
  return stamp.label + (now - stamp.time > cadence ? ' · Stale' : '');
}

// Match libs/usage's report schema. Never render labels, details, agents,
// credentials or source text from the snapshot. Keep each unit separate.
async function usageGroup(source) {
  let report;
  try { report = await source?.get?.('usage-report/v1', 'json'); } catch { /* optional binding */ }
  const date = report?.schema === 'duganlabs.usage-report/v1' && report.readOnly === true &&
    report.zeroSpend === true && Array.isArray(report.meters) && report.meters.length <= meters.length &&
    timestamp(report.generatedAt);
  if (!date) return { title: 'Compute and cost', items: [], empty: 'No verified usage snapshot is available.' };
  // F16's summary counts measured rows, including undated and old values.
  // Count only independently validated readings against the expected meters.
  const now = Date.now();
  let recent = 0, stale = 0, undated = 0;
  const items = meters.map(([id, title, unit, cadence]) => {
    const matches = report.meters.filter(m => m?.id === id);
    const m = matches[0];
    const captured = timestamp(m?.capturedAt, date.time);
    const measured = matches.length === 1 && m.status === 'measured' && m.unit === unit &&
      (m.capturedAt == null || captured) && amount(m.value) && (unit !== 'tokens' || isCount(m.value)) &&
      (unit !== 'percent' || m.value <= 100);
    if (!measured) return { title, detail: unknown };
    const displayUnit = m.value === 1 && unit.endsWith('s') ? unit.slice(0, -1) : unit;
    const parts = [m.value + ' ' + (unit === 'usd' ? 'USD' : displayUnit)];
    if (unit === 'usd' && m.metrics?.usageUsd === m.value && amount(m.metrics.usageMonthlyUsd)) {
      parts.push('Monthly usage ' + m.metrics.usageMonthlyUsd + ' USD');
    }
    if (!captured) undated++;
    else if (now - captured.time > cadence) stale++;
    else recent++;
    parts.push(captured ? asOf(captured, cadence, now) : 'Capture time unknown');
    return { title, detail: parts.join(' · ') };
  });
  const missing = meters.length - recent - stale - undated;
  return { title: 'Compute and cost', items: [
    { title: 'F16 report generated', detail: asOf(date, day, now) },
    { title: 'Meter coverage', detail: recent + ' of ' + meters.length + ' within cadence · ' +
      stale + ' stale · ' + undated + ' undated · ' + missing + ' unknown' },
    ...items,
  ] };
}

// Optional KV snapshots have independent capture times. Limit the parsed input
// and keep the existing F16-only view working without either new key.
async function snapshot(source, key) {
  try {
    const entry = await source?.getWithMetadata?.(key, 'text');
    const captured = timestamp(entry?.metadata?.capturedAt);
    if (captured && typeof entry.value === 'string' && entry.value.length <= 4096) {
      return { captured, data: JSON.parse(entry.value) };
    }
  } catch { /* missing, unreadable or malformed evidence */ }
  return null;
}

async function agentGroup(source) {
  const title = 'Agent runs';
  const entry = await snapshot(source, 'pm-usage/v1');
  // Numeric totals only from tools/pm/usage-ledger.mjs summarizeUsageLedger.
  // The ledger defaults missing costs and tokens to zero. Never infer free runs.
  const s = entry?.data;
  if (!isCount(s?.runs) || !isCount(s.gemma4Runs) || s.gemma4Runs > s.runs ||
      !isCount(s.inputTokens) || !isCount(s.outputTokens) || !amount(s.costUsd) ||
      (!s.runs && (s.inputTokens || s.outputTokens || s.costUsd))) {
    return { title, items: [], empty: 'PM ledger totals are unknown.' };
  }
  return { title, items: [
    { title: 'PM ledger snapshot', detail: asOf(entry.captured, week) },
    { title: 'Recorded runs', detail: s.runs + ' total · ' + s.gemma4Runs + ' on Gemma 4' },
    { title: 'Recorded tokens', detail: 'Input ' + (s.inputTokens || unknown) + ' · Output ' + (s.outputTokens || unknown) },
    { title: 'Recorded cost', detail: s.costUsd ? s.costUsd + ' USD' : unknown },
    { title: 'Reporting limits', detail: 'Some runs may omit tokens or cost. PM and F16 amounts may overlap.' },
  ] };
}

const services = [['tenant-site-worker', 'Tenant sites'], ['leads', 'Leads']];
const targets = [['production', 'Production'], ['staging', 'Staging']].flatMap(([stage, name]) =>
  services.map(([app, label]) => [stage + '/' + app, label + ' · ' + name]));
async function deploymentGroup(source) {
  const title = 'Deployment markers';
  const unavailable = { title, items: [], empty: 'Main branch deployment history is unknown.' };
  const entry = await snapshot(source, 'deployment-markers/v1');
  const rows = entry?.data?.actions_caches;
  if (!Array.isArray(rows) || rows.length > targets.length) return unavailable;
  const seen = new Map();
  // Only the newest main-branch cache entry per target from tools/deploy/plan.mjs.
  // Cache creation is evidence of the CI step, never proof of current health.
  for (const row of rows) {
    const marker = typeof row?.key === 'string' &&
      /^deployed-v1__(production|staging)__(tenant-site-worker|leads)__([a-f0-9]{64})__\d{1,20}-\d{1,6}$/.exec(row.key);
    const at = timestamp(row?.created_at, entry.captured.time);
    if (!marker || row.ref !== 'refs/heads/main' || !at) return unavailable;
    const key = marker[1] + '/' + marker[2];
    if (seen.has(key)) return unavailable;
    seen.set(key, { label: at.label, fingerprint: marker[3] });
  }
  // plan.mjs uses one fingerprint per app across both stages. Different CI
  // runs can record the same inputs. Never display cache keys or raw hashes.
  const comparisons = services.map(([app, name]) => {
    const production = seen.get('production/' + app);
    const staging = seen.get('staging/' + app);
    const detail = !production || !staging ? 'Comparison unavailable'
      : production.fingerprint === staging.fingerprint ? 'Fingerprints matched at capture'
        : 'Fingerprints differed at capture';
    return { title: name + ' · Staging vs production', detail };
  });
  return { title, items: [
    { title: 'GitHub Actions · Main branch', detail: 'Captured ' + asOf(entry.captured, day) },
    { title: 'Snapshot coverage', detail: seen.size + ' of ' + targets.length + ' markers available' },
    ...comparisons,
    ...targets.map(([key, title]) => ({ title, detail: seen.get(key)?.label ?? unknown })),
    { title: 'Current deployment health', detail: unknown },
  ] };
}

function serviceGroup(env, scorecard, hasCatalog) {
  const version = env.CF_VERSION_METADATA;
  const when = timestamp(version?.timestamp);
  const release = when && typeof version.id === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(version.id)
    ? version.id.slice(0, 8) + ' · Created ' + when.label : unknown;
  const rows = sanitizeRows(scorecard.rows)?.rows.filter(r =>
    Object.values(TENANT_EXPERIENCES).some(t => t.domain === r.domain));
  const count = rows && new Set(rows.map(r => r.domain)).size;
  return {
    title: 'Shared services',
    items: [
      { title: 'Serving Worker version', detail: release },
      { title: 'Tenant catalog', detail: hasCatalog ? 'Read from the site database' : unknown },
      { title: 'Subscription scorecard', detail: count ? count + (count === 1 ? ' domain reporting' : ' domains reporting') : 'No readings available',
        href: 'https://private.duganlabs.com/scorecard' },
      { title: 'Unsubscribe failures', detail: scorecard.unsubscribeFailures ?? unknown },
      { title: 'Critical incidents', detail: scorecard.sev1Incidents ?? unknown },
    ],
  };
}

function withDecisionLink({ title, items, empty }, target) {
  return { title, target, items: [
    ...(items.length ? items : [{ title: empty }]),
    { title: 'Back to P0 decisions', href: '#decisions' },
  ] };
}

function decisions(boards, engineering) {
  // Coverage comes from the first-party registry, never a count of rows
  // returned or a list of published sites. Only supplied boards add links.
  const owned = Object.values(TENANT_EXPERIENCES);
  const scoped = checkedBoards(boards).filter(board => Object.hasOwn(TENANT_EXPERIENCES, board.app));
  const { apps } = buildPortfolio({ apps: scoped });
  const available = apps.filter(app => !app.error);
  const missing = owned.filter(site => !available.some(app => app.app === site.siteId));
  const blocked = [];
  const reviews = [];
  let count = 0;
  for (const { app, name, work } of available) {
    const items = [];
    for (const card of work) {
      if (card.priority !== 'P0' || !['blocked', 'review'].includes(card.status)) continue;
      const blocker = card.status === 'blocked';
      (blocker ? blocked : items).push({
        title: card.title, detail: [name, card.id, blocker ? 'Blocked' : 'In review'].join(' · '),
        href: engineering ? portfolioTaskUrl(app, card.id) : privateWorkspace(TENANT_EXPERIENCES[app]),
      });
    }
    if (items.length) {
      count += items.length;
      reviews.push({ title: name + ' · ' + items.length + ' in review', items, target: 'reviews-' + app });
    }
  }
  const coverage = available.length + ' of ' + owned.length + ' boards available';
  const totals = blocked.length + ' blocked · ' + count + ' in review';
  const summary = {
    title: missing.length ? 'Incomplete coverage · ' + coverage : coverage,
    detail: !available.length ? 'P0 decisions unknown.' : blocked.length || count ? totals
      : missing.length ? 'No decisions on available boards.' : 'No P0 tasks in review or blocked.',
  };
  const items = [summary];
  if (missing.length) items.push({ title: 'Board unavailable', detail: missing.map(site => site.domain).join(' · ') });
  items.push(...blocked, ...reviews.map(({ title, target }) => ({ title, href: '#' + target })));
  return {
    overview: bnWorkspaceSection('P0 decisions', bnGroupedList({ inset: false, items }), { target: 'decisions' }),
    reviews: reviews.map(group => withDecisionLink(group, group.target)),
  };
}

export async function studioView(env, boards, editorFor) {
  const [sites, usage, scorecard, agents, deployments] = await Promise.all([
    portfolioSites(env.DB), usageGroup(env.STUDIO_USAGE), fetchLeadsScorecard(env),
    agentGroup(env.STUDIO_USAGE), deploymentGroup(env.STUDIO_USAGE),
  ]);
  if (typeof env.STUDIO_USAGE?.getWithMetadata === 'function') {
    usage.items = [...(usage.items.length ? usage.items : [{ title: usage.empty }]),
      { title: 'Portfolio costs', detail: 'Review charges, limits and project allocations.', href: '/operations/costs' }];
  }
  const { overview, reviews } = decisions(boards, env.GREENPUT_ENGINEERING_ENABLED === 'true');
  const { content, sidebar } = bnProjectBoard({
    readOnly: true, groups: [withDecisionLink(deployments, 'deployments'), await publicationGroup(sites, editorFor)],
    sidebarGroups: [
      serviceGroup(env, scorecard, sites !== null), agents,
      withDecisionLink(usage, 'costs'),
    ],
  });
  const queue = bnProjectBoard({ readOnly: true, groups: reviews });
  const summary = bnWorkspaceColumns({ content: html`${overview}${content}`, sidebar });
  return {
    title: 'Studio operations', context: 'DuganLabs · Owner only',
    links: [
      { href: 'https://private.duganlabs.com/pm', label: 'PM Boards' },
      { href: 'https://private.duganlabs.com/pm/ei', label: 'Experience Intelligence' },
      { href: '#deployments', label: 'Releases' },
      { href: '/operations/routes', label: 'Domains and environments' },
      { href: '#costs', label: 'Costs' },
    ],
    content: html`${summary}${queue.content}`,
  };
}
