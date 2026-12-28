// Attached only to privateApplication's authenticated household slot.
// Never use a publishing, game or business database for private maintenance.
import { baseSecurityHeaders, json } from '@duganlabs/basenative';
import { TENANT_EXPERIENCES, canAccessExperience } from '@duganlabs/greenput/experiences';
import { projectPage } from '@duganlabs/greenput/project-page';
import { createProjectStore, projectRoutes } from '@duganlabs/greenput/projects';
import { canTransition } from '@duganlabs/pm/fsm';

export async function householdProjects(request, env, { tenant, principal, manifest, nonce }) {
  const url = new URL(request.url);
  if (env.HOUSEHOLD_APP_ENABLED !== 'true' || env.ALLOW_PREVIEW_HOST === 'true'
      || url.origin !== 'https://app.theduganhouse.com' || tenant !== TENANT_EXPERIENCES.theduganhouse
      || manifest?.siteId !== tenant.siteId || !principal?.owner || !env.GREENPUT_OWNER_ID
      || principal.subject !== env.GREENPUT_OWNER_ID || !canAccessExperience(tenant, url.hostname, principal)) {
    return json({ ok: false, error: 'forbidden' }, 403);
  }
  const path = url.pathname;
  if (['/', '/owner'].includes(path) && ['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 303, headers: {
      ...baseSecurityHeaders(), location: '/projects', 'cache-control': 'private, no-store',
      'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow, noarchive',
    } });
  }
  if (path !== '/projects' && path !== '/api/projects' && !path.startsWith('/api/projects/')) return null;
  const db = env.HOUSEHOLD_DB;
  if (!db?.prepare || db === env.DB || db === env.GREENPUT_DB || db === env.GAME_DB) {
    return json({ ok: false, error: 'projects-unavailable' }, 503);
  }
  const store = createProjectStore(db, { canTransition, household: true });
  const options = { tenant, principal, store, manifest, nonce, household: true };
  return path === '/projects' ? projectPage(request, options) : projectRoutes(request, options);
}
