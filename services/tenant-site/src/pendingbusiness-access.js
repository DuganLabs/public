// The treasury application is a distinct owner-only surface. The existing
// private hub and its application-side session probe remain the source of truth.
import { allowedOwners, requireOwner } from '@duganlabs/basenative/auth/access';
import { baseSecurityHeaders, htmlHeaders } from '@duganlabs/basenative/headers';
import { buildOwnerSessionCookie } from '@duganlabs/basenative/auth/webauthn';
import { withBrand } from '@duganlabs/basenative/brand';
import { actionPage, login, mountPaths, ownerSetup } from '@duganlabs/basenative/render';
import { canAccessExperience, TENANT_EXPERIENCES, resolveExperience } from '@duganlabs/greenput/experiences';
import { resolveExperiencePrincipal } from '@duganlabs/greenput/invitations';

const host = 'app.pendingbusiness.com';
const domain = 'pendingbusiness.com';
const paths = mountPaths('/owner');
const privateHeaders = {
  'cache-control': 'private, no-store, no-transform',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow, noarchive',
};
const deny = status => new Response(null, { status, headers: { ...baseSecurityHeaders(), ...privateHeaders } });
const redirect = (location, cookie) => new Response(null, {
  status: 303, headers: { ...baseSecurityHeaders(), ...privateHeaders, location, ...(cookie ? { 'set-cookie': cookie } : {}) },
});
function privateResponse(result, head) {
  const headers = new Headers(result.headers);
  for (const [key, value] of Object.entries(privateHeaders)) headers.set(key, value);
  return new Response(head ? null : result.body, { status: result.status, headers });
}
function page(body, nonce, head) {
  return new Response(head ? null : body, {
    headers: htmlHeaders(nonce, { allowScript: true, extra: privateHeaders }),
  });
}

