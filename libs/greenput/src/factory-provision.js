// Inert preparation only: use the same BaseNative manifest path as the existing
// durable owner preview. No production store, provider or activation interface.
import { validateBrand } from '@duganlabs/basenative';
import { TENANT_EXPERIENCES, createExperienceRegistry, resolveExperience } from './experiences.js';
import { buildFactoryInventory } from './factory-inventory.js';
import { provisionTenantBusiness } from './onboarding.js';
import { memoryTenantConfigStore } from './tenant-config.js';
import { TenantRequestError } from './tenant-request.js';

const slugPattern = /^[a-z0-9][a-z0-9-]{0,22}[a-z0-9]$/;
export const isPreparationSlug = (value) => typeof value === 'string' && slugPattern.test(value);
const reserved = new Set([
  'admin',
  'account',
  'app',
  'www',
  'api',
  'demo',
  'docs',
  'private',
  'brand',
  'play',
  'mail',
  'portal',
  'assets',
  'status',
  'preview',
  'staging',
  'support',
  'auth',
  'billing',
  'login',
  'constructor',
  'prototype',
]);
export const PREPARATION_INPUTS = [
  { name: 'name', label: 'Business name', maxlength: 80 },
  { name: 'primary', label: 'Brand color in #rrggbb format', pattern: '#[0-9a-fA-F]{6}', maxlength: 7 },
  { name: 'headline', label: 'Signup headline', maxlength: 120 },
  {
    name: 'summary',
    label: 'Description (20–160 characters)',
    minlength: 20,
    maxlength: 160,
    multiline: true,
    rows: 3,
  },
];
export const PREPARATION_IDENTIFIERS = [
  { name: 'slug', label: 'Site key (2–24 lowercase letters, numbers or hyphens)', maxlength: 24 },
  { name: 'domain', label: 'Proposed domain without www', maxlength: 245 },
];

const profiles = Object.freeze({
  basic: Object.freeze(['marketing', 'projects']),
  editorial: Object.freeze(['marketing', 'projects', 'editorial', 'subscriptions', 'article-search']),
  commercial: Object.freeze(['marketing', 'projects', 'services', 'booking', 'billing', 'campaigns']),
});
const fieldNames = new Set([...PREPARATION_INPUTS, ...PREPARATION_IDENTIFIERS].map(({ name }) => name));
function check(ok, reason, status = 422) {
  if (!ok) throw new TenantRequestError(status, reason);
}
export function normalizePreparationFields(data) {
  const safe = {};
  for (const { name, maxlength } of [...PREPARATION_INPUTS, ...PREPARATION_IDENTIFIERS]) {
    const value = data?.[name];
    const text = typeof value === 'string' ? value.trim() : '';
    check(text && text.length <= maxlength && !/[<>\u0000-\u001f]/.test(text),
      'Complete every field with plain text within the stated limits.');
    safe[name] = text;
  }
  safe.domain = safe.domain.toLowerCase();
  return safe;
}

// Legacy T364361 uses basic and no extra candidate definitions. Rich profiles
// describe desired capability only; the existing approval route never receives
// this new profile or changes its persisted manifest format.
export function prepareTenantDraft(rawFields, { profile = 'basic', existingAdditions = [] } = {}) {
  const fields = normalizePreparationFields(rawFields);
  const { slug, domain, name, primary, headline, summary } = fields;
  check(typeof profile === 'string' && Object.hasOwn(profiles, profile), 'Choose a registered product profile.');
  check(isPreparationSlug(slug) && !reserved.has(slug) &&
    !Object.hasOwn(TENANT_EXPERIENCES, slug) && !resolveExperience(slug + '.greenput.com'),
    'Choose a unique site key outside the reserved platform names.');
  check(!reserved.has(domain.split('.')[0]) &&
    !Object.values(TENANT_EXPERIENCES).some((t) => domain === t.domain || domain.endsWith('.' + t.domain)),
    'Choose a separate business domain outside the portfolio.');
  const intent = { siteId: slug, domain, platformAlias: true, registration: 'owner-only', comingSoon: true, capabilities: [...profiles[profile]] };
  let tenant;
  try {
    tenant = createExperienceRegistry([intent])[slug];
  } catch {
    throw new TenantRequestError(422, 'Check the site key and domain. Omit protocols, paths and prefixes.');
  }
  try {
    check(Array.isArray(existingAdditions), 'Choose a valid candidate inventory.');
    buildFactoryInventory({ additions: [...existingAdditions, intent] });
  } catch {
    throw new TenantRequestError(409, 'Site key or domain conflicts with the reviewed inventory.');
  }
  const brand = { primary, mark: slug, description: summary };
  check(validateBrand(brand).length === 0, 'Check the six-digit brand color and description length.');
  const store = memoryTenantConfigStore();
  try {
    const result = provisionTenantBusiness(store, {
      tenantId: 1, slug, domain, name, brand, headline, idea: summary,
      signup: { enabled: true, doubleOptIn: { enabled: true } },
    });
    return { tenant, intent, manifest: result.manifest };
  } catch {
    throw new TenantRequestError(422, 'Review the business information and brand color. Use plain text only.');
  }
}

function plain(record, keys) {
  return record && typeof record === 'object' && Object.getPrototypeOf(record) === Object.prototype
    && Object.keys(record).every((key) => keys.has(key));
}
const revisionFields = new Set(['siteId', 'domain', 'revision', 'digest']);
const optionsFields = new Set(['profile', 'existingAdditions', 'previous']);
const digestShape = /^[0-9a-f]{64}$/;
function previousRevision(previous, tenant) {
  if (previous === null) return null;
  check(plain(previous, revisionFields) && previous.siteId === tenant.siteId && previous.domain === tenant.domain &&
    Number.isSafeInteger(previous.revision) && previous.revision > 0 &&
    previous.revision < Number.MAX_SAFE_INTEGER && typeof previous.digest === 'string' &&
    previous.digest.length === 64 && digestShape.test(previous.digest),
    'A prior revision reference must belong to this site.', 409);
  return { siteId: tenant.siteId, domain: tenant.domain, revision: previous.revision, digest: previous.digest };
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

// Exact, immutable proposal suitable for a future authenticated review adapter.
// Digest is a content reference, not proof of identity, review or ownership.
export async function proposeFactoryTenant(fields, options = {}) {
  check(plain(fields, fieldNames) && plain(options, optionsFields), 'Unknown preparation fields.');
  const { profile = 'basic', existingAdditions = [], previous = null } = options;
  const { tenant, intent, manifest } = prepareTenantDraft(fields, { profile, existingAdditions });
  const prior = previousRevision(previous, tenant);
  const payload = {
    schemaVersion: 1,
    siteId: tenant.siteId,
    revision: (prior?.revision ?? 0) + 1,
    previous: prior,
    profile,
    intent,
    manifest,
    canonicalHosts: [...tenant.routes].map(({ hostname, surface, publication, access, roles }) => ({
      hostname, surface, publication, access, roles: [...roles],
    })),
    identity: 'unmapped',
    readiness: { dns: 'unverified', tls: 'unverified', routes: 'unverified', bindings: 'unverified', providers: 'unverified' },
    activation: { publicLaunch: false, registration: false, delivery: false, providers: false },
  };
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
  const digest = [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return deepFreeze({
    ...payload,
    digest,
    review: { status: 'required', digest, revision: payload.revision, currentRevision: prior?.revision ?? 0 },
    rollbackProposal: prior
      ? { action: 'propose-prior-draft', previous: prior }
      : { action: 'discard-unactivated-proposal' },
  });
}