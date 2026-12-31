// Root-workspace multi-tenant Cloudflare Worker serving GreenPut tenants from D1
// tenant_site_configs + tenant_hostnames (migration 0023) via the BaseNative
// declarative builder (ADR 0008, ADR 0011, ADR 0012).
//
// Zero custom HTML/CSS outside BaseNative; zero secrets; zero Node-only builtins.
import deployment from '../deploy.json' with { type: 'json' };
import { pendingBusinessAccess } from './pendingbusiness-access.js';
import { fontResponse } from './font-response.js';
import { preparationRoute } from '@duganlabs/greenput/preparation';
import { registrationRoute, isT4bsRoute, roleReviewRequest, accountStatusRequest, readerRequest } from './registration-routes.js';
import { ownerPublishingLink } from '@duganlabs/greenput';
import { privateApplication } from './private-application.js';
import { projectInquiryPage, projectInquiryLink } from './project-inquiries.js';
import { householdProjects } from './household-projects.js';
import { engineeringRoute } from './engineering.js';
import { studioRoute } from './studio-routes.js';
import { publicationRoute, preview } from './publication.js';
import { publicationAuthority, releasePolicy } from './publication-access.js';
import { workspaceSites } from './workspace-sites.js';
import { publicInformationPage, isBlogPost } from '@duganlabs/greenput/publishing';
import { releasedInformation } from './information-pages.js';
import { authorizeSiteOwner, describeSites } from './site-directory.js';
import { articleCollections, collectionManifest, editorialRecord, editorialFeed, isEditorialSite, articleView, publicationChannels } from '@duganlabs/greenput/editorial-collections';
import { createExperienceRegistry, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { publicArchive } from './archive.js';
import { householdPublic, householdComingSoon } from './household-public.js';
import { documentationHost } from './documentation-host.js';
import { matchShowcase, photoResponse, waitlistManifest } from './showcase.js';
import { greenputContact, requestNotice } from './public-contact.js';
import {
  renderPublicPreview,
  renderSitePage,
  validateSiteManifest,
} from '@duganlabs/basenative';
import { baseSecurityHeaders, htmlHeaders, json } from '@duganlabs/basenative/headers';
import { BRAND_FAVICON_ALIASES, COMING_SOON_FAVICON, BASENATIVE_FAVICON, hasMark, faviconSvg, greenputIconPath } from '@duganlabs/basenative/logo';
import { favicon, faviconIco } from '@duganlabs/basenative/site';
import { withBrand } from '@duganlabs/basenative/brand';
import { requireOwner } from '@duganlabs/basenative/auth/access';
import { PRIVATE_FORM_PATH } from '@duganlabs/basenative/auth/gate';
import { createPasskeyAuth } from '@duganlabs/basenative/auth/passkeys';
import { buildOwnerSessionCookie } from '@duganlabs/basenative/auth/webauthn';
import { ownerSetup, hub, OWNER_PATHS, publishedNotice, ERRORS } from '@duganlabs/basenative/render';
import {
  CONSENT_VERSION,
  consentTexts,
} from '@duganlabs/greenput/consent';
import { leadsPasskeyStore } from '@duganlabs/greenput/leads-store';
import { submitLead, leadRoutes, ownerRoutes, hubStats } from '@duganlabs/greenput/site';
import { envMailer } from '@duganlabs/greenput/mailer';
import { preferencesRoute } from '@duganlabs/greenput/preferences';
import {
  resolveCmpConfig,
  cmpRoutes,
} from '@duganlabs/greenput/cmp';
import {
  injectLoaderIntoResponse,
  resolveLoaderConfig,
} from '@duganlabs/greenput/loader';
import { tenantExperience } from '@duganlabs/greenput/experiences';
import { TURNSTILE_WIDGETS, sitekeyAllows } from '@duganlabs/greenput/signup';
import {
  OWNER_MOUNTS,
  portfolioContent,
  siteIcon,
  handleGreenputPublicPlatformRoutes,
  handleInternalProbe,
  handlePrivateHost,
} from './private-hosts.js';

const PRIVATE_AUTH_PATHS = new Set(['/app', '/lead-form', '/leads', '/leads.csv']);
const previewOrigin = new URL(deployment.stages.staging.url).origin;
const workersHost = /\.workers\.dev\.?$/;
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function normalizeHostname(raw) {
  const host = String(raw ?? '').trim().toLowerCase().replace(/\.$/, '');
  return HOSTNAME_RE.test(host) ? host : '';
}

function isPrivateRole(entry, hostname) {
  return entry?.role === 'private_owner' || hostname.startsWith('private.');
}

function baseDomainFromEntry(entry, hostname) {
  if (entry?.canonicalOrigin) {
    try {
      return new URL(entry.canonicalOrigin).hostname.toLowerCase();
    } catch {
      // fall through to hostname stripping
    }
  }
  return hostname.replace(/^(?:www|private)\./, '');
}

/**
 * Derive the minimal tenant descriptor expected by @duganlabs/greenput's
 * submitLead() helper from a validated SiteManifest and resolved host entry.
 */
export function manifestToTenantDescriptor(manifest, entry, hostname) {
  const domain = baseDomainFromEntry(entry, hostname);
  const landing = Array.isArray(manifest?.pages)
    ? manifest.pages.find((p) => p.path === '/')
    : null;
  const leadSection = Array.isArray(landing?.sections)
    ? landing.sections.find((s) => s.type === 'lead-capture-form')
    : null;
  const privateForm = leadSection?.props?.mode === 'private-lead';
  const doubleOptIn = Boolean(leadSection?.props?.doubleOptIn);
  const siteName = manifest.siteName ?? manifest.brand?.name ?? manifest.siteId;

  const descriptor = {
    name: siteName,
    domain,
    source: manifest.siteId,
    brand: manifest.brand,
    privateForm,
    consentVersion: CONSENT_VERSION,
    signup: {
      enabled: true,
      ...(doubleOptIn ? { doubleOptIn: { enabled: true } } : {}),
    },
  };
  descriptor.consentText = consentTexts(descriptor);
  return descriptor;
}

/**
 * Build a minimal neutral BaseNative manifest for error / auth utility pages.
 */
function fallbackBrand(manifest, fallbackName = 'GreenPut') {
  if (manifest?.brand && typeof manifest.brand.primary === 'string') {
    return manifest.brand;
  }
  return {
    primary: '#0b6b45',
    mark: 'greenput',
    description: `${fallbackName} tenant site powered by GreenPut.`,
  };
}

function renderNotFoundHtml({ manifest = null, siteName = 'GreenPut', title = 'Page not found', message = 'We could not find a site or page at this address.', recovery } = {}) {
  const errorManifest = {
    schemaVersion: 1,
    siteId: manifest?.siteId ?? 'greenput-not-found',
    siteName,
    brand: fallbackBrand(manifest, siteName),
    navigation: {
      header: [],
      footer: [
        { label: 'Privacy', href: '/privacy' },
        { label: 'Terms', href: '/terms' },
      ],
    },
    pages: [
      {
        path: '/404',
        template: 'LandingPage',
        meta: { title, noindex: true },
        sections: [
          {
            id: 'not-found-hero',
            type: 'hero',
            props: {
              eyebrow: '404',
              headline: title,
              subheadline: message,
              primaryCta: recovery ?? { label: 'Back to home', href: '/' },
              solo: true,
            },
          },
        ],
      },
    ],
  };
  return renderSitePage(errorManifest, '/404', {
    legalDocs: [
      { label: 'Privacy', href: '/privacy' },
      { label: 'Terms', href: '/terms' },
    ],
  });
}

function renderPasskeyLoginHtml({ manifest, siteName, backHref = '/', siteIcons = false }) {
  const loginManifest = {
    schemaVersion: 1,
    siteId: manifest.siteId,
    siteName,
    brand: fallbackBrand(manifest, siteName),
    navigation: { header: [], footer: [] },
    pages: [
      {
        path: '/login',
        template: 'PasskeyAuthPage',
        meta: {
          title: `Owner sign in — ${siteName}`,
          noindex: true,
        },
        sections: [
          {
            id: 'owner-login-card',
            type: 'passkey-auth-card',
            props: {
              title: 'Owner sign in',
              description: `Sign in with your passkey to manage ${siteName}.`,
              buttonLabel: 'Sign in with passkey',
              backHref,
              backLabel: 'Back to site',
            },
          },
        ],
      },
    ],
  };
  return renderSitePage(loginManifest, '/login', {
    legalDocs: [], siteIcons, siteIconMode: 'brand',
  });
}

/**
 * Attach a CSP nonce to the single <style> block emitted by BaseNative's builder
 * so strict style-src 'nonce-...' headers and GreenPut's Consent Mode v2 / CMP
 * loader both operate cleanly.
 */
function withStyleNonce(renderedHtml, nonce) {
  return renderedHtml.replace('<style>', `<style nonce="${nonce}">`);
}

function htmlResponse(rendered, nonce, { status = 200, allowTurnstile = false, allowFonts = false, allowScript = false, cacheControl = 'public, max-age=60', tenantId = '', etag = '', head = false } = {}) {
  const body = withStyleNonce(rendered.html, nonce)
    .replace('<script type="application/ld+json">', '<script type="application/ld+json" nonce="' + nonce + '">')
    .replace('<script data-bn="signup">', '<script data-bn="signup" nonce="' + nonce + '">')
    .replace('<script data-bn="list-filter" nonce="BN_DIRECTORY_NONCE">', '<script data-bn="list-filter" nonce="' + nonce + '">')
    .replace('<script nonce="BN_DIRECTORY_NONCE" data-bn-picker-runtime>', '<script nonce="' + nonce + '" data-bn-picker-runtime>');
  const extra = {
    'cache-control': cacheControl,
    ...(tenantId ? { 'x-greenput-tenant': tenantId } : {}),
    ...(etag ? { etag } : {}),
  };
  return new Response(head ? null : body, {
    status,
    headers: htmlHeaders(nonce, { allowTurnstile, allowFonts, allowScript, extra }),
  });
}

function newNonce() {
  return crypto.randomUUID().replace(/-/g, '');
}

/**
 * D1 config store adapter matching services/leads/migrations/0023_tenant_site_configs.sql
 * joined with tenants (migration 0004).
 */
export function createD1TenantConfigStore(db) {
  return {
    async getActiveByHostname(rawHostname) {
      const hostname = normalizeHostname(rawHostname);
      if (!hostname || !db || typeof db.prepare !== 'function') return null;

      const row = await db
        .prepare(
          `SELECT
             th.hostname,
             th.tenant_id,
             th.role,
             th.ssl_status,
             t.*,
             t.name AS tenant_name,
             t.domain AS tenant_domain,
             cfg.version,
             cfg.status,
             cfg.schema_version,
             cfg.manifest_json,
             cfg.manifest_sha256,
             cfg.published_at,
             apex.hostname AS apex_hostname,
             apex.ssl_status AS apex_ssl_status
           FROM tenant_hostnames th
           JOIN tenants t ON t.id = th.tenant_id
           JOIN tenant_site_configs cfg
             ON cfg.tenant_id = th.tenant_id AND cfg.status = 'published'
           LEFT JOIN tenant_hostnames apex
             ON apex.tenant_id = th.tenant_id AND apex.role = 'public_apex'
           WHERE th.hostname = ?
             AND 1 = (SELECT COUNT(*) FROM tenant_site_configs active
               WHERE active.tenant_id=t.id AND active.status='published')
           ORDER BY cfg.version DESC
           LIMIT 1`,
        )
        .bind(hostname)
        .first();

      if (!row || !row.manifest_json || (row.site_private && row.role !== 'private_owner')) return null;
      if (row.site_managed && row.role !== 'private_owner') {
        if (row.ssl_status !== 'active' || row.version !== (row.coming_soon ? row.signup_version : row.marketing_version)) return null;
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.manifest_json));
        if (Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('') !== row.manifest_sha256) return null;
      }

      let manifest;
      try {
        manifest = JSON.parse(row.manifest_json);
      } catch {
        return null;
      }
      const validation = validateSiteManifest(manifest);
      if (!validation.valid || manifest.siteId !== row.slug) return null;

      const apexHost = row.apex_hostname ? normalizeHostname(row.apex_hostname) : (row.tenant_domain ? normalizeHostname(row.tenant_domain) : '');
      const canonicalOrigin = apexHost ? `https://${apexHost}` : null;
      const customDomainActive = row.apex_ssl_status === 'active' || (row.role !== 'subdomain' && row.ssl_status === 'active');

      return {
        hostname: row.hostname,
        role: row.role,
        tenantId: row.tenant_id,
        slug: row.slug,
        customDomainActive,
        canonicalOrigin,
        config: {
          tenantId: row.tenant_id,
          slug: row.slug,
          version: row.version,
          ...(row.site_managed ? { managed:true, comingSoon:!!row.coming_soon } : {}),
          status: row.status,
          schemaVersion: row.schema_version,
          manifest,
          etag: row.manifest_sha256 ? `"${String(row.manifest_sha256).slice(0, 16)}"` : null,
          publishedAt: row.published_at ?? null,
        },
      };
    },
  };
}