async function treasuryRoute(request, env, identity) {
  const url = new URL(request.url);
  if (url.origin !== 'https://' + host || identity?.owner !== true || identity.verified !== true
      || identity.subject !== env.GREENPUT_OWNER_ID) return deny(403);
  if (!env.APP_PENDINGBUSINESS?.fetch) return deny(503);
  const read = ['GET', 'HEAD'].includes(request.method);
  if (!read && !['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return deny(405);
  if (!read && (request.headers.get('origin') !== url.origin || !url.pathname.startsWith('/api/'))) return deny(403);
  if (/^\/(internal|owner)(\/|$)/i.test(url.pathname)) return deny(404);
  // Connection ingress is a different review gate. This owner-only handoff
  // proves the private treasury app, not any provider connection capability.
  if (/^\/api\/plaid(?:\/|$)/i.test(url.pathname)) return deny(403);
  const cookies = (request.headers.get('cookie') ?? '').split(';').map(v => v.trim())
    .filter(v => v.startsWith('dl_owner_session='));
  if (cookies.length !== 1) return deny(403);
  const headers = new Headers({ cookie: cookies[0] });
  for (const key of ['origin', 'content-type', 'accept', 'if-match']) {
    if (request.headers.has(key)) headers.set(key, request.headers.get(key));
  }
  let result;
  try {
    result = await env.APP_PENDINGBUSINESS.fetch(new Request(request, { headers, redirect: 'manual' }));
  } catch { return deny(503); }
  const outgoing = new Headers(result.headers);
  if (outgoing.has('location')) {
    let target;
    try { target = new URL(outgoing.get('location'), url); } catch { return deny(502); }
    if (target.origin !== url.origin || target.username || target.password) return deny(502);
  }
  // Never propagate upstream cookies, cross-origin permission or external
  // preload/refresh instructions. Intersect, rather than weaken, its CSP.
  for (const key of [...outgoing.keys()]) {
    if (key.startsWith('access-control-') || ['set-cookie', 'link', 'refresh'].includes(key)) outgoing.delete(key);
  }
  outgoing.append('content-security-policy', "connect-src 'self'; script-src 'self'; frame-src 'none'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; form-action 'self'");
  return privateResponse(new Response(request.method === 'HEAD' ? null : result.body, {
    status: result.status, headers: outgoing,
  }), request.method === 'HEAD');
}

// Match only the compiled registry's exact application host. The active
// apex manifest anchors tenant identity; it does not confer access.
export async function pendingBusinessAccess(request, env, { store, auth, nonce }) {
  const url = new URL(request.url);
  if (url.hostname !== host) return null;
  if (url.origin !== 'https://' + host || env.ALLOW_PREVIEW_HOST === 'true') return deny(403);
  const match = resolveExperience(host);
  if (match?.tenant !== TENANT_EXPERIENCES.pendingbusiness || match.route.surface !== 'app'
      || match.route.publication !== 'application' || match.route.access !== 'roles'
      || !match.tenant.capabilities.includes('treasury')) return deny(404);
  if (env.PENDINGBUSINESS_APP_ENABLED !== 'true' || !env.APP_PENDINGBUSINESS?.fetch
      || !store?.getActiveByHostname || !env.LEADS?.fetch || !env.OWNER_AUTH_SECRET
      || !allowedOwners(env)[0] || typeof env.GREENPUT_OWNER_ID !== 'string' || !/^[a-zA-Z0-9_:-]{1,128}$/.test(env.GREENPUT_OWNER_ID)) return deny(503);
  let entry;
  try { entry = await store.getActiveByHostname(domain); } catch { return deny(503); }
  if (entry?.hostname !== domain || entry.role !== 'public_apex' || entry.customDomainActive !== true
      || entry.canonicalOrigin !== 'https://' + domain || entry.config?.status !== 'published'
      || entry.config.manifest?.siteId !== match.tenant.siteId
      || (entry.slug ?? match.tenant.siteId) !== match.tenant.siteId
      || (entry.config.slug ?? match.tenant.siteId) !== match.tenant.siteId) return deny(404);
  const c = withBrand({ brand: entry.config.manifest.brand, name: entry.config.manifest.siteName, domain });
  const read = ['GET', 'HEAD'].includes(request.method);
  const head = request.method === 'HEAD';
  const path = url.pathname;
  if (/%[0-9a-f]{2}|\/\//i.test(path)) return deny(404);
  if (/^\/internal(?:\/|$)/i.test(path)) return deny(404);
  if (read && path === '/login') return redirect(paths.login);
  if (read && path === paths.login) return page(login(c, { nonce, host, enrolled: true, paths }), nonce, head);
  if (read && path === paths.logout) {
    return page(actionPage(c, { nonce, title: 'Sign out', text: 'End your session on this site.',
      action: { href: paths.logout, label: 'Sign out' } }), nonce, head);
  }
  const scoped = { ...env, PRIVATE_HOST: host, APP: env.APP_PENDINGBUSINESS,
    OWNER_EMAILS: allowedOwners(env)[0], TEST_OWNER_EMAILS: '', OWNER_SETUP_TOKEN: undefined,
    OWNER_HANDLES: env.OWNER_HANDLES ?? 'wmd,warren' };
  if (request.method === 'POST' && [paths.auth + '/login/options', paths.auth + '/login/verify',
    paths.auth + '/logout', paths.logout].includes(path)) {
    if (request.headers.get('origin') !== url.origin) return deny(403);
    if (path === paths.auth + '/login/options') return privateResponse(await auth.authLoginOptions(c, url, scoped));
    if (path === paths.auth + '/login/verify') return privateResponse(await auth.authLoginVerify(c, url, request, scoped));
    return redirect(paths.login, buildOwnerSessionCookie('', { maxAge: 0 }));
  }
  let identity;
  try { identity = await resolveExperiencePrincipal(request, match.tenant, {
    ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID,
  }); } catch { return deny(403); }
  if (!canAccessExperience(match.tenant, host, identity)) {
    const who = await requireOwner(request, env);
    if (who.deny && who.deny !== 'read-only') {
      // A legacy cookie still receives a fresh login rather than a product view.
      if (read && !path.startsWith('/api/')) return redirect(paths.login);
      return deny(401);
    }
    return deny(403);
  }
  if (path === paths.setup && read) {
    return page(ownerSetup(c, { nonce, signedIn: true, email: allowedOwners(env)[0], paths }), nonce, head);
  }
  if (request.method === 'POST' && [paths.auth + '/register/options', paths.auth + '/register/verify'].includes(path)) {
    if (request.headers.get('origin') !== url.origin) return deny(403);
    return privateResponse(path.endsWith('/options')
      ? await auth.authRegisterOptions(c, url, request, scoped)
      : await auth.authRegisterVerify(c, url, request, scoped));
  }
  return treasuryRoute(request, env, identity);
}
