// One wiring for private.<domain>/pm. basenative and the other domain apps call this
// instead of copying createPrivateGate + pmUpstream. Owner auth is the same check
// the basenative gate uses (requireOwner, fail closed, 302 to login on navigation,
// 403 otherwise). Nothing here is served on the apex.
import { createPrivateGate, isPrivateHost, requireOwner, PRIVATE_FORM_SITE_PATHS } from '@duganlabs/basenative';
import { createTenant as createSite } from '@duganlabs/greenput';
import { pmUpstream } from './handler.js';

export const PM_LINK = {
  icon: 'trend',
  title: 'Product & project',
  text: 'Roadmap, milestones and backlog',
};

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const SECURITY = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
};

/** Same-origin return path only. Rejects scheme-relative and backslash tricks. */
export function pmLoginLocation(login, pathname, search = '') {
  const next = `${pathname}${search}`;
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\') || next.includes('://') || /%2f|%5c/i.test(next)) return login;
  return `${login}?next=${encodeURIComponent(next)}`;
}

function denied(who, login) {
  const navDeny = who.deny !== 'not-configured';
  if (navDeny && who._nav) {
    return new Response(null, { status: 302, headers: { location: login, 'cache-control': 'no-store' } });
  }
  return new Response('Forbidden', {
    status: 403,
    headers: { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' },
  });
}

function ownerGate(request, env) {
  const nav = request.method === 'GET' || request.method === 'HEAD';
  return requireOwner(request, env).then((who) => ({ ...who, _nav: nav }));
}

function isBoardPath(path, base) {
  return path === base || path === `${base}.json` || path === `${base}/actions` || path.startsWith(`${base}/briefs/`);
}

function onPrivateHost(hostname, domain, env) {
  return isPrivateHost(hostname, domain, env) || LOCAL_HOSTS.has(hostname);
}

async function boardResponse(board, request, env, who) {
  const res = await board(request, env, who);
  if (request.method === 'HEAD') return new Response(null, { status: res.status, headers: res.headers });
  return res;
}

/**
 * Serve this app's board.
 *
 * Default (basenative, boxsized, greenput, …): createPrivateGate + pmUpstream at /pm,
 * ahead of `next`. Signed-out navigations to the board go to /login?next=<path>.
 *
 * siteOptions.ownerMount (t4bs, pendingbusiness): the product owns private.<domain>/.
 * The board is at <mount>/pm and the login redirect is <mount>/login?next=<path>.
 * Every other path, including /, is the site unchanged.
 *
 * createSite: the site factory (default: the GreenPut tenant, createTenant). A GreenPut tenant
 * passes createTenant from @duganlabs/greenput (hipowerinc, ADR 0008 P4).
 */
export function mountPmBoard({ content, brandAssets, pm, links = [], next, siteOptions = {}, createSite: makeSite = createSite, openPr = null }) {
  if (!content?.domain || !pm) throw new Error('mountPmBoard needs { content, pm }');
  const mount = typeof siteOptions.ownerMount === 'string' ? siteOptions.ownerMount.replace(/\/+$/, '') : '';
  const base = mount ? `${mount}/pm` : '/pm';
  const login = mount ? `${mount}/login` : '/login';
  const home = mount || '/';
  const logout = mount ? `${mount}/logout` : '/logout';
  const site = makeSite(content, brandAssets, {
    ...siteOptions,
    links: [{ ...PM_LINK, href: base }, ...links],
  });
  const board = pmUpstream({
    content,
    pm,
    ...(typeof next === 'function' ? { next } : {}),
    ...(typeof openPr === 'function' ? { openPr } : {}),
    base,
    home,
    logout,
  });

  if (!mount) {
    const gated = createPrivateGate(site, { domain: content.domain, upstream: board, sitePaths: content.privateForm ? PRIVATE_FORM_SITE_PATHS : [] });
    return {
      async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const path = url.pathname.replace(/\/+$/, '') || '/';
        if (isBoardPath(path, base) && onPrivateHost(url.hostname, content.domain, env)) {
          const who = await ownerGate(request, env);
          if (who.deny) return denied(who, who._nav ? pmLoginLocation(login, path, url.search) : login);
          return boardResponse(board, request, env, who);
        }
        return gated.fetch(request, env, ctx);
      },
    };
  }

  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, '') || '/';
      if (!isBoardPath(path, base)) return site.fetch(request, env, ctx);
      if (!onPrivateHost(url.hostname, content.domain, env)) {
        return new Response(null, {
          status: 301,
          headers: {
            location: `https://private.${content.domain}${url.pathname}${url.search}`,
            'cache-control': 'public, max-age=300',
            ...SECURITY,
          },
        });
      }
      const who = await ownerGate(request, env);
      if (who.deny) return denied(who, who._nav ? pmLoginLocation(login, path, url.search) : login);
      return boardResponse(board, request, env, who);
    },
  };
}
