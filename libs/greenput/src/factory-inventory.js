// Read-only factory projection. Never use this as runtime authorization, a
// provisioning receipt, or evidence of successful DNS/TLS or a role journey.
import { createExperienceRegistry, TENANT_EXPERIENCES } from './experiences.js';

export const FACTORY_ENVIRONMENTS = Object.freeze(['production', 'staging', 'preview', 'local', 'qa']);
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const opaque = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const targetPattern = /^[a-z0-9][a-z0-9-]{0,79}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const dataKinds = ['d1', 'kv', 'r2', 'durable-object', 'service'];
const routeKinds = ['worker-route', 'worker-custom-domain', 'pages-domain', 'provider-host'];
const statuses = ['proposed', 'reviewed', 'revoked'];
const sorted = (items, key) => [...items].sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const isString = (value, pattern) => typeof value === 'string' && value.trim() === value && pattern.test(value);
const host = (value) => typeof value === 'string' && value.length <= 253
  && value.split('.').every((part) => isString(part, label)) && /\.[a-z]{2,}$/.test(value);
const environment = (value) => FACTORY_ENVIRONMENTS.includes(value);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keyOf = (...parts) => parts.join('\x1f');

function requireValid(condition, reason) {
  if (!condition) throw new TypeError('Invalid factory inventory: ' + reason);
}

function fields(record, allowed, reason) {
  requireValid(object(record) && Object.getPrototypeOf(record) === Object.prototype
    && Object.keys(record).every((field) => allowed.includes(field)), reason);
}

function list(items, reason) {
  requireValid(Array.isArray(items) && items.length <= 10_000, reason);
  return [...items]; // sparse arrays must not silently pass validation
}

function unique(index, key, reason) {
  requireValid(!index.has(key), reason);
  index.add(key);
}

function parsePattern(pattern) {
  requireValid(typeof pattern === 'string' && pattern.length <= 512 && pattern.trim() === pattern, 'route pattern');
  const slash = pattern.indexOf('/');
  const authority = slash === -1 ? pattern : pattern.slice(0, slash);
  const path = slash === -1 ? '' : pattern.slice(slash);
  const wildcard = authority.startsWith('*.');
  const hostname = wildcard ? authority.slice(2) : authority;
  requireValid(host(hostname) && (path === '' || /^\/[A-Za-z0-9/_~.%-]*\*?$/.test(path)), 'route pattern');
  return { hostname, wildcard, fullHost: path === '' || path === '/*' };
}

function candidates(additions) {
  const current = Object.values(TENANT_EXPERIENCES);
  const domains = current.map((tenant) => tenant.domain);
  const reserved = new Set(current.flatMap((tenant) => tenant.routes
    .filter((route) => route.surface !== 'alias' && route.surface !== 'apex')
    .map((route) => route.hostname.split('.')[0])));
  const extra = Object.values(createExperienceRegistry(list(additions, 'tenant additions')));
  for (const tenant of extra) {
    requireValid(isString(tenant.siteId, label) && tenant.routes.every((route) => host(route.hostname)), 'candidate tenant host or site key');
    requireValid(tenant.comingSoon && tenant.registration === 'owner-only', 'new tenant is not default-off');
    requireValid(!reserved.has(tenant.siteId), 'reserved site key');
    requireValid(!domains.some((domain) => tenant.domain === domain || tenant.domain.endsWith('.' + domain)
      || domain.endsWith('.' + tenant.domain)), 'nested or duplicate canonical domain');
    domains.push(tenant.domain);
  }
  const tenants = new Set(), hosts = new Set();
  for (const tenant of [...current, ...extra]) {
    unique(tenants, tenant.siteId, 'duplicate site key');
    for (const route of tenant.routes) unique(hosts, route.hostname, 'duplicate hostname');
  }
  return { tenants: sorted([...current, ...extra], (tenant) => tenant.siteId), hosts };
}