/**
 * Service-binding adapter for resolving tenant configs via env.LEADS when the
 * Worker does not bind dl-leads D1 directly.
 */
export function createLeadsBindingConfigStore(leadsBinding) {
  return {
    async getActiveByHostname(rawHostname) {
      const hostname = normalizeHostname(rawHostname);
      if (!hostname || !leadsBinding || typeof leadsBinding.fetch !== 'function') return null;

      const res = await leadsBinding
        .fetch(`https://leads.internal/tenant-config?${new URLSearchParams({ hostname })}`)
        .catch(() => null);
      if (!res || !res.ok) return null;

      const data = await res.json().catch(() => null);
      const manifest = data?.config?.manifest ?? data?.manifest;
      if (!manifest) return null;

      const validation = validateSiteManifest(manifest);
      if (!validation.valid) return null;

      return {
        hostname: data.hostname ?? hostname,
        role: data.role ?? 'public_apex',
        tenantId: data.tenantId ?? data.tenant_id ?? null,
        slug: data.slug ?? manifest.siteId,
        customDomainActive: Boolean(data.customDomainActive),
        canonicalOrigin: data.canonicalOrigin ?? null,
        config: {
          version: data.config?.version ?? data.version ?? 1,
          status: data.config?.status ?? 'published',
          manifest,
          etag: data.config?.etag ?? null,
        },
      };
    },
  };
}

