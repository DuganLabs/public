// Tenant policy lives outside editable marketing manifests. The registry must
// come from a trusted control plane, never a query parameter or a draft.
export const REGISTRATION_MODES = Object.freeze(['owner-only', 'invite-only', 'open']);
export const TENANT_ROLES = Object.freeze([
  'owner', 'admin', 'employee', 'contributor', 'developer', 'consumer', 'player',
]);

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED = ['apex', 'www', 'private', 'admin', 'account', 'alias'];
const ADMIN_ROLES = ['owner', 'admin'];
const validLabel = (value) => typeof value === 'string' && LABEL.test(value);
const validHost = (value) => typeof value === 'string' && value.length <= 253
  && value.includes('.') && value.split('.').every(validLabel) && /\.[a-z]{2,}$/.test(value);

function requirePolicy(condition, reason) {
  if (!condition) throw new TypeError('Invalid tenant experience: ' + reason);
}

function checkFields(record, fields) {
  requirePolicy(record && typeof record === 'object' && !Array.isArray(record)
    && Object.keys(record).every((key) => fields.includes(key)), 'unknown field');
}

function uniqueList(values, check, name) {
  requirePolicy(Array.isArray(values) && values.length > 0 && [...values].every(check)
    && new Set(values).size === values.length, name);
  return Object.freeze([...values]);
}

import { validEventZone } from './event-calendar.js';
export { validEventZone };

function compileTenant(input) {
  checkFields(input, ['siteId', 'domain', 'registration', 'registrationRole', 'comingSoon',
    'adminRoles', 'capabilities', 'subdomains', 'platformAlias', 'projectMode', 'eventTimeZone']);
  const {
    siteId, domain, registration = 'owner-only', registrationRole = 'consumer',
    comingSoon = true, adminRoles = ADMIN_ROLES, capabilities = ['marketing', 'projects'],
    projectMode = 'business', eventTimeZone,
    subdomains = [], platformAlias = false,
  } = input;
  requirePolicy(validLabel(siteId) && siteId.length >= 2, 'siteId');
  requirePolicy(validHost(domain) && !RESERVED.includes(domain.split('.')[0]), 'domain');
  requirePolicy(REGISTRATION_MODES.includes(registration), 'registration');
  requirePolicy(['business', 'engineering'].includes(projectMode), 'projectMode');
  requirePolicy(['consumer', 'developer', 'player'].includes(registrationRole), 'registrationRole');
  requirePolicy(typeof comingSoon === 'boolean' && typeof platformAlias === 'boolean', 'boolean flags');
  requirePolicy(Array.isArray(subdomains), 'subdomains');
  const admin = uniqueList(adminRoles, (role) => ADMIN_ROLES.includes(role), 'adminRoles');
  const enabled = uniqueList(capabilities, validLabel, 'capabilities');
  if (eventTimeZone !== undefined) {
    requirePolicy(enabled.includes('editorial') && enabled.includes('events') && validEventZone(eventTimeZone), 'eventTimeZone');
  }
  const routes = [];
  function add(surface, hostname, publication, roles = []) {
    requirePolicy(validHost(hostname), 'hostname');
    const access = roles.length ? 'roles' : 'public';
    routes.push(Object.freeze({
      hostname, surface, publication, access, roles: Object.freeze([...roles]),
    }));
  }
  add('apex', domain, comingSoon ? 'coming-soon' : 'published');
  add('www', 'www.' + domain, 'redirect');
  add('private', 'private.' + domain, 'draft', ['owner']);
  add('admin', 'admin.' + domain, 'application', admin);
  add('account', 'account.' + domain, 'application', ['owner', registrationRole]);
  if (platformAlias) add('alias', siteId + '.greenput.com', 'redirect');
  for (const record of subdomains) {
    checkFields(record, ['label', 'surface', 'access', 'publication', 'roles']);
    const { label, surface = label, access, publication, roles } = record;
    requirePolicy(validLabel(label) && validLabel(surface)
      && !RESERVED.includes(label) && !RESERVED.includes(surface), 'reserved or malformed subdomain');
    requirePolicy(['application', 'published', 'draft'].includes(publication), 'publication');
    if (access === 'public') {
      requirePolicy(publication === 'published' && roles === undefined, 'public content must be published');
      add(surface, label + '.' + domain, publication);
    } else {
      requirePolicy(access === 'roles', 'access');
      const granted = uniqueList(roles, (role) => TENANT_ROLES.includes(role), 'roles');
      requirePolicy(publication !== 'draft' || granted.every((role) => ADMIN_ROLES.includes(role)),
        'draft roles');
      add(surface, label + '.' + domain, publication, granted);
    }
  }
  return Object.freeze({
    siteId, domain, registration, registrationRole, comingSoon, adminRoles: admin, projectMode,
    capabilities: enabled, ...(eventTimeZone === undefined ? {} : { eventTimeZone }),
    routes: Object.freeze(routes),
  });
}

