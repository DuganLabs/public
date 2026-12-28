// Exact owner-only application origin. The public apex and engineering board
// cannot read or mutate maintenance data.
import { allowedOwners, requireOwner } from '@duganlabs/basenative/auth/access';
import { baseSecurityHeaders, htmlHeaders } from '@duganlabs/basenative/headers';
import { buildOwnerSessionCookie } from '@duganlabs/basenative/auth/webauthn';
import { withBrand } from '@duganlabs/basenative/brand';
import { faviconSvg } from '@duganlabs/basenative/logo';
import { actionPage, login, mountPaths } from '@duganlabs/basenative/render';
import { canAccessExperience, TENANT_EXPERIENCES, resolveExperience } from '@duganlabs/greenput/experiences';
import { resolveExperiencePrincipal } from '@duganlabs/greenput/invitations';
import { createProjectStore, projectRoutes } from '@duganlabs/greenput/projects';
import { projectPage } from '@duganlabs/greenput/project-page';
import { canTransition } from '@duganlabs/pm/fsm';
import assets from '../tenants/theduganhouse/brand/assets.generated.js';

const host = 'app.theduganhouse.com';
const domain = 'theduganhouse.com';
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
function privateResponse(result, head = false) {
  const headers = new Headers(result.headers);
  for (const [key, value] of Object.entries(privateHeaders)) headers.set(key, value);
  return new Response(head ? null : result.body, { status: result.status, headers });
}
function page(body, nonce, head, script = false) {
  return new Response(head ? null : body, { headers: htmlHeaders(nonce, { allowScript: script, extra: privateHeaders }) });
}

const iconFiles = Object.freeze({
  '/favicon.ico': ['faviconIco', 'image/x-icon'],
  '/favicon-light.png': ['faviconLight', 'image/png'],
  '/favicon-dark.png': ['faviconDark', 'image/png'],
  '/apple-touch-icon.png': ['appleTouchIcon', 'image/png'],
});
function icon(request, manifest) {
  const url = new URL(request.url);
  if (url.search || !['GET', 'HEAD'].includes(request.method)) return null;
  let body, type;
  if (url.pathname === '/favicon.svg') {
    body = faviconSvg(manifest); type = 'image/svg+xml';
  } else if (Object.hasOwn(iconFiles, url.pathname)) {
    const [key, contentType] = iconFiles[url.pathname];
    body = Uint8Array.from(atob(assets[key]), c => c.charCodeAt(0)); type = contentType;
  } else return null;
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: { ...baseSecurityHeaders(), ...privateHeaders, 'content-type': type,
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" },
  });
}

export async function householdAccess(request, env, { store, auth, nonce }) {
  const url = new URL(request.url);
  if (url.hostname !== host) return null;
  if (url.origin !== 'https://' + host || env.ALLOW_PREVIEW_HOST === 'true') return deny(403);
  const match = resolveExperience(host);
  if (match?.tenant !== TENANT_EXPERIENCES.theduganhouse || match.route.surface !== 'app'
      || match.route.publication !== 'application' || match.route.access !== 'roles'
      || match.tenant.registration !== 'owner-only' || !match.tenant.capabilities.includes('household')) return deny(404);
  if (env.HOUSEHOLD_APP_ENABLED !== 'true' || !store?.getActiveByHostname || !env.OWNER_AUTH_SECRET
      || !allowedOwners(env)[0] || typeof env.GREENPUT_OWNER_ID !== 'string'
      || !/^[a-zA-Z0-9_:-]{1,128}$/.test(env.GREENPUT_OWNER_ID)) return deny(503);
  let entry;
  try { entry = await store.getActiveByHostname(domain); } catch { return deny(503); }
  if (entry?.hostname !== domain || entry.role !== 'public_apex' || entry.customDomainActive !== true
      || entry.canonicalOrigin !== 'https://' + domain || entry.config?.status !== 'published'
      || entry.config.manifest?.siteId !== match.tenant.siteId
      || (entry.slug ?? match.tenant.siteId) !== match.tenant.siteId
      || (entry.config.slug ?? match.tenant.siteId) !== match.tenant.siteId) return deny(404);
  const manifest = entry.config.manifest;
  const c = withBrand({ brand: manifest.brand, name: manifest.siteName, domain });
  const read = ['GET', 'HEAD'].includes(request.method);
  const head = request.method === 'HEAD';
  const path = url.pathname;
  if (/%[0-9a-f]{2}/i.test(path) || path.includes('//') || path.toLowerCase() === '/internal' || path.toLowerCase().startsWith('/internal/')) return deny(404);
  const mark = icon(request, manifest);
  if (mark) return mark;
  if (read && path === '/login') return redirect(paths.login);
  if (read && path === paths.login) return page(login(c, { nonce, host, enrolled: true, paths }), nonce, head, true);
  if (read && path === paths.logout) {
    return page(actionPage(c, { nonce, title: 'Sign out', text: 'End your household session.',
      action: { href: paths.logout, label: 'Sign out' }, home: '/projects' }), nonce, head);
  }

  const scoped = { ...env, PRIVATE_HOST: host, APP: undefined, OWNER_EMAILS: allowedOwners(env)[0],
    TEST_OWNER_EMAILS: '', OWNER_SETUP_TOKEN: undefined };
  if (request.method === 'POST' && [paths.auth + '/login/options', paths.auth + '/login/verify',
    paths.auth + '/logout', paths.logout].includes(path)) {
    if (request.headers.get('origin') !== url.origin) return deny(403);
    if (path === paths.auth + '/logout' || path === paths.logout) {
      return redirect(paths.login, buildOwnerSessionCookie('', { maxAge: 0 }));
    }
    if (!env.LEADS?.fetch) return deny(503);
    return privateResponse(path.endsWith('/options')
      ? await auth.authLoginOptions(c, url, scoped)
      : await auth.authLoginVerify(c, url, request, scoped));
  }
  let identity;
  try {
    identity = await resolveExperiencePrincipal(request, match.tenant, {
      ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID,
    });
  } catch { return deny(403); }
  if (!canAccessExperience(match.tenant, host, identity)) {
    const who = await requireOwner(request, env);
    if (who.deny && who.deny !== 'read-only') {
      if (read && !path.startsWith('/api/')) return redirect(paths.login);
      return deny(401);
    }
    return deny(403);
  }
  if (identity?.verified !== true || identity.owner !== true || identity.subject !== env.GREENPUT_OWNER_ID) return deny(403);
  const db = env.HOUSEHOLD_DB;
  if (!db?.prepare || db === env.DB || db === env.GREENPUT_DB) return deny(503);
  if (read && ['/', '/owner'].includes(path)) return redirect('/projects');
  if (path !== '/projects' && path !== '/api/projects' && !path.startsWith('/api/projects/')) return deny(404);
  const projectStore = createProjectStore(db, { canTransition, registry: TENANT_EXPERIENCES, household: true });
  const options = { tenant: match.tenant, principal: identity, store: projectStore, manifest, nonce, household: true };
  if (path === '/projects') return projectPage(request, options);
  const result = await projectRoutes(request, options);
  return result ? privateResponse(result, head) : deny(404);
}