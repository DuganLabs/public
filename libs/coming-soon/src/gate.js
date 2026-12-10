// Owner gate for a private.<domain> host.
//
// Replaces the Cloudflare Access app that used to sit in front of private.<domain>:
// the same Worker that serves <domain> also answers private.<domain>. The owner
// auth surface (login page, passkey API, owner-setup, logout, hub) is served by
// createSite; everything else needs a valid owner passkey session (requireOwner)
// and is then proxied to the upstream origin. No session means no upstream
// request is ever made (fail closed).
import { requireOwner } from './access.js';

const AUTH_PATHS = new Set(['/', '/leads', '/leads.csv', '/login', '/owner-setup', '/logout', '/healthz', '/favicon.svg', '/favicon.ico', '/favicon-light.png', '/favicon-dark.png', '/apple-touch-icon.png', '/robots.txt']);
// Owner-only lead form (content.privateForm): the page and its intake endpoint are served by createSite
// on private.<domain>, so a gate that fronts that host must hand them to the site instead of the upstream.
export const PRIVATE_FORM_PATH = '/lead-form';
export const PRIVATE_FORM_SITE_PATHS = [PRIVATE_FORM_PATH, '/api/lead'];
const SITE_PREFIXES = ['/api/auth/', '/app'];

// env.PRIVATE_HOST (a plain var) overrides the host so a staging Worker on workers.dev
// can be gated and tested end to end; production uses private.<domain>.
export const isPrivateHost = (hostname, domain, env = {}) => hostname === (env.PRIVATE_HOST || `private.${domain}`);

function isSitePath(path, extra = []) {
  if (AUTH_PATHS.has(path) || extra.includes(path)) return true;
  return SITE_PREFIXES.some((p) => path === p.replace(/\/$/, '') || path.startsWith(p.endsWith('/') ? p : `${p}/`));
}

/** Upstream that fetches a Cloudflare Pages (or any HTTPS) origin, keeping path and query. */
export function originUpstream(origin) {
  const base = new URL(origin);
  return async (request) => {
    const src = new URL(request.url);
    const target = new URL(src.pathname + src.search, base);
    const headers = new Headers(request.headers);
    // The owner session and any Access credentials must never reach the upstream.
    headers.delete('cookie');
    headers.delete('cf-access-jwt-assertion');
    headers.delete('authorization');
    headers.set('host', base.host);
    const res = await fetch(target, { method: request.method, headers, redirect: 'manual' });
    const out = new Headers(res.headers);
    const loc = out.get('location');
    if (loc) {
      const l = new URL(loc, target);
      if (l.host === base.host) {
        l.protocol = src.protocol;
        l.host = src.host;
        out.set('location', l.toString());
      }
    }
    out.delete('set-cookie');
    out.set('cache-control', 'private, no-cache');
    out.set('vary', 'cookie');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  };
}

/**
 * Upstream that hands the request to another Worker through a service binding
 * (a legacy site that used to own private.<domain>). Credentials are stripped.
 */
export function serviceUpstream(binding) {
  return async (request, env) => {
    const target = env[binding];
    if (!target || typeof target.fetch !== 'function') {
      return new Response('Upstream not configured', { status: 502, headers: { 'cache-control': 'no-store' } });
    }
    const headers = new Headers(request.headers);
    headers.delete('cookie');
    headers.delete('cf-access-jwt-assertion');
    headers.delete('authorization');
    const res = await target.fetch(new Request(request, { headers, redirect: 'manual' }));
    const out = new Headers(res.headers);
    out.delete('set-cookie');
    out.set('cache-control', 'private, no-cache');
    out.set('vary', 'cookie');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  };
}

/**
 * Wrap a createSite() handler so private.<domain> is owner-only.
 * Requests for any other host go to the site handler untouched. `sitePaths` adds exact paths the site
 * handler (not the upstream) must answer on the private host, e.g. PRIVATE_FORM_SITE_PATHS.
 */
export function createPrivateGate(site, { domain, upstream, home = '/site', sitePaths = [] }) {
  if (!domain || typeof upstream !== 'function') throw new Error('createPrivateGate needs { domain, upstream }');
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (!isPrivateHost(url.hostname, domain, env)) return site.fetch(request, env, ctx);
      const path = url.pathname.replace(/\/+$/, '') || '/';
      if (isSitePath(path, sitePaths)) return site.fetch(request, env, ctx);
      const who = await requireOwner(request, env);
      if (who.deny) {
        const nav = request.method === 'GET' || request.method === 'HEAD';
        if (nav && who.deny !== 'not-configured') {
          return new Response(null, {
            status: 302,
            headers: { location: '/login', 'cache-control': 'no-store' },
          });
        }
        return new Response('Forbidden', {
          status: 403,
          headers: { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      // The legacy site's own root is shadowed by the owner hub, so it is also reachable at `home`.
      const toUpstream = path === home ? new Request(new URL('/' + url.search, url), request) : request;
      const res = await upstream(toUpstream, env, who);
      if (request.method === 'HEAD') return new Response(null, { status: res.status, headers: res.headers });
      return res;
    },
  };
}
