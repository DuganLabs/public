// Owner-only projection. Registry routes describe intent; the optional
// sanitized evidence snapshot describes a recorded observation, never access.
import { bnAccordion, bnGroupedList, html } from '@duganlabs/basenative';
import { bnWorkspaceSection } from '@duganlabs/basenative/evidence';
import { buildFactoryInventory } from '@duganlabs/greenput/factory-inventory';

export const STUDIO_ROUTE_EVIDENCE_KEY = 'studio-route-evidence/v1';
const environments = Object.freeze({
  production: 'Production', staging: 'Staging', preview: 'Preview', local: 'Local', qa: 'QA',
});
const routeStatus = Object.freeze({
  'edge-mapped': 'Edge mapping observed',
  'http-verified': 'HTTP response verified',
  'not-exactly-mapped': 'Exact edge mapping not found',
});
const classifications = Object.freeze({
  basenative: 'Framework', boxsized: 'Editorial', duganlabs: 'Control plane',
  greenput: 'Commercial platform', hipowerinc: 'Contractor', pendingbusiness: 'Consumer finance',
  t4bs: 'Game', theduganhouse: 'Household', visitnorthwood: 'Community',
  warrendugan: 'Personal portfolio', warrenmd: 'Historical archive',
});
const surfaces = Object.freeze({
  apex: 'Public site', www: 'WWW redirect', private: 'Private experience', admin: 'Administration',
  account: 'Account', alias: 'Tenant redirect', app: 'Application', api: 'API', demo: 'Demo',
  brand: 'Brand assets', docs: 'Documentation', play: 'Game experience',
});
// Consume the shared factory projection, not another host inventory authority.
// The dated, sanitized owner observations below are deliberately separate:
// HTTP results and scoped paths do not imply provider binding or role proof.
const inventory = buildFactoryInventory();
const tenants = inventory.tenants;
const routes = new Map(tenants.flatMap(tenant => tenant.canonicalHosts.map(route => [route.hostname, tenant.siteId])));
const safePaths = new Set(['/', '/*', '/owner', '/owner/*']);
const day = 24 * 60 * 60 * 1000;
const plural = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
const has = (obj, key) => typeof key === 'string' && Object.hasOwn(obj, key);
const fields = (obj, names) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === names.length && names.every(key => Object.hasOwn(obj, key));

function timestamp(value, latest) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time > latest || new Date(time).toISOString().slice(0, 19) !== value.slice(0, 19)) return null;
  return time;
}
const dateLabel = (stamp, now) => new Date(stamp).toISOString().slice(0, 16).replace('T', ' ') +
  ' UTC' + (now - stamp > day ? ' · Stale' : '');

// Explicit allowlists avoid feeding arbitrary hostnames, URLs, labels or
// resource identifiers from a provider dump into the owner UI. Alias and
// wildcard routing are not inferred. A dated no-match is not an outage.
export async function readStudioRouteEvidence(source, now = Date.now()) {
  try {
    const entry = await source?.getWithMetadata?.(STUDIO_ROUTE_EVIDENCE_KEY, 'text');
    if (typeof entry?.value !== 'string' || entry.value.length > 65536) return null;
    const captured = timestamp(entry.metadata?.capturedAt, now);
    const data = JSON.parse(entry.value);
    if (captured === null || !fields(data, ['schema', 'rows']) ||
        data.schema !== 'duganlabs.studio-route-evidence/v1' || !Array.isArray(data.rows) ||
        data.rows.length > 256) return null;
    const seen = new Set();
    const rows = [];
    for (const row of data.rows) {
      if (!fields(row, ['siteId', 'hostname', 'environment', 'path', 'status', 'observedAt']) ||
          !routes.has(row.hostname) || row.siteId !== routes.get(row.hostname) ||
          !has(environments, row.environment) || !has(routeStatus, row.status) || !safePaths.has(row.path) ||
          (row.status === 'http-verified' && row.path.endsWith('*'))) return null;
      const observed = timestamp(row.observedAt, captured);
      const key = [row.hostname, row.environment, row.path].join('/');
      if (observed === null || seen.has(key)) return null;
      seen.add(key);
      rows.push({ hostname: row.hostname, environment: row.environment, path: row.path, status: row.status, observed });
    }
    return { captured, rows };
  } catch {
    return null;
  }
}

function itemGroup(title, items) {
  return bnWorkspaceSection(title, bnGroupedList({ items, ariaLabel: title, inset: false }));
}

function projectGroup(tenant, byHost, now) {
  const items = tenant.canonicalHosts.map(route => {
    const intent = 'Intended ' + (surfaces[route.surface] ?? route.surface) + ' · ' + route.publication +
      ' · ' + (route.access === 'public' ? 'Public policy' : 'Intended roles: ' + route.roles.join(', '));
    const recorded = (byHost.get(route.hostname) ?? []).map(row => environments[row.environment] + ' ' +
      row.path + ': ' + routeStatus[row.status] + ' · ' + dateLabel(row.observed, now));
    return {
      title: route.hostname,
      detail: [intent, ...(recorded.length ? recorded : ['Observed status unknown'])].join(' | '),
    };
  });
  return bnAccordion({
    className: 'owner-states',
    summary: tenant.domain + ' · ' + (classifications[tenant.siteId] ?? 'Product') + ' · ' + plural(items.length, 'host'),
    content: bnGroupedList({ ariaLabel: tenant.domain + ' routes', inset: false, items }),
  });
}

export async function studioRoutesView(source, { now = Date.now(), costsAvailable = false } = {}) {
  const snapshot = await readStudioRouteEvidence(source, now);
  const rows = snapshot?.rows ?? [];
  const byHost = new Map();
  for (const row of rows) {
    if (!byHost.has(row.hostname)) byHost.set(row.hostname, []);
    byHost.get(row.hostname).push(row);
  }
  const envCoverage = inventory.environments.map(({ environment }) => {
    const title = environments[environment];
    const found = rows.filter(row => row.environment === environment);
    const hosts = new Set(found.map(row => row.hostname)).size;
    const stale = found.filter(row => now - row.observed > day).length;
    return {
      title,
      detail: found.length ? plural(hosts, 'canonical host') + ' with dated evidence · ' +
        plural(found.length, 'route observation') + ' · ' + stale + ' stale' : 'Unknown · No route observations recorded',
    };
  });
  return {
    title: 'Domains and environments',
    context: 'DuganLabs · Owner only',
    links: [
      { href: '/operations', label: 'Studio operations' },
      ...(costsAvailable ? [{ href: '/operations/costs', label: 'Portfolio costs' }] : []),
    ],
    content: html`
      ${itemGroup('Evidence coverage', [
        { title: 'Registry intent', detail: tenants.length + ' product domains · ' + routes.size + ' intended hostnames' },
        { title: 'Observation snapshot', detail: snapshot ? 'Captured ' + dateLabel(snapshot.captured, now)
          : 'Unknown · No valid route evidence snapshot is available' },
        { title: 'How to read this view', detail: 'The registry lists intended roles and destinations. An edge mapping is not a verified HTTP response; neither verifies authorization or application health. Missing evidence does not mean an outage.' },
        { title: 'Scope', detail: 'Canonical host observations only. Unlisted customer domains, noncanonical stage endpoints, provider internals and application paths are outside this view.' },
      ])}
      ${itemGroup('Environment coverage', envCoverage)}
      ${bnWorkspaceSection('By project', html`${tenants.map(tenant => projectGroup(tenant, byHost, now))}`)}
    `,
  };
}