// Align with consumer_data_businesses: reviewed root D1 tenant id,
// GreenPut workspace UUID, and commercial contractor id. Informational sites
// are allowed not to have a workspace/contractor. These refs are not exported.
function indexIdentities(identities, tenants) {
  const bySite = new Map(), root = new Set(), workspace = new Set(), contractor = new Set();
  const known = new Set(tenants.map((tenant) => tenant.siteId));
  for (const entry of list(identities, 'identity mappings')) {
    fields(entry, ['siteId', 'environment', 'tenantId', 'workspaceId', 'contractorId',
      'status', 'revision', 'reviewRef'], 'identity mapping fields');
    const { siteId, environment: env, tenantId, workspaceId, contractorId, status, revision, reviewRef } = entry;
    requireValid(known.has(siteId) && environment(env) && statuses.includes(status) && positive(revision)
      && positive(tenantId) && (workspaceId === undefined || isString(workspaceId, uuid))
      && (contractorId === undefined || (positive(contractorId) && workspaceId !== undefined))
      && (reviewRef === undefined || isString(reviewRef, opaque))
      && (status === 'proposed' || reviewRef !== undefined), 'identity mapping');
    const key = keyOf(env, siteId);
    requireValid(!bySite.has(key), 'duplicate site/environment mapping');
    // Even revoked entries retain ownership of their reviewed identifiers; no
    // silent reassignment. Stable revisions and transfer need a durable ledger.
    unique(root, keyOf(env, tenantId), 'tenant id assigned to multiple sites');
    if (workspaceId !== undefined) unique(workspace, keyOf(env, workspaceId), 'workspace assigned to multiple sites');
    if (contractorId !== undefined) unique(contractor, keyOf(env, contractorId), 'contractor assigned to multiple sites');
    bySite.set(key, { status, revision, workspaceLinked: status === 'reviewed' && workspaceId !== undefined,
      contractorLinked: status === 'reviewed' && contractorId !== undefined });
  }
  return bySite;
}

function observationIndex(snapshots) {
  const byEnv = new Map();
  for (const input of list(snapshots, 'observation list')) {
    fields(input, ['environment', 'observedOn', 'routesComplete', 'coveredZones', 'bindingsComplete', 'routes', 'bindings'], 'observation fields');
    const { environment: env, observedOn, routesComplete, coveredZones, bindingsComplete, routes, bindings } = input;
    requireValid(environment(env) && !byEnv.has(env) && isString(observedOn, date)
      && !Number.isNaN(Date.parse(observedOn)) && new Date(observedOn).toISOString().slice(0, 10) === observedOn
      && typeof routesComplete === 'boolean' && typeof bindingsComplete === 'boolean', 'observation scope/date');
    const zones = list(coveredZones, 'observed route zone scope');
    requireValid(zones.every(host) && new Set(zones).size === zones.length
      && (!routesComplete || zones.length > 0), 'observed route zone scope');
    const routeKeys = new Set(), bindingKeys = new Set();
    const observedRoutes = list(routes, 'observed routes').map((row) => {
      fields(row, ['pattern', 'kind', 'target'], 'route observation fields');
      const parsed = parsePattern(row.pattern);
      requireValid(routeKinds.includes(row.kind) && isString(row.target, targetPattern)
        && (row.kind === 'worker-route' || row.pattern === parsed.hostname), 'route observation');
      unique(routeKeys, keyOf(row.pattern, row.kind, row.target), 'duplicate route observation');
      return { pattern: row.pattern, kind: row.kind, target: row.target, ...parsed };
    });
    const observedBindings = list(bindings, 'observed bindings').map((row) => {
      fields(row, ['kind', 'target', 'binding', 'resourceRef'], 'binding observation fields');
      requireValid(dataKinds.includes(row.kind) && isString(row.target, targetPattern)
        && isString(row.binding, /^[A-Z][A-Z0-9_]{0,79}$/) && isString(row.resourceRef, opaque), 'binding observation');
      unique(bindingKeys, keyOf(row.kind, row.target, row.binding), 'duplicate binding observation');
      return row;
    });
    byEnv.set(env, { observedOn, routesComplete, coveredZones: zones, bindingsComplete, routes: observedRoutes, bindings: observedBindings });
  }
  return byEnv;
}