function resolveStore(injectedStore, env) {
  if (injectedStore && typeof injectedStore.getActiveByHostname === 'function') {
    return injectedStore;
  }
  if (env?.DB && typeof env.DB.prepare === 'function') {
    return createD1TenantConfigStore(env.DB);
  }
  if (env?.LEADS && typeof env.LEADS.fetch === 'function') {
    return createLeadsBindingConfigStore(env.LEADS);
  }
  return null;
}

/**
 * Normalize the BaseNative builder's consent checkbox value ("1") to the "yes"
 * flag expected by @duganlabs/greenput's submitLead(), without ever forging an
 * unchecked consent box.
 */
async function normalizeLeadRequest(request, waitlistOnly = false) {
  const ct = request.headers.get('content-type') ?? '';
  if (!ct.includes('application/x-www-form-urlencoded') && !ct.includes('multipart/form-data')) {
    return request;
  }
  const form = await request.clone().formData().catch(() => null);
  if (!form) return request;
  if (!waitlistOnly && form.get('consent') !== '1') return request;

  const normalized = new FormData();
  for (const [k, v] of form.entries()) {
    if (waitlistOnly && !['email', 'consent', 'cf-turnstile-response'].includes(k)) continue;
    normalized.append(k, k === 'consent' && v === '1' ? 'yes' : v);
  }
  const headers = new Headers(request.headers);
  headers.delete('content-type');
  headers.delete('content-length');
  return new Request(request.url, {
    method: request.method,
    headers,
    body: normalized,
  });
}

function requiresOwnerAuth(pathname) {
  if (PRIVATE_AUTH_PATHS.has(pathname)) return true;
  return pathname.startsWith('/app/');
}

/**
 * Pick the live Turnstile sitekey matching the requested domain across the two
 * production widgets (Wave 1 vs Wave 2). Leaves staging/custom/empty keys untouched.
 */
export function resolveTurnstileSiteKey(domain, env = {}) {
  const configured = String(env?.TURNSTILE_SITE_KEY ?? env?.TURNSTILE_SITEKEY ?? '');
  if (!configured || env?.ALLOW_PREVIEW_HOST === 'true') return configured;
  if (!Object.prototype.hasOwnProperty.call(TURNSTILE_WIDGETS, configured)) return configured;
  const host = normalizeHostname(domain);
  if (!host || sitekeyAllows(configured, host)) return configured;
  const match = Object.keys(TURNSTILE_WIDGETS).find((k) => sitekeyAllows(k, host));
  return match ?? configured;
}

function apexRedirectTarget(siteId, domain, pathname, search) {
  const mount = OWNER_MOUNTS[siteId] ?? '';
  if (!mount) return `https://private.${domain}${pathname}${search}`;
  const table = {
    '/app': mount,
    '/app/leads': `${mount}/leads`,
    '/app/leads.csv': `${mount}/leads.csv`,
    '/login': `${mount}/login`,
    '/owner-setup': `${mount}/owner-setup`,
    '/logout': `${mount}/logout`,
  };
  const dest = table[pathname] ?? (pathname.startsWith('/app/') ? mount : `${mount}${pathname}`);
  return `https://private.${domain}${dest}${search}`;
}

// Dispatch preview requests before login, private upstreams, redirects, or
// loader injection. An absent staging database cannot fall back to LEADS.
async function publicPreview(url, method, env, injectedStore) {
  const head = method === 'HEAD';
  const deny = status => new Response(null, { status, headers: {
    ...baseSecurityHeaders(), 'cache-control': 'no-store', 'x-robots-tag': 'noindex',
  } });
  if (url.origin !== previewOrigin) return deny(workersHost.test(url.hostname) ? 404 : 403);
  if ((!head && method !== 'GET') || env.ALLOW_PREVIEW_HOST !== 'true') return deny(403);
  if (url.pathname === '/healthz' && !url.search) {
    const response = json({ ok: true, service: 'tenant-site' });
    return head ? new Response(null, { headers: response.headers }) : response;
  }
  if (!['/', '/privacy', '/terms'].includes(url.pathname)) return deny(404);
  const hosts = url.searchParams.getAll('host');
  if (hosts.length > 1 || url.searchParams.size !== hosts.length) return deny(403);
  const hostname = normalizeHostname(hosts[0] ?? env.DEFAULT_PREVIEW_HOST);
  if (!hostname || hostname.startsWith('private.') || hostname.endsWith('.internal')) return deny(403);
  const store = injectedStore ?? (env.DB?.prepare ? createD1TenantConfigStore(env.DB) : null);
  if (!store) return deny(503);
  try {
    const entry = await store.getActiveByHostname(hostname);
    if (!entry?.config?.manifest || entry.hostname !== hostname ||
        entry.config.status !== 'published' || entry.config.slug !== entry.config.manifest.siteId ||
        !['public_apex', 'public_www', 'subdomain'].includes(entry.role)) return deny(404);
    if (entry.config.manifest.siteId === 'theduganhouse') {
      const mode = await householdComingSoon(entry, injectedStore ? null : env.DB);
      if (mode !== true) return deny(mode === false ? 403 : 503);
    }
    const rendered = renderPublicPreview(entry.config.manifest, url.pathname);
    if (!rendered) return deny(404);
    const nonce = newNonce();
    const headers = htmlHeaders(nonce, { extra: {
      'cache-control': 'no-store, no-transform',
      'x-greenput-tenant': entry.config.manifest.siteId,
      'x-robots-tag': 'noindex',
      'content-security-policy': "default-src 'none'; style-src 'nonce-" + nonce +
        "'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; sandbox",
    } });
    return new Response(head ? null : withStyleNonce(rendered.html, nonce), { headers });
  } catch {
    return deny(503);
  }
}

/**
 * Create the multi-tenant GreenPut site Worker.
 * Dependencies are injectable for deterministic testing without network or D1.
 */