// The index is built once, with collision checks across custom domains, aliases
// and all reserved hosts. No suffix matching or fallback to another tenant.
const hostIndexes = new WeakMap();
const policies = new WeakSet();
export function createExperienceRegistry(inputs) {
  requirePolicy(Array.isArray(inputs), 'expected tenant list');
  const tenants = Object.create(null);
  const byHost = new Map();
  for (const input of inputs) {
    const tenant = compileTenant(input);
    requirePolicy(!tenants[tenant.siteId], 'duplicate siteId');
    for (const route of tenant.routes) {
      requirePolicy(!byHost.has(route.hostname), 'duplicate hostname');
      byHost.set(route.hostname, Object.freeze({ tenant, route }));
    }
    tenants[tenant.siteId] = tenant;
    policies.add(tenant);
  }
  hostIndexes.set(tenants, byHost);
  return Object.freeze(tenants);
}

const publicContent = (label) => ({ label, access: 'public', publication: 'published' });
const application = (label, roles = ['owner']) => ({ label, access: 'roles', publication: 'application', roles });
const portfolio = [
  { siteId: 'basenative', registration: 'invite-only', registrationRole: 'developer',
    capabilities: ['documentation', 'catalog', 'releases'], subdomains: [publicContent('docs')] },
  { siteId: 'boxsized', capabilities: ['editorial', 'subscriptions', 'article-search'] },
  { siteId: 'duganlabs', capabilities: ['portfolio', 'engineering', 'operations'] },
  { siteId: 'greenput', capabilities: ['platform', 'workspaces', 'governance', 'services', 'billing'],
    subdomains: [application('app'), application('api'), application('demo'), publicContent('brand')] },
  { siteId: 'hipowerinc', capabilities: ['services', 'booking', 'billing', 'campaigns'] },
  { siteId: 'pendingbusiness', capabilities: ['treasury'], subdomains: [application('app')] },
  { siteId: 't4bs', registration: 'invite-only', registrationRole: 'player',
    capabilities: ['game', 'invitations'], subdomains: [application('play', ['owner', 'player'])] },
  { siteId: 'theduganhouse', capabilities: ['household'], subdomains: [application('app')] },
  { siteId: 'visitnorthwood', capabilities: ['editorial', 'directory', 'events'] },
  { siteId: 'warrendugan', capabilities: ['portfolio', 'editorial', 'inquiries'] },
  { siteId: 'warrenmd', capabilities: ['editorial', 'archives'] },
];

export const TENANT_EXPERIENCES = createExperienceRegistry(portfolio.map((entry) => ({
  ...entry, domain: entry.siteId + '.com', platformAlias: entry.siteId !== 'greenput',
  projectMode: entry.siteId === 'hipowerinc' ? 'business' : 'engineering',
  capabilities: ['marketing', 'projects', ...entry.capabilities],
})));

export function tenantExperience(siteId, registry = TENANT_EXPERIENCES) {
  return typeof siteId === 'string' && hostIndexes.has(registry) ? registry[siteId] ?? null : null;
}

function canonicalHost(hostname) {
  if (typeof hostname !== 'string' || /[^A-Za-z0-9.-]/.test(hostname)) return null;
  return hostname.toLowerCase().replace(/\.$/, '');
}

export function resolveExperience(hostname, registry = TENANT_EXPERIENCES) {
  return hostIndexes.get(registry)?.get(canonicalHost(hostname)) ?? null;
}

// A principal is a server-side result of authentication and live role lookup.
// Having a verified identity or an open registration policy alone grants no role.
export function canAccessExperience(tenant, hostname, principal) {
  if (!policies.has(tenant)) return false;
  const host = canonicalHost(hostname);
  const route = tenant.routes.find((entry) => entry.hostname === host);
  if (!route) return false;
  if (route.access === 'public') return true;
  if (principal?.verified !== true || typeof principal.subject !== 'string'
      || !principal.subject.trim() || !Array.isArray(principal.memberships)) return false;
  return principal.memberships.some((membership) => {
    if (membership?.siteId !== tenant.siteId || membership.active !== true
        || !route.roles.includes(membership.role)) return false;
    if (tenant.registration === 'owner-only' || membership.role === 'owner') {
      return principal.owner === true && membership.role === 'owner';
    }
    return true;
  });
}
