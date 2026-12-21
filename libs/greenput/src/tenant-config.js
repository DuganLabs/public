// GreenPut multi-tenant configuration store, legacy content adapter, and host router
// built strictly on top of @duganlabs/basenative (ADR 0008, ADR 0011, ADR 0012).
import {
  validateSiteManifest,
  renderSitePage,
  compileSiteManifest,
  emitBrandTokens,
} from '@duganlabs/basenative';

export const HOSTNAME_ROLES = Object.freeze([
  'public_apex',
  'public_www',
  'private_owner',
  'subdomain',
]);

const TENANT_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

const isPlainObject = (v) => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/**
 * Validate a GreenPut tenant site configuration record before publishing.
 * Returns { valid, errors }.
 */
export function validateTenantSiteConfig(config) {
  const errors = [];
  if (!isPlainObject(config)) {
    return { valid: false, errors: ['config must be a plain object'] };
  }
  if (typeof config.siteId !== 'string' || !TENANT_SLUG_RE.test(config.siteId)) {
    errors.push('siteId must be lowercase alphanumeric + hyphens (2-63 chars)');
  }
  if (typeof config.tenantSlug !== 'string' || !TENANT_SLUG_RE.test(config.tenantSlug)) {
    errors.push('tenantSlug must be lowercase alphanumeric + hyphens (2-63 chars)');
  }
  if (config.hostnames !== undefined) {
    if (!Array.isArray(config.hostnames)) {
      errors.push('hostnames must be an array');
    } else {
      config.hostnames.forEach((entry, idx) => {
        if (!isPlainObject(entry)) {
          errors.push(`hostnames[${idx}] must be a plain object`);
          return;
        }
        const host = typeof entry.hostname === 'string' ? entry.hostname.trim().toLowerCase() : '';
        if (!host || !HOSTNAME_RE.test(host)) {
          errors.push(`hostnames[${idx}].hostname must be a valid FQDN`);
        }
        if (!HOSTNAME_ROLES.includes(entry.role)) {
          errors.push(`hostnames[${idx}].role must be one of ${HOSTNAME_ROLES.join(', ')}`);
        }
      });
    }
  }
  const manifestResult = validateSiteManifest(config.manifest);
  if (!manifestResult.valid) {
    errors.push(...manifestResult.errors);
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Convert a legacy apps/<domain>/www/content.json object into a valid
 * schemaVersion: 1 BaseNative SiteManifest.
 */
export function contentToSiteManifest(content, siteId) {
  if (!isPlainObject(content)) {
    throw new Error('content must be a plain object');
  }
  const resolvedSiteId = String(siteId ?? content.source ?? content.brand?.mark ?? '').trim().toLowerCase();
  if (!TENANT_SLUG_RE.test(resolvedSiteId)) {
    throw new Error(`Invalid siteId: "${resolvedSiteId}"`);
  }

  const rawBrand = content.brand ?? {};
  const brand = {};
  if (rawBrand.primary !== undefined) brand.primary = rawBrand.primary;
  if (rawBrand.secondary !== undefined && rawBrand.secondary !== null) brand.secondary = rawBrand.secondary;
  if (rawBrand.ring !== undefined && rawBrand.ring !== null) brand.ring = rawBrand.ring;
  if (rawBrand.mark !== undefined) brand.mark = rawBrand.mark;
  if (rawBrand.description !== undefined) brand.description = rawBrand.description;
  if (rawBrand.og !== undefined) brand.og = rawBrand.og;

  const siteName = typeof content.name === 'string' && content.name.trim()
    ? content.name.trim()
    : resolvedSiteId;

  const landingSections = [
    {
      id: 'hero-1',
      type: 'hero',
      props: {
        headline: content.headline ?? siteName,
        ...(content.idea ? { subheadline: content.idea } : {}),
      },
    },
  ];

  if (Array.isArray(content.points) && content.points.length > 0) {
    landingSections.push({
      id: 'points-1',
      type: 'points-grid',
      props: {
        items: content.points.map((pt, idx) => ({
          number: idx + 1,
          title: pt?.title ?? '',
          body: pt?.body ?? pt?.description ?? '',
        })),
      },
    });
  }

  const submitLabel = typeof content.signup?.cta === 'string' && content.signup.cta.trim()
    ? content.signup.cta.trim()
    : (typeof content.cta === 'string' && content.cta.trim() ? content.cta.trim() : '');
  const emailPlaceholder = typeof content.placeholder === 'string' && content.placeholder.trim()
    ? content.placeholder.trim()
    : '';
  const signin = content.signup?.signin
    && typeof content.signup.signin === 'object'
    && typeof content.signup.signin.label === 'string'
    && content.signup.signin.label.trim()
    && typeof content.signup.signin.href === 'string'
    && content.signup.signin.href.trim()
    ? { label: content.signup.signin.label.trim(), href: content.signup.signin.href.trim() }
    : null;

  landingSections.push({
    id: 'signup-1',
    type: 'lead-capture-form',
    props: {
      mode: content.privateForm ? 'private-lead' : 'email-signup',
      doubleOptIn: Boolean(content.signup?.doubleOptIn?.enabled),
      ...(submitLabel ? { submitLabel } : {}),
      ...(emailPlaceholder ? { emailPlaceholder } : {}),
      ...(signin ? { signin } : {}),
    },
  });

  const manifest = {
    schemaVersion: 1,
    siteId: resolvedSiteId,
    siteName,
    brand,
    navigation: {
      header: [],
      footer: {
        legalLinks: ['/privacy', '/terms'],
        showPrivacySettings: true,
      },
    },
    pages: [
      {
        path: '/',
        template: 'LandingPage',
        meta: {
          title: siteName,
          ...(brand.description ? { description: brand.description } : {}),
          ...(content.noindex ? { noindex: true } : {}),
        },
        sections: landingSections,
      },
      {
        path: '/privacy',
        template: 'LegalProsePage',
        meta: {
          title: `Privacy Policy — ${siteName}`,
        },
        sections: [
          {
            id: 'privacy-doc',
            type: 'legal-document',
            props: {
              title: 'Privacy Policy',
              docKey: 'privacy',
            },
          },
        ],
      },
      {
        path: '/terms',
        template: 'LegalProsePage',
        meta: {
          title: `Terms of Service — ${siteName}`,
        },
        sections: [
          {
            id: 'terms-doc',
            type: 'legal-document',
            props: {
              title: 'Terms of Service',
              docKey: 'terms',
            },
          },
        ],
      },
    ],
  };

  return manifest;
}

/**
 * In-memory immutable versioned config store mirroring D1 tables
 * tenant_site_configs + tenant_hostnames (migration 0023).
 */
export function memoryTenantConfigStore(initial = []) {
  const versionsByTenant = new Map();
  const hostnamesMap = new Map();

  function publishVersion(tenantId, manifest, { slug } = {}) {
    const validation = validateSiteManifest(manifest);
    if (!validation.valid) {
      throw new Error(`Invalid SiteManifest: ${validation.errors.join('; ')}`);
    }
    const compiled = compileSiteManifest(manifest);
    const list = versionsByTenant.get(tenantId) ?? [];
    for (const item of list) {
      if (item.status === 'published') {
        item.status = 'archived';
      }
    }
    const version = list.length + 1;
    const clonedManifest = structuredClone(manifest);
    const record = {
      tenantId,
      slug: slug ?? clonedManifest.siteId,
      version,
      status: 'published',
      manifest: clonedManifest,
      etag: compiled.etag,
      compiled,
      publishedAt: new Date().toISOString(),
    };
    list.push(record);
    versionsByTenant.set(tenantId, list);
    return { ...record };
  }

  function rollbackVersion(tenantId, targetVersion) {
    const list = versionsByTenant.get(tenantId);
    if (!list || list.length === 0) {
      throw new Error(`Tenant not found: ${tenantId}`);
    }
    const target = list.find((item) => item.version === targetVersion);
    if (!target) {
      throw new Error(`Version ${targetVersion} not found for tenant ${tenantId}`);
    }
    for (const item of list) {
      item.status = item.version === targetVersion ? 'published' : 'archived';
    }
    target.publishedAt = new Date().toISOString();
    return { ...target };
  }

  function getActiveByTenant(tenantId) {
    const list = versionsByTenant.get(tenantId);
    if (!list) return null;
    const active = list.find((item) => item.status === 'published');
    return active ? { ...active } : null;
  }

  function getVersions(tenantId) {
    const list = versionsByTenant.get(tenantId);
    return list ? list.map((item) => ({ ...item })) : [];
  }

  function registerHostname({ hostname, tenantId, role, customDomainActive = false }) {
    const normalized = typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
    if (!normalized || !HOSTNAME_RE.test(normalized)) {
      throw new Error(`Invalid hostname: "${hostname}"`);
    }
    if (!HOSTNAME_ROLES.includes(role)) {
      throw new Error(`Invalid hostname role: "${role}"`);
    }
    if (tenantId === undefined || tenantId === null || tenantId === '') {
      throw new Error('tenantId is required');
    }
    const record = {
      hostname: normalized,
      tenantId,
      role,
      customDomainActive: Boolean(customDomainActive),
    };
    hostnamesMap.set(normalized, record);
    return { ...record };
  }

  function getActiveByHostname(hostname) {
    const normalized = typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
    const record = hostnamesMap.get(normalized);
    if (!record) return null;
    let canonicalOrigin = null;
    for (const entry of hostnamesMap.values()) {
      if (entry.tenantId === record.tenantId && entry.role === 'public_apex') {
        canonicalOrigin = `https://${entry.hostname}`;
        break;
      }
    }
    return {
      hostname: record.hostname,
      role: record.role,
      tenantId: record.tenantId,
      customDomainActive: record.customDomainActive,
      canonicalOrigin,
      config: getActiveByTenant(record.tenantId),
    };
  }

  for (const seed of Array.isArray(initial) ? initial : []) {
    if (seed?.tenantId !== undefined && seed?.manifest) {
      publishVersion(seed.tenantId, seed.manifest, { slug: seed.slug });
    }
    if (Array.isArray(seed?.hostnames)) {
      for (const h of seed.hostnames) {
        registerHostname({ ...h, tenantId: h.tenantId ?? seed.tenantId });
      }
    }
  }

  return {
    publishVersion,
    rollbackVersion,
    getActiveByTenant,
    getVersions,
    registerHostname,
    getActiveByHostname,
  };
}

/**
 * Multi-tenant Worker-compatible HTTP router backed by a tenant config store
 * and BaseNative's pure renderSitePage compiler.
 */
export function createMultiTenantRouter({ store, renderHooks = {} }) {
  return {
    async fetch(request, env = {}) {
      const url = new URL(request.url);
      const hostname = url.hostname.toLowerCase();
      const entry = store.getActiveByHostname(hostname);
      if (!entry || !entry.config) {
        return new Response('Not found', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }

      if (entry.role === 'subdomain' && entry.customDomainActive && entry.canonicalOrigin) {
        return new Response(null, {
          status: 301,
          headers: { location: `${entry.canonicalOrigin}${url.pathname}${url.search}` },
        });
      }

      const hooks = {
        leadFormAction: '/api/lead',
        turnstileSiteKey: env.TURNSTILE_SITEKEY ?? '',
        onPrivacySettingsHref: '/privacy#settings',
        ownerLoginHref: entry.role === 'private_owner' ? '/login' : undefined,
        legalDocs: [
          { label: 'Privacy', href: '/privacy' },
          { label: 'Terms', href: '/terms' },
        ],
        ...renderHooks,
      };

      const pathname = url.pathname || '/';
      let rendered;
      try {
        rendered = renderSitePage(entry.config.manifest, pathname, hooks);
      } catch {
        return new Response('Not found', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }

      const tenantHeader = entry.config.manifest.siteId;
      if (request.headers.get('if-none-match') === rendered.etag) {
        return new Response(null, {
          status: 304,
          headers: {
            etag: rendered.etag,
            'x-greenput-tenant': tenantHeader,
          },
        });
      }

      return new Response(rendered.html, {
        status: 200,
        headers: {
          ...rendered.headers,
          'content-type': 'text/html; charset=utf-8',
          etag: rendered.etag,
          'x-greenput-tenant': tenantHeader,
        },
      });
    },
  };
}

export { emitBrandTokens };