function routeEvidence(hostname, snapshot) {
  const matched = snapshot?.routes.filter((row) => row.wildcard
    ? hostname.endsWith('.' + row.hostname) : hostname === row.hostname) ?? [];
  const exact = matched.filter((row) => !row.wildcard && row.fullHost);
  const specific = matched.filter((row) => !row.wildcard && !row.fullHost);
  const wildcard = matched.filter((row) => row.wildcard);
  // An exact binding can still be shadowed by a more specific mapping or
  // conflict. Never guess the effective Worker from route order.
  const covered = snapshot?.routesComplete === true && snapshot.coveredZones.some((zone) =>
    hostname === zone || hostname.endsWith('.' + zone));
  const status = exact.length ? 'exact-mapping-observed' : specific.length ? 'path-only'
    : wildcard.length ? 'wildcard-only' : covered ? 'no-explicit-mapping' : 'unknown';
  return { status, candidates: sorted(matched, (row) => keyOf(row.pattern, row.kind, row.target))
    .map(({ pattern, kind, target }) => ({ pattern, kind, target })) };
}

function summarizeEnvironment(env, snapshot, production, intendedHosts) {
  const seen = snapshot?.bindings ?? [];
  const productionRefs = new Set((production?.bindings ?? []).map((row) => keyOf(row.kind, row.resourceRef)));
  const overlaps = env === 'production' ? [] : seen.filter((row) => productionRefs.has(keyOf(row.kind, row.resourceRef)))
    .map(({ kind, target, binding }) => ({ kind, target, binding }));
  const status = env === 'production' ? 'production-reference'
    : overlaps.length ? 'shared-with-production'
      : snapshot?.bindingsComplete && production?.bindingsComplete ? 'no-shared-binding-observed' : 'unknown';
  return {
    environment: env,
    observedOn: snapshot?.observedOn ?? null,
    routeObservationComplete: snapshot?.routesComplete ?? false,
    observedRouteZones: sorted(snapshot?.coveredZones ?? [], (zone) => zone),
    bindingObservationComplete: snapshot?.bindingsComplete ?? false,
    bindingComparison: status,
    sharedBindings: sorted(overlaps, (row) => keyOf(row.target, row.kind, row.binding)),
    // Show additional provider endpoints without assigning ownership from the
    // hostname, wildcard, stage name or suffix. Resource identities are private.
    providerMappings: sorted(snapshot?.routes ?? [], (row) => keyOf(row.pattern, row.kind, row.target))
      .map(({ pattern, kind, target, hostname, wildcard }) => ({
        pattern, kind, target, exactIntentHostname: !wildcard && intendedHosts.has(hostname),
      })),
  };
}

export function buildFactoryInventory(options = {}) {
  fields(options, ['additions', 'identities', 'observations'], 'input fields');
  const { additions = [], identities = [], observations = [] } = options;
  const { tenants, hosts } = candidates(additions);
  const bySite = indexIdentities(identities, tenants);
  const byEnv = observationIndex(observations);
  const production = byEnv.get('production');
  return {
    schemaVersion: 1,
    tenants: tenants.map(({ siteId, domain, registration, registrationRole, capabilities, routes }) => ({
      siteId, domain, registration, registrationRole, capabilities: [...capabilities],
      identities: FACTORY_ENVIRONMENTS.map((env) => ({
        environment: env,
        ...(bySite.get(keyOf(env, siteId)) ?? { status: 'unmapped', revision: null, workspaceLinked: false, contractorLinked: false }),
      })),
      canonicalHosts: sorted(routes, (route) => route.hostname).map(({ hostname, surface, publication, access, roles }) => ({
        hostname, surface, publication, access, roles: [...roles],
        environment: 'production', edgeObservation: routeEvidence(hostname, production),
      })),
    })),
    environments: FACTORY_ENVIRONMENTS.map((env) => summarizeEnvironment(env, byEnv.get(env), production, hosts)),
  };
}
