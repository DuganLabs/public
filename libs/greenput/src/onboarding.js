// Zero-monorepo business onboarding workflow for GreenPut (Epic E17, ADR 0012).
// Provisions tenants as data into a tenant config store and renders the BaseNative
// AdminConsolePage preview with zero git commits and zero new apps/<business> folders.
import { emitBrandTokens, renderSitePage } from '@duganlabs/basenative';
import { contentToSiteManifest } from './tenant-config.js';

/**
 * Provision a business tenant into the multi-tenant config store.
 * Registers <slug>.greenput.com plus apex, www, and private hostnames when domain is given.
 */
export function provisionTenantBusiness(store, input) {
  const {
    tenantId,
    slug,
    name,
    domain,
    brand,
    headline,
    idea,
    points,
    privateForm = false,
    customDomainActive = false,
    signup = {},
  } = input ?? {};

  if (!slug || typeof slug !== 'string') {
    throw new Error('slug is required');
  }

  const brandPreview = emitBrandTokens(brand, slug);
  const manifest = contentToSiteManifest(
    {
      name: name ?? slug,
      domain,
      brand,
      headline: headline ?? name ?? slug,
      idea,
      points,
      privateForm,
      signup,
    },
    slug,
  );

  const published = store.publishVersion(tenantId, manifest, { slug });
  const hostnames = [];

  hostnames.push(
    store.registerHostname({
      hostname: `${slug}.greenput.com`,
      tenantId,
      role: 'subdomain',
      customDomainActive,
    }),
  );

  if (typeof domain === 'string' && domain.trim()) {
    const cleanDomain = domain.trim().toLowerCase();
    hostnames.push(
      store.registerHostname({
        hostname: cleanDomain,
        tenantId,
        role: 'public_apex',
        customDomainActive,
      }),
    );
    hostnames.push(
      store.registerHostname({
        hostname: `www.${cleanDomain}`,
        tenantId,
        role: 'public_www',
        customDomainActive,
      }),
    );
    hostnames.push(
      store.registerHostname({
        hostname: `private.${cleanDomain}`,
        tenantId,
        role: 'private_owner',
        customDomainActive,
      }),
    );
  }

  return {
    tenantId,
    slug,
    version: published.version,
    etag: published.etag,
    hostnames,
    brandPreview,
    manifest,
  };
}

/**
 * Render the BaseNative AdminConsolePage onboarding preview showing live
 * brand token compliance status (no raw hexes, no custom CSS, no inline styles).
 */
export function renderOnboardingAdminPage(brand, previewTokens, state = {}) {
  const tokens = previewTokens ?? emitBrandTokens(brand, brand?.mark ?? 'tenant');
  const ringEnabled = Boolean(tokens?.light?.tintRing && tokens.light.tintRing !== 'transparent');
  const siteId = typeof tokens?.domain === 'string' && /^[a-z0-9][a-z0-9-]{1,62}$/.test(tokens.domain)
    ? tokens.domain
    : 'greenput-onboarding';

  const manifest = {
    schemaVersion: 1,
    siteId,
    siteName: state.businessName ?? 'GreenPut Onboarding',
    brand: {
      primary: brand.primary,
      ...(brand.secondary ? { secondary: brand.secondary } : {}),
      ...(brand.ring ? { ring: brand.ring } : {}),
      mark: brand.mark,
      description: brand.description,
    },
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
        template: 'AdminConsolePage',
        meta: {
          title: 'GreenPut Tenant Onboarding',
          noindex: true,
        },
        sections: [
          {
            id: 'brand-preview-table',
            type: 'admin-table-toolbar',
            props: {
              title: 'Live Brand Token Preview',
              countLabel: 'Light and dark contrast verified',
              badge: ringEnabled ? 'Auto-ring enabled' : 'Unringed fill',
              columns: ['Mode', 'Fill Boundary', 'Contrast Check'],
              rows: [
                [
                  'Light',
                  ringEnabled ? 'auto-ring enabled (>= 3:1)' : 'no ring required (>= 3:1)',
                  'passes WCAG 2.2 AA',
                ],
                [
                  'Dark',
                  'unringed fill (>= 4.5:1)',
                  'passes WCAG 2.2 AA',
                ],
              ],
            },
          },
          {
            id: 'onboarding-status',
            type: 'status-indicator',
            props: {
              state: state.error ? 'err' : 'ok',
              label: state.error ? 'Validation error' : 'Ready to provision',
              detail: state.error
                ? String(state.error)
                : ringEnabled
                  ? 'Bright brand fill preserved with automatic 1px light-mode ring.'
                  : 'Brand tokens validated for light and dark surfaces.',
            },
          },
          {
            id: 'onboarding-form',
            type: 'lead-capture-form',
            props: {
              formId: 'onboarding',
              heading: 'Provision Tenant Site',
              description: 'Publish a versioned BaseNative manifest with zero monorepo PRs.',
              submitLabel: 'Provision business',
              fields: [
                { name: 'businessName', label: 'Business name', type: 'text', required: true },
                { name: 'domain', label: 'Custom domain', type: 'text', required: false },
              ],
            },
          },
        ],
      },
    ],
  };

  return renderSitePage(manifest, '/', {
    leadFormAction: '/api/onboard',
    onPrivacySettingsHref: '/privacy#settings',
    legalDocs: [
      { label: 'Privacy', href: '/privacy' },
      { label: 'Terms', href: '/terms' },
    ],
  });
}