export function createTenantSiteWorker({
  store: injectedStore = null,
  renderHooks = {},
  eventPolicyInputs, // trusted construction-time override for reviewed calendar policy
  authorizePublishing, // trusted identity and CMS entitlement adapter
  cmp: cmpOption = { enabled: true },
  mailer,
  enablePrivateApps = !injectedStore,
} = {}) {
  const registry = eventPolicyInputs === undefined ? undefined : createExperienceRegistry(eventPolicyInputs);
  const cmpConfig = resolveCmpConfig(cmpOption ?? { enabled: true });
  const loaderContent = { loader: cmpOption?.loader };
  const gtmOptIn = resolveLoaderConfig(loaderContent, cmpOption).gtm.enabled;
  const auth = createPasskeyAuth({
    passkeyStore: (e) => (e?.LEADS?.fetch ? leadsPasskeyStore(e.LEADS) : null),
    storeLabel: 'LEADS (service binding)',
  });

  return {
    async fetch(request, env = {}, ctx) {
      const url = new URL(request.url);
      // Production has no workers.dev route. Never let a missing or malformed
      // preview flag turn a Workers hostname into an ordinary tenant request.
      if (env.ALLOW_PREVIEW_HOST === 'true' || workersHost.test(url.hostname)) {
        return publicPreview(url, request.method, env, injectedStore);
      }
      if (enablePrivateApps) {
        const probeRes = handleInternalProbe(request, env);
        if (probeRes) return probeRes;
      }

      const pathname = url.pathname || '/';
      const method = request.method.toUpperCase();
      const isRead = method === 'GET' || method === 'HEAD';

      if (pathname === '/healthz') {
        return json({ ok: true, service: 'tenant-site' });
      }

      if (
        url.protocol === 'http:' &&
        !url.hostname.endsWith('.internal') &&
        url.hostname !== 'localhost' &&
        url.hostname !== '127.0.0.1' &&
        url.hostname !== '[::1]'
      ) {
        const httpsUrl = new URL(url.toString());
        httpsUrl.protocol = 'https:';
        return new Response(null, {
          status: isRead ? 301 : 308,
          headers: {
            location: httpsUrl.toString(),
            ...baseSecurityHeaders(),
          },
        });
      }

      const documentation = await documentationHost(request, env);
      if (documentation) return documentation;

      const hostname = normalizeHostname(url.hostname);
      const store = resolveStore(injectedStore, env);
      const scopedPublisher = authorizePublishing ?? (env.SITE_GRANTS ? authorizeSiteOwner : undefined);
      const authorize = entry => publicationAuthority(request, env, entry, {
        authorizePublishing: scopedPublisher,
        legacyHost: portfolioContent,
      });
      const editorFor = async tenant => {
        if (!scopedPublisher && !releasePolicy(env, tenant.siteId).configured) return null;
        try {
          const host = 'private.' + tenant.domain;
          const entry = await store.getActiveByHostname(host);
          if (entry?.hostname !== host || entry.slug !== tenant.siteId || !(await authorize(entry))) return null;
          return 'https://' + host + (OWNER_MOUNTS[tenant.siteId] ?? '') + '/publish';
        } catch {
          return null;
        }
      };
      if (enablePrivateApps && url.hostname === 'app.pendingbusiness.com') {
        return pendingBusinessAccess(request, env, { store, auth, nonce: newNonce() });
      }
      if (enablePrivateApps && (pathname.startsWith('/api/registration/') || pathname.startsWith('/api/session/') || isT4bsRoute(url) || roleReviewRequest(url, env) || accountStatusRequest(url, env) || readerRequest(url))) {
        const registration = await registrationRoute(request, env, { store });
        if (registration) return registration;
      }
      if (enablePrivateApps && (hostname?.startsWith('admin.') || hostname === 'app.theduganhouse.com' || hostname === 'account.hipowerinc.com')) {
        const scoped = {store, auth, nonce:newNonce(), editorFor};
        const response = await privateApplication(request, env, { ...scoped, adapters: { household: householdProjects } });
        if (response) return response;
        if (hostname.startsWith('admin.')) {
          const tools = pathname === '/projects' ? await engineeringRoute(request, env, scoped)
            : await studioRoute(request, env, scoped);
          if (tools) return tools;
        }
      }
      if (enablePrivateApps && (
        (hostname === 'admin.greenput.com' && (pathname === '/provision' || pathname.startsWith('/provision/'))) ||
        (hostname === 'private.greenput.com' && pathname.startsWith('/preview/provision/'))
      )) return preparationRoute(request, env, { store, preview, nonce: newNonce() });
      const entry = hostname && store ? await store.getActiveByHostname(hostname) : null;

      if (!entry || !entry.config?.manifest) {
        const nonce = newNonce();
        const notFound = renderNotFoundHtml({
          title: 'Site not found',
          message: 'We could not find a site at this address.',
        });
        return htmlResponse(notFound, nonce, {
          status: 404,
          cacheControl: 'no-store',
        });
      }

      const manifest = entry.config.manifest;
      const siteId = manifest.siteId;
      const siteName = manifest.siteName ?? manifest.brand?.name ?? siteId;
      const ownerHost = isPrivateRole(entry, hostname);

      if (siteId === 'theduganhouse' && !ownerHost) {
        const surface = entry.role === 'public_apex' ? 'apex' : entry.role === 'public_www' ? 'www' :
          entry.role === 'subdomain' ? 'alias' : 'unknown';
        try {
          const household = await householdPublic(request, env, {
            entry, surface, db: injectedStore ? null : env.DB, nonce: newNonce(),
          });
          if (household) return household;
        } catch {
          return new Response(null, { status: 503, headers: {
            ...baseSecurityHeaders(), 'cache-control': 'no-store', 'x-robots-tag': 'noindex',
          } });
        }
      }

      // Canonical 301 redirect from www.<domain> to apex domain in production.
      if (entry.role === 'public_www' && entry.canonicalOrigin && isRead) {
        const target = new URL(`${pathname}${url.search}`, entry.canonicalOrigin);
        return new Response(null, {
          status: 301,
          headers: {
            location: target.toString(),
            'x-greenput-tenant': siteId,
            ...baseSecurityHeaders(),
          },
        });
      }

      // Canonical 301 redirect from <slug>.greenput.com once custom apex is active.
      if (entry.role === 'subdomain' && entry.customDomainActive && entry.canonicalOrigin && isRead) {
        const target = new URL(`${pathname}${url.search}`, entry.canonicalOrigin);
        return new Response(null, {
          status: 301,
          headers: {
            location: target.toString(),
            'x-greenput-tenant': siteId,
            ...baseSecurityHeaders(),
          },
        });
      }

      const publicGlass = !ownerHost && entry.role === 'public_apex';
      const portfolio = publicGlass && portfolioContent(siteId, hostname);
      const campaign = publicGlass && matchShowcase(siteId, hostname);
      if (campaign && pathname.startsWith('/_bn/media/')) return photoResponse(request, campaign.photos);
      if (publicGlass && pathname.startsWith('/_bn/fonts/')) {
        const font = fontResponse(request);
        if (font) return font;
      }

      const tenantDescriptor = manifestToTenantDescriptor(manifest, entry, hostname);
      if (portfolio) tenantDescriptor.registration = tenantExperience(siteId)?.registration ?? 'owner-only';
      const turnstileSiteKey = resolveTurnstileSiteKey(tenantDescriptor.domain, env);
      const nonce = newNonce();
      const inquiryContext = { entry, manifest, tenant: tenantExperience(siteId), turnstileSiteKey, nonce };
      if (siteId === 'warrendugan' && !ownerHost && entry.role === 'public_apex' && (pathname === '/inquiries' || pathname.startsWith('/inquiries/'))) {
        return projectInquiryPage(request, env, inquiryContext);
      }
      const homePage = Array.isArray(manifest.pages) ? manifest.pages.find((p) => p.path === '/') : null;
      const isNoindex = Boolean(homePage?.meta?.noindex);
      const activeMailer = mailer ?? envMailer(env, siteName);
      const pageFn = (htmlBody, status = 200, opts = {}) =>
        new Response(String(htmlBody), {
          status,
          headers: htmlHeaders(nonce, {
            allowTurnstile: Boolean(opts.allowTurnstile),
            allowScript: Boolean(opts.allowScript),
            allowFonts: Boolean(opts.allowFonts),
            extra: {
              'cache-control': opts.cache ?? 'no-store',
              'x-greenput-tenant': siteId,
            },
          }),
        });

      // Only a registered canonical apex/private identity may select bundled
      // public artwork. Independent tenant and alias fallback routes are unchanged.
      const iconContent = portfolioContent(siteId, tenantDescriptor.domain);
      const canonicalIconIdentity = manifest.brand?.mark === siteId
        && Boolean(iconContent)
        && ((entry.role === 'public_apex' && hostname === tenantDescriptor.domain) ||
          (entry.role === 'private_owner' && hostname === `private.${tenantDescriptor.domain}`));
      const mount = ownerHost ? OWNER_MOUNTS[siteId] ?? '' : '';
      const branded = withBrand({
        ...tenantDescriptor, name: siteName, brand: manifest.brand,
        siteIconMode: canonicalIconIdentity ? 'brand' : 'fallback', siteIconPrefix: mount,
      });
      const release = releasePolicy(env, siteId);
      const experience = tenantExperience(siteId);
      const comingSoonIcon = canonicalIconIdentity && portfolio && homePage?.template === 'LandingPage'
        && experience?.comingSoon && experience.registration !== 'open' && entry.config.comingSoon !== false
        && !(release.configured && release.launch);
      const mountedIconPath = mount && pathname.startsWith(mount + '/') ? pathname.slice(mount.length) : pathname;
      const baseNativeAlias = Object.values(BASENATIVE_FAVICON).includes(pathname);
      const lockAsset = pathname === BASENATIVE_FAVICON.lock || Object.values(COMING_SOON_FAVICON).includes(pathname);
      const brandedAlias = Object.hasOwn(BRAND_FAVICON_ALIASES, mountedIconPath);
      if ((lockAsset || brandedAlias || baseNativeAlias) && (!isRead || url.search || !canonicalIconIdentity ||
          (baseNativeAlias && siteId !== 'basenative') || (lockAsset && !comingSoonIcon) ||
          (brandedAlias && mount && mountedIconPath === pathname))) {
        return json({ ok: false, error: 'not-found' }, 404);
      }
      const iconPath = brandedAlias ? BRAND_FAVICON_ALIASES[mountedIconPath]
        : pathname === BASENATIVE_FAVICON.brand ? '/favicon.svg'
        : pathname === BASENATIVE_FAVICON.lock ? COMING_SOON_FAVICON.svg
        : canonicalIconIdentity && siteId === 'greenput' ? greenputIconPath(pathname) : pathname;
      if (iconPath !== pathname && (!isRead || url.search)) return json({ ok: false, error: 'not-found' }, 404);
      if (isRead && (iconPath === '/favicon.svg' || iconPath === COMING_SOON_FAVICON.svg)) {
        // Use the same canonical input as the bundled PNG/ICO on registered hosts.
        const iconBrand = canonicalIconIdentity ? withBrand(iconContent) : branded;
        const svg = hasMark(iconBrand) ? faviconSvg(iconBrand, { comingSoon: lockAsset }) : favicon(iconBrand);
        return new Response(method === 'HEAD' ? null : svg, {
          headers: {
            'content-type': 'image/svg+xml; charset=utf-8',
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
            'cache-control': 'public, max-age=86400',
            ...baseSecurityHeaders(),
          },
        });
      }
      const icon = isRead && canonicalIconIdentity && !url.search && siteIcon(siteId, iconPath);
      if (icon || (isRead && iconPath === '/favicon.ico')) {
        return new Response(method === 'HEAD' ? null : icon || faviconIco(branded), {
          headers: {
            'content-type': iconPath.endsWith('.ico') ? 'image/x-icon' : 'image/png',
            'cache-control': 'public, max-age=86400',
            ...baseSecurityHeaders(),
          },
        });
      }
      if (isRead && pathname === '/robots.txt') {
        const robots = isNoindex
          ? 'User-agent: *\nDisallow: /\n'
          : 'User-agent: *\nDisallow: /app\nDisallow: /app/\nDisallow: /login\nDisallow: /owner-setup\nDisallow: /api/\n';
        return new Response(robots, {
          headers: {
            'content-type': 'text/plain; charset=utf-8',
            'cache-control': 'public, max-age=3600',
            ...baseSecurityHeaders(),
          },
        });
      }

      // Full private-host hubs (/pm, /scorecard, /admin, /owner, GAME_DB, upstreams).
      let editor;
      if (enablePrivateApps && ownerHost) {
        const publication = await publicationRoute(request, env, entry, branded, nonce, {
          registry, authorize, scoped: Boolean(scopedPublisher),
        });
        if (publication) return publication;
        const mount = OWNER_MOUNTS[siteId] ?? '';
        const hubPath = pathname.replace(/\/+$/, '') || '/';
        if (isRead && [mount || '/', mount + '/app'].includes(hubPath) &&
            url.origin === 'https://' + entry.hostname) {
          if (await authorize(entry)) {
            editor = { href: mount + '/publish', title: 'Site publishing', text: 'Edit, preview and restore revisions' };
          } else if ((await requireOwner(request, env)).role === 'owner') {
            // A hub login may navigate to GreenPut. It cannot enable the editor.
            editor = {
              href: 'https://app.greenput.com/settings?tab=sites&site=' + encodeURIComponent(siteId),
              title: 'Publishing access',
              text: scopedPublisher
                ? 'Check this domain’s owner passkey, workspace link and editing permissions in GreenPut.'
                : 'GreenPut publishing is not connected here. Signing in again cannot enable the editor.',
            };
          }
        }
        const privateEnv = editor ? { ...env, [ownerPublishingLink]: editor } : env;
        const privateRes = await handlePrivateHost(siteId, request, privateEnv, ctx, branded.siteIconMode);
        if (privateRes) return privateRes;
      }

      // Apex redirects to private.<domain> (matching createSite, incl. /owner mounts).
      if (enablePrivateApps && !ownerHost) {
        const trimmedPath = pathname.replace(/\/+$/, '') || '/';
        const moved = trimmedPath === '/app'
          || trimmedPath.startsWith('/app/')
          || (isRead && (trimmedPath === '/login' || trimmedPath === '/owner-setup' || trimmedPath === '/logout'));
        if (moved) {
          return new Response(null, {
            status: isRead ? 301 : 308,
            headers: {
              location: apexRedirectTarget(siteId, tenantDescriptor.domain, trimmedPath, url.search),
              'cache-control': 'public, max-age=300',
              ...baseSecurityHeaders(),
            },
          });
        }
        if (trimmedPath.startsWith('/api/auth/')) {
          const loginPath = `${OWNER_MOUNTS[siteId] ?? ''}/login`;
          return json({ ok: false, error: 'not-found', message: `Sign in at https://private.${tenantDescriptor.domain}${loginPath}.` }, 404);
        }
      }

      // GreenPut platform routes (/_mail/test and fail-closed owner APIs) on greenput.com apex.
      if (enablePrivateApps && !ownerHost && siteId === 'greenput') {
        const gpRes = await handleGreenputPublicPlatformRoutes(request, env);
        if (gpRes) return gpRes;
      }

      // F14 preferences center on public hosts.
      if (!ownerHost && (pathname === '/preferences' || pathname.startsWith('/preferences/') || (pathname.startsWith('/api/preferences/') && !pathname.startsWith('/api/preferences/owner/')))) {
        const prefRes = await preferencesRoute(request, env, { content: branded });
        if (prefRes) return prefRes;
      }

      const ownerFooterHref = !ownerHost
        ? `https://private.${tenantDescriptor.domain}${OWNER_MOUNTS[siteId] || '/'}`
        : undefined;
      // Shared CMP routes (/cookie-settings, /api/consent, etc.) on public hosts.
      if (cmpConfig.enabled && !ownerHost) {
        const cmpRes = await cmpRoutes(
          {
            c: branded,
            request,
            env,
            url,
            method,
            isRead,
            path: pathname,
            prefix: '',
            ownerHost,
            ownerFooterHref,
            nonce,
            home: '/',
            page: pageFn,
          },
          cmpConfig,
        );
        if (cmpRes) return cmpRes;
      }

      // Double opt-in, unsubscribe, booking links, Stripe webhook, and private /lead-form parity.
      if (
        pathname.startsWith('/confirm/') ||
        pathname.startsWith('/unsubscribe/') ||
        pathname === '/verify' ||
        pathname.startsWith('/b/') ||
        pathname === '/api/stripe/webhook' ||
        (ownerHost && pathname === PRIVATE_FORM_PATH)
      ) {
        const routed = await leadRoutes({
          c: branded,
          request,
          env,
          url,
          method,
          isRead,
          path: pathname,
          prefix: '',
          ownerHost,
          paths: OWNER_PATHS,
          nonce,
          home: '/',
          page: pageFn,
          mailer: activeMailer,
        });
        if (routed) return routed;
      }

      // Lead submission endpoint — forwards to dl-leads via env.LEADS service binding.
      if (pathname === '/api/lead' && method === 'POST') {
        // Verify with the widget rendered on this host, not the default for a different site.
        const leadEnv = { ...env, TURNSTILE_SITE_KEY: turnstileSiteKey };
        if (ownerHost) {
          const who = await requireOwner(request, env);
          if (who.deny) {
            return json({ ok: false, error: 'unauthorized', message: 'Sign in again to send a lead.' }, 401);
          }
          const normalizedReq = await normalizeLeadRequest(request);
          return submitLead(tenantDescriptor, normalizedReq, leadEnv, PRIVATE_FORM_PATH, undefined, activeMailer);
        }
        const normalizedReq = await normalizeLeadRequest(request, Boolean(portfolio));
        const result = await submitLead(tenantDescriptor, normalizedReq, leadEnv, '/', portfolio ? null : undefined, activeMailer);
        // A successful HTML signup needs the existing code entry screen. Keep
        // the recorded source page at / and leave JSON and error replies alone.
        if ((portfolio || entry.config.managed && publicGlass) && tenantDescriptor.signup.doubleOptIn?.enabled && result.status === 303 &&
            result.headers.get('location') === url.origin + '/?joined=1') {
          return Response.redirect(new URL('/verify', url), 303);
        }
        return result;
      }

      // Private host passkey login page, owner-setup, logout, and WebAuthn API.
      if (ownerHost && isRead && pathname === '/login') {
        const loginRendered = renderPasskeyLoginHtml({ manifest, siteName, backHref: '/', siteIcons: canonicalIconIdentity });
        return htmlResponse(loginRendered, nonce, {
          status: 200,
          cacheControl: 'no-store',
          tenantId: siteId,
        });
      }
      if (ownerHost && isRead && pathname === '/owner-setup') {
        const who = await requireOwner(request, env);
        return pageFn(
          ownerSetup(branded, { nonce, signedIn: !who.deny, email: who.deny ? '' : who.email, paths: OWNER_PATHS }),
          200,
          { allowScript: true, cache: 'no-store' },
        );
      }
      if (ownerHost && (isRead || method === 'POST') && (pathname === '/logout' || pathname === '/api/auth/logout')) {
        const secure = url.protocol === 'https:';
        const clearCookie = buildOwnerSessionCookie('', { secure, maxAge: 0 });
        if (pathname === '/api/auth/logout') {
          const res = json({ ok: true });
          const headers = new Headers(res.headers);
          headers.append('set-cookie', clearCookie);
          return new Response(res.body, { status: 200, headers });
        }
        return new Response(null, {
          status: 302,
          headers: {
            location: '/login',
            'set-cookie': clearCookie,
            'cache-control': 'no-store',
            ...baseSecurityHeaders(),
          },
        });
      }
      if (ownerHost && method === 'POST' && pathname === '/api/auth/login/options') return auth.authLoginOptions(branded, url, env);
      if (ownerHost && method === 'POST' && pathname === '/api/auth/login/verify') return auth.authLoginVerify(branded, url, request, env, {});
      if (ownerHost && method === 'POST' && pathname === '/api/auth/register/options') return auth.authRegisterOptions(branded, url, env);
      if (ownerHost && method === 'POST' && pathname === '/api/auth/register/verify') return auth.authRegisterVerify(branded, url, request, env, {});

      // Fail-closed passkey gate on owner-only private host routes.
      if (ownerHost && requiresOwnerAuth(pathname)) {
        const who = await requireOwner(request, env);
        if (who.deny) {
          if (isRead && who.deny !== 'not-configured') {
            return new Response(null, {
              status: 302,
              headers: {
                location: '/login',
                'cache-control': 'no-store',
                ...baseSecurityHeaders(),
              },
            });
          }
          const denied = renderNotFoundHtml({
            manifest,
            siteName,
            title: 'Access denied',
            message: 'The private area is not configured on this deployment yet.',
          });
          return htmlResponse(denied, nonce, {
            status: 403,
            cacheControl: 'no-store',
            tenantId: siteId,
          });
        }
        if (isRead && (pathname === '/leads' || pathname === '/leads.csv')) {
          const routed = await ownerRoutes({
            c: branded,
            request,
            env,
            url,
            method,
            isRead,
            path: pathname === '/leads' ? '/app/leads' : '/app/leads.csv',
            prefix: '',
            ownerHost,
            paths: OWNER_PATHS,
            nonce,
            home: '/',
            page: pageFn,
            who,
          });
          if (routed) return routed;
        }
        if (isRead && pathname === '/app') {
          const stats = await hubStats({ c: branded, request, env, url, method, isRead, path: '/app', prefix: '', ownerHost, paths: OWNER_PATHS, nonce, home: '/', page: pageFn });
          return pageFn(hub(branded, { nonce, email: who.email, total: stats.total, stats, links: editor ? [editor] : [], paths: OWNER_PATHS }), 200, { cache: 'no-store', allowScript: true, allowFonts: true });
        }
      }

      const notice = (pathname === '/privacy' || pathname === '/terms') && portfolio;
      const managed = entry.config.managed && publicGlass && !entry.config.comingSoon;
      const waitlist = !managed && portfolio && pathname === '/' && homePage?.template === 'LandingPage';
      // portfolioContent already requires both the exact site and its public apex.
      const operator = siteId === 'greenput' && portfolio?.legalName ? portfolio : null;
      const contact = operator && isRead && pathname === '/contact';
      const joinedNote = waitlist && turnstileSiteKey && tenantDescriptor.signup.doubleOptIn?.enabled
        ? { title: 'Check your inbox', text: 'If you received a 6-digit code, enter it below to confirm your email.', code: true }
        : null;
      const showcase = waitlist && !isNoindex && campaign?.showcase;
      const error = url.searchParams.get('error');
      const leadError = waitlist && ['email', 'consent', 'verify', 'rate', 'server'].includes(error) ? ERRORS[error] : '';
      const hooks = {
        leadFormAction: '/api/lead',
        turnstileSiteKey: contact ? '' : turnstileSiteKey,
        consentVersion: CONSENT_VERSION,
        // The public consent layer renders one settings link with a no-script fallback.
        onPrivacySettingsHref: ownerHost ? '/cookie-settings' : undefined,
        ownerLoginHref: ownerHost ? '/login' : undefined,
        ownerFooterHref,
        pageAppearance: !ownerHost,
        publicGlass,
        siteIcons: canonicalIconIdentity,
        ...(operator && (waitlist || notice || contact) ? { operator } : {}),
        ...(notice ? {
          legalBody: key => publishedNotice(notice, key, siteId === 'hipowerinc'),
          legalSections: key => requestNotice(siteId, key),
        } : {}),
        ...(waitlist ? { privacyLinkPrefix: 'See our ', showcase, leadError, joinedNote } : {}),
        legalDocs: [
          { label: 'Privacy', href: '/privacy' },
          { label: 'Terms', href: '/terms' },
          ...(operator ? [{ label: 'Contact', href: '/contact' }] : []),
          ...(notice && siteId === 'hipowerinc' ? [{ label: 'SMS support', href: 'https://greenput.com/contact' }] : []),
        ],
        ...renderHooks,
        siteIconMode: comingSoonIcon && waitlist ? 'lock' : 'brand',
      };

      let rendered, directoryFilter = false, editorialPage = false, listedEditorial = false, publicationLink = null, editorialRecovery = null;
      try {
        // A newly published product page must not open a public route during prelaunch.
        // Dedicated consent, verification and owner handlers have already run.
        // Editorial content and information pages have separate release gates.
        const pageRequest = pathname.startsWith('/pages/') &&
          (portfolio || manifest.pages.some(page => page.path === pathname && page.meta.kind === 'information'));
        const information = portfolio && (waitlist || pageRequest) && env.TENANT_PAGES_SITE === siteId
          ? await releasedInformation(request, env, entry) : null;
        const requestedPage = managed && isRead && manifest.pages.find(p=>p.path===pathname);
        const managedPage = requestedPage && (publicInformationPage(requestedPage) || isBlogPost(requestedPage));
        if (pageRequest && !information?.page && !managedPage) throw new Error('Information page unavailable');
        const releasedSite = isRead && !ownerHost && entry.role === 'public_apex' && release.configured &&
          release.launch && entry.config.status === 'published' && isEditorialSite(siteId);
        const now = Date.now();
        const archive = releasedSite && siteId==='warrenmd' ? await publicArchive(request,env,{registry:TENANT_EXPERIENCES,tenant:TENANT_EXPERIENCES.warrenmd,entry},manifest) : null;
        if(archive?.response)return archive.response;
        if(archive?.recovery)editorialRecovery=archive.recovery;
        const choices = releasedSite ? articleCollections(siteId, registry) : [];
        const channels = releasedSite ? publicationChannels(manifest,url.origin,{registry,now}) : null;
        const publishedCollections = new Map();
        if (releasedSite) for (const path of ['/articles', ...choices.map(choice => choice.path)]) {
          const collection = collectionManifest(manifest, path, { registry, now });
          if (collection) publishedCollections.set(path, collection);
        }
        // Bookmarks can outlive the final listed event or business. Keep
        // the 404 and offer only an actually generated public article index.
        if(releasedSite && siteId==='visitnorthwood' && publishedCollections.has('/articles') &&
            ['/events','/directory'].includes(pathname) && !publishedCollections.has(pathname) &&
            !manifest.pages.some(page=>page.path===pathname)) editorialRecovery={
          title:pathname==='/events'?'No events listed':'No businesses listed',
          message:pathname==='/events'?'Check the latest articles for schedule changes or cancellations.':'Check the latest articles for local news and updates.',
          recovery:{label:'Browse all articles',href:'/articles'},
        };
        if (releasedSite && ['/feed.xml', '/sitemap.xml'].includes(pathname) &&
            !manifest.pages.some(page => page.path === pathname)) {
          const feed = channels?.feed ?? (pathname === '/sitemap.xml' ? editorialFeed(manifest,url.origin,{registry,now}) : null);
          if (feed) {
            const content = pathname === '/feed.xml' ? feed.rss : feed.sitemap;
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content));
            const etag = '"' + Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2,'0')).join('') + '"';
            const unchanged = request.headers.get('if-none-match') === etag;
            return new Response(method === 'HEAD' || unchanged ? null : content, {
              status: unchanged ? 304 : 200,
              headers: { ...baseSecurityHeaders(), etag, 'cache-control': 'public, max-age=0, must-revalidate',
                'content-type': pathname === '/feed.xml' ? 'application/rss+xml; charset=utf-8' : 'application/xml; charset=utf-8' },
            });
          }
        }
        const releasedCollection = archive?.shelf || publishedCollections.get(pathname) || (releasedSite && /^\/(authors|categories)\//.test(pathname) ? collectionManifest(manifest,pathname,{registry,now}) : null);
        const releasedArticle = releasedSite && editorialRecord(manifest.pages.find(page => page.path === pathname), siteId, { now, manifest });
        if (managed && (pathname.startsWith('/blog/') && !managedPage ||
            requestedPage?.sections.some(s=>s.type==='article') && !managedPage && !releasedArticle)) throw new Error('Not available');
        if (portfolio && !(managed && pathname === '/') && !managedPage && !waitlist && !contact && !information?.page && !releasedArticle && !releasedCollection && !(notice && manifest.pages.some(page =>
          page.path === pathname && page.template === 'LegalProsePage'))) {
          throw new Error('Unavailable during prelaunch');
        }
        editorialPage = Boolean(releasedCollection || releasedArticle || information?.page);
        listedEditorial = Boolean(releasedCollection || releasedArticle && !releasedArticle.unlisted && !manifest.pages.find(page=>page.path==='/')?.meta?.noindex);
        directoryFilter = Boolean(releasedCollection && ((pathname === '/directory' && siteId === 'visitnorthwood') || (pathname === '/articles' && siteId === 'boxsized')));
        let published = contact ? greenputContact(manifest) : information?.page || releasedCollection || (releasedArticle ? articleView(manifest,pathname,{now}) : null) || (waitlist
          ? waitlistManifest(manifest, homePage, tenantDescriptor.consentText.signup, showcase)
          : notice ? { ...manifest, header: { links: [] }, footer: {} } : manifest);
        const publishChannels=channels && (listedEditorial || waitlist);
        const email=!!(publishChannels && channels.email && tenantDescriptor.signup.doubleOptIn?.enabled);
        if (publishChannels && waitlist) {
          published={...published,pages:published.pages.map(page=>page.path==='/'?{...page,sections:page.sections.flatMap(section=>{
            if(section.type==='hero') {
              const {eyebrow,primaryCta,...props}=section.props;
              return [{...section,props}];
            }
            if(section.type==='lead-capture-form')return [
              ...(channels.recent.length?[{id:'latest-articles',type:'article-list',props:{heading:'Latest articles',items:channels.recent}}]:[]),
              ...(email?[{...section,props:{...section.props,heading:'Email updates',description:'Choose updates from this publication. Confirm your email; this does not create an account. Use the unsubscribe link in any email to stop.',submitLabel:'Get updates'}}]:[]),
            ];
            return [section];
          })}:page)};
        }
        if(listedEditorial || information) publicationLink='<'+url.origin+pathname+'>; rel="canonical"';
        if(publishChannels) publicationLink='<'+url.origin+pathname+'>; rel="canonical", <'+url.origin+'/feed.xml>; rel="alternate"; type="application/rss+xml"';
        if (publishedCollections.size && (waitlist || editorialPage)) {
          published = { ...published, header: { ...published.header, links: [...publishedCollections.keys()].map(path =>
            ({ href: path, label: path === '/articles' ? 'Articles' : choices.find(choice => choice.path === path).title })) } };
        }
        if (information) {
          const links = [...(published.header?.links ?? []), ...information.links.filter(link => link.href !== pathname)];
          published = { ...published, header: { ...published.header, links } };
        }
        if(archive?.hasApproved && (pathname==='/timeline' || archive.shelf || archive.documentFigure)) published={...published,header:{...published.header,links:[...(published.header?.links??[]).filter(link=>link.href!=='/archive'),{href:'/archive',label:'Archive'}]}};
        rendered = renderSitePage(published, pathname, {
          ...hooks,
          ...(entry.config.managed && publicGlass && tenantDescriptor.signup.doubleOptIn?.enabled
            ? {signupConsentText:tenantDescriptor.consentText.signup,privacyLinkPrefix:'See our '} : {}),
          ...(releasedCollection && siteId==='warrenmd' && pathname==='/timeline'?{timelineIndex:true}:{}), ...(archive?.documentFigure?{documentFigure:archive.documentFigure}:{}), ...(publishChannels?{publication:{feed:url.origin+'/feed.xml',email},showcase:null}:{}),
          ...(releasedArticle && siteId === 'warrendugan' ? {projectInquiry: await projectInquiryLink(request, env, inquiryContext)} : {}),
          ...(editorialPage || publishChannels && !email ? {turnstileSiteKey:'',joinedNote:null,directoryFilter}:{}),
        });
      } catch {
        const notFound = renderNotFoundHtml({
          manifest,
          siteName,
          title: 'Page not found',
          message: 'That page does not exist on this site.',
          ...editorialRecovery,
        });
        return htmlResponse(notFound, nonce, {
          status: 404, head: method === 'HEAD',
          cacheControl: 'no-store',
          tenantId: siteId,
        });
      }

      let res = htmlResponse(rendered, nonce, {
        status: 200,
        allowTurnstile: !editorialPage && Boolean(turnstileSiteKey),
        allowScript: directoryFilter,
        allowFonts: publicGlass,
        cacheControl: ownerHost || entry.config.managed ? 'no-store' : editorialPage || publicationLink ? 'public, max-age=0, must-revalidate' : 'public, max-age=60',
        tenantId: siteId,
        etag: rendered.etag,
      });

      if (publicationLink) res.headers.set('link', publicationLink);
      if (!ownerHost && (cmpConfig.enabled || gtmOptIn)) {
        const originalPolicy = res.headers.get('content-security-policy');
        res = await injectLoaderIntoResponse(res, request, { cmp: cmpConfig, content: loaderContent, env });
        // The builder's ETag predates the banner, choices and GPC defaults. Validate
        // the actual representation, ignoring only the per-response CSP nonce.
        const html = await res.text();
        const stable = html.replaceAll('nonce="' + nonce + '"', 'nonce=""');
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable));
        res = new Response(html, { headers: res.headers });
        res.headers.set('etag', 'W/"' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('') + '"');
        // HEAD needs the same validator, but no extra script permissions for the loader.
        if (method === 'HEAD') res.headers.set('content-security-policy', originalPolicy);
      }
      if (isRead && request.headers.get('if-none-match') === res.headers.get('etag')) {
        // Retain the cached document's CSP instead of sending a new nonce on a 304.
        const headers = new Headers(baseSecurityHeaders());
        for (const key of ['etag', 'cache-control', 'vary', 'link', 'x-greenput-tenant']) {
          if (res.headers.has(key)) headers.set(key, res.headers.get(key));
        }
        return new Response(null, { status: 304, headers });
      }
      // A HEAD describes the selected document without transmitting its HTML.
      if (method === 'HEAD') return new Response(null, { status: res.status, headers: res.headers });
      return res;
    },
  };
}

export default createTenantSiteWorker();
export { OwnerVerification } from './owner-verification.js';

// A named service binding only. No route in the public fetch handler.
export const SiteDirectory = {
  fetch(request, env) {
    const store = createD1TenantConfigStore(env.DB);
    if (request.url === 'https://directory.internal/editor') return workspaceSites(request,env,store,manifestToTenantDescriptor);
    return describeSites(request, env, store);
  },
};
