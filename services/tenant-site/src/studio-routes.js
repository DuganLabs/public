// The owner uses the existing admin session. Never infer project scope from
// query parameters, a merchant workspace, or a general admin assignment.
import { baseSecurityHeaders, htmlHeaders, withBrand } from '@duganlabs/basenative';
import { evidencePage } from '@duganlabs/basenative/evidence';
import { TENANT_EXPERIENCES, resolveExperience, canAccessExperience } from '@duganlabs/greenput/experiences';
import { resolveExperiencePrincipal } from '@duganlabs/greenput/invitations';
import { engineeringBoardsFor } from './private-hosts.js';
import { studioCosts } from './studio-costs.js';
import { studioRoutesView } from './studio-inventory.js';
import { portfolioSites, studioView, workspaceItems } from './studio.js';
import { workspaceView } from './workspaces.js';
import { adminTools } from './private-application.js';
import { fontResponse } from './font-response.js';
import { grantReviewRoute } from './grant-review.js';

const restricted = {
  'cache-control': 'private, no-store, no-transform', 'x-robots-tag': 'noindex, nofollow, noarchive',
  'referrer-policy': 'no-referrer',
};
const empty = (status, extra) => new Response(null, {
  status, headers: { ...baseSecurityHeaders(), ...restricted, ...extra },
});

export async function studioRoute(request, env, { store, nonce, editorFor }) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname === '/grant-review') return grantReviewRoute(request, env, { store, nonce });
  const font = pathname.startsWith('/_bn/fonts/');
  if (!font && !['/operations', '/operations/costs', '/operations/routes', '/costs', '/workspaces'].includes(pathname)) return null;
  const match = resolveExperience(url.hostname);
  if (match?.route.surface !== 'admin') return null;
  const { tenant, route } = match;
  if (url.origin !== 'https://' + route.hostname || env.ALLOW_PREVIEW_HOST === 'true') return empty(403);
  if (env.STUDIO_OPERATIONS_ENABLED !== 'true') return font ? null : empty(404);
  if (route.access !== 'roles' || route.publication !== 'application' || !env.GREENPUT_OWNER_ID) return empty(404);
  const studio = tenant === TENANT_EXPERIENCES.duganlabs && tenant.capabilities.includes('operations');
  const workspaces = pathname === '/workspaces';
  if (workspaces && (tenant !== TENANT_EXPERIENCES.greenput || !tenant.capabilities.includes('workspaces'))) return empty(404);
  const costs = pathname === '/operations/costs' || pathname === '/costs';
  if ((!studio && !font && !workspaces && pathname !== '/costs') || url.search
      || (costs && typeof env.STUDIO_USAGE?.getWithMetadata !== 'function')) return empty(404);
  if (!['GET', 'HEAD'].includes(request.method)) return empty(405, { allow: 'GET, HEAD' });
  if (!store?.getActiveByHostname) return empty(503);
  try {
    const entry = await store.getActiveByHostname(tenant.domain);
    if (entry?.hostname !== tenant.domain || entry.role !== 'public_apex'
        || entry.canonicalOrigin !== 'https://' + tenant.domain || entry.config?.status !== 'published'
        || entry.config.manifest?.siteId !== tenant.siteId || entry.slug !== tenant.siteId
        || (entry.config.slug ?? tenant.siteId) !== tenant.siteId) return empty(404);
    const identity = await resolveExperiencePrincipal(request, tenant, {
      ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID,
    });
    if (!identity && !request.headers.get('cookie')?.includes('dl_owner_session=')) {
      return empty(303, { location: '/login' });
    }
    if (!identity?.owner || identity.subject !== env.GREENPUT_OWNER_ID
        || !canAccessExperience(tenant, url.hostname, identity)) return empty(403);
    if (font) return fontResponse(request);
    const boards = engineeringBoardsFor(tenant, identity, env.GREENPUT_OWNER_ID);
    if (!boards) return empty(403);
    let view;
    if (workspaces) {
      if (!env.DB?.prepare) return empty(503);
      const sites = await portfolioSites(env.DB);
      view = workspaceView(await workspaceItems(sites, editorFor), {
        pathname, links: adminTools(tenant, env),
      });
    } else if (costs) {
      view = await studioCosts(env.STUDIO_USAGE, pathname === '/costs' ? { tenant } : { sites: await portfolioSites(env.DB) });
    } else if (pathname === '/operations/routes') {
      view = await studioRoutesView(env.STUDIO_USAGE, {
        costsAvailable: typeof env.STUDIO_USAGE?.getWithMetadata === 'function',
      });
    } else {
      if (!env.DB?.prepare) return empty(503);
      view = await studioView(env, boards, editorFor);
    }
    const manifest = entry.config.manifest;
    const brand = withBrand({ brand: manifest.brand, name: manifest.siteName, domain: tenant.domain });
    return new Response(request.method === 'HEAD' ? null : evidencePage(brand, { ...view, nonce, path: pathname + url.search }), {
      headers: htmlHeaders(nonce, { extra: restricted, allowFonts: true }),
    });
  } catch {
    return empty(503);
  }
}
