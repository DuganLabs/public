// Root-workspace multi-tenant Cloudflare Worker serving GreenPut tenants from D1
// tenant_site_configs + tenant_hostnames (migration 0023) via the BaseNative
// declarative builder (ADR 0008, ADR 0011, ADR 0012).
//
// Zero custom HTML/CSS outside BaseNative; zero secrets; zero Node-only builtins.
import {
  renderSitePage,
  validateSiteManifest,
} from '@duganlabs/basenative';
import { baseSecurityHeaders, htmlHeaders, json } from '@duganlabs/basenative/headers';
import { requireOwner } from '@duganlabs/basenative/auth/access';
import { PRIVATE_FORM_PATH } from '@duganlabs/basenative/auth/gate';
import {
  CONSENT_VERSION,
  consentTexts,
} from '@duganlabs/greenput/consent';
import { submitLead } from '@duganlabs/greenput/site';
import {
  resolveCmpConfig,
  cmpRoutes,
} from '@duganlabs/greenput/cmp';
import {
  injectLoaderIntoResponse,
  resolveLoaderConfig,
} from '@duganlabs/greenput/loader';

const PRIVATE_AUTH_PATHS = new Set(['/app', '/lead-form', '/leads', '/leads.csv']);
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

function renderNotFoundHtml({ manifest = null, siteName = 'GreenPut', title = 'Page not found', message = 'We could not find a site or page at this address.' } = {}) {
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
              primaryCta: { label: 'Back to home', href: '/' },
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

function renderPasskeyLoginHtml({ manifest, siteName, backHref = '/' }) {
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
    legalDocs: [],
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

function htmlResponse(rendered, nonce, { status = 200, allowTurnstile = false, cacheControl = 'public, max-age=60', tenantId = '', etag = '' } = {}) {
  const body = withStyleNonce(rendered.html, nonce);
  const extra = {
    'cache-control': cacheControl,
    ...(tenantId ? { 'x-greenput-tenant': tenantId } : {}),
    ...(etag ? { etag } : {}),
  };
  return new Response(body, {
    status,
    headers: htmlHeaders(nonce, { allowTurnstile, extra }),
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
             t.slug,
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
           ORDER BY cfg.version DESC
           LIMIT 1`,
        )
        .bind(hostname)
        .first();

      if (!row || !row.manifest_json) return null;

      let manifest;
      try {
        manifest = JSON.parse(row.manifest_json);
      } catch {
        return null;
      }
      const validation = validateSiteManifest(manifest);
      if (!validation.valid) return null;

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
async function normalizeLeadRequest(request) {
  const ct = request.headers.get('content-type') ?? '';
  if (!ct.includes('application/x-www-form-urlencoded') && !ct.includes('multipart/form-data')) {
    return request;
  }
  const form = await request.clone().formData().catch(() => null);
  if (!form) return request;
  if (form.get('consent') !== '1') return request;

  const normalized = new FormData();
  for (const [k, v] of form.entries()) {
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
 * Create the multi-tenant GreenPut site Worker.
 * Dependencies are injectable for deterministic testing without network or D1.
 */
export function createTenantSiteWorker({
  store: injectedStore = null,
  renderHooks = {},
  cmp: cmpOption = { enabled: true },
  mailer,
} = {}) {
  const cmpConfig = resolveCmpConfig(cmpOption ?? { enabled: true });
  const loaderContent = { loader: cmpOption?.loader };
  const gtmOptIn = resolveLoaderConfig(loaderContent, cmpOption).gtm.enabled;

  return {
    async fetch(request, env = {}) {
      const url = new URL(request.url);
      const pathname = url.pathname || '/';
      const method = request.method.toUpperCase();
      const isRead = method === 'GET' || method === 'HEAD';

      if (pathname === '/healthz') {
        return json({ ok: true, service: 'tenant-site' });
      }

      let rawHost = url.hostname;
      if (env?.ALLOW_PREVIEW_HOST === 'true') {
        const previewParam = url.searchParams.get('host');
        if (previewParam && previewParam.trim()) {
          rawHost = previewParam.trim();
        } else if (url.hostname.toLowerCase().endsWith('.workers.dev')) {
          rawHost = env.DEFAULT_PREVIEW_HOST || 'greenput.com';
        }
      }
      const hostname = normalizeHostname(rawHost);
      const store = resolveStore(injectedStore, env);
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

      // Canonical 301 redirect from <slug>.greenput.com once custom apex is active.
      if (entry.role === 'subdomain' && entry.customDomainActive && entry.canonicalOrigin && isRead) {
        const target = new URL(`${pathname}${url.search}`, entry.canonicalOrigin);
        return new Response(null, {
          status: 301,
          headers: {
            location: target.toString(),
            ...baseSecurityHeaders(),
          },
        });
      }

      const tenantDescriptor = manifestToTenantDescriptor(manifest, entry, hostname);
      const turnstileSiteKey = String(env?.TURNSTILE_SITE_KEY ?? env?.TURNSTILE_SITEKEY ?? '');
      const nonce = newNonce();

      // Shared CMP routes (/cookie-settings, /api/consent, etc.) on public hosts.
      if (cmpConfig.enabled && !ownerHost) {
        const home = `/${siteId}`;
        const cmpRes = await cmpRoutes(
          {
            c: tenantDescriptor,
            request,
            env,
            url,
            method,
            isRead,
            path: pathname,
            prefix: '',
            ownerHost,
            paths: { login: '/login' },
            nonce,
            home: '/',
            page: (htmlBody, status = 200, opts = {}) =>
              new Response(String(htmlBody), {
                status,
                headers: htmlHeaders(nonce, {
                  allowTurnstile: Boolean(opts.allowTurnstile),
                  extra: {
                    'cache-control': opts.cache ?? 'no-store',
                    'x-greenput-tenant': siteId,
                    ...(home ? {} : {}),
                  },
                }),
              }),
          },
          cmpConfig,
        );
        if (cmpRes) return cmpRes;
      }

      // Lead submission endpoint — forwards to dl-leads via env.LEADS service binding.
      if (pathname === '/api/lead' && method === 'POST') {
        if (ownerHost) {
          const who = await requireOwner(request, env);
          if (who.deny) {
            return json({ ok: false, error: 'unauthorized', message: 'Sign in again to send a lead.' }, 401);
          }
          const normalizedReq = await normalizeLeadRequest(request);
          return submitLead(tenantDescriptor, normalizedReq, env, PRIVATE_FORM_PATH, undefined, mailer);
        }
        const normalizedReq = await normalizeLeadRequest(request);
        return submitLead(tenantDescriptor, normalizedReq, env, '/', undefined, mailer);
      }

      // Private host passkey login page.
      if (ownerHost && isRead && pathname === '/login') {
        const loginRendered = renderPasskeyLoginHtml({ manifest, siteName, backHref: '/' });
        return htmlResponse(loginRendered, nonce, {
          status: 200,
          cacheControl: 'no-store',
          tenantId: siteId,
        });
      }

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
      }

      const hooks = {
        leadFormAction: '/api/lead',
        turnstileSiteKey,
        onPrivacySettingsHref: '/cookie-settings',
        ownerLoginHref: ownerHost ? '/login' : undefined,
        legalDocs: [
          { label: 'Privacy', href: '/privacy' },
          { label: 'Terms', href: '/terms' },
        ],
        ...renderHooks,
      };

      let rendered;
      try {
        rendered = renderSitePage(manifest, pathname, hooks);
      } catch {
        const notFound = renderNotFoundHtml({
          manifest,
          siteName,
          title: 'Page not found',
          message: 'That page does not exist on this site.',
        });
        return htmlResponse(notFound, nonce, {
          status: 404,
          cacheControl: 'no-store',
          tenantId: siteId,
        });
      }

      if (isRead && request.headers.get('if-none-match') === rendered.etag) {
        return new Response(null, {
          status: 304,
          headers: {
            etag: rendered.etag,
            'x-greenput-tenant': siteId,
            ...baseSecurityHeaders(),
          },
        });
      }

      const res = htmlResponse(rendered, nonce, {
        status: 200,
        allowTurnstile: Boolean(turnstileSiteKey),
        cacheControl: ownerHost ? 'no-store' : 'public, max-age=60',
        tenantId: siteId,
        etag: rendered.etag,
      });

      if (method === 'HEAD' || ownerHost || (!cmpConfig.enabled && !gtmOptIn)) {
        return res;
      }

      return injectLoaderIntoResponse(res, request, {
        cmp: cmpConfig,
        content: loaderContent,
        env,
      });
    },
  };
}

export default createTenantSiteWorker();
