// Attached only to privateApplication's authenticated household slot.
// Never use a publishing, game or business database for private maintenance.
import { baseSecurityHeaders, json } from '@duganlabs/basenative';
import { TENANT_EXPERIENCES, canAccessExperience } from '@duganlabs/greenput/experiences';
import { projectPage } from '@duganlabs/greenput/project-page';
import { createProjectStore, projectRoutes } from '@duganlabs/greenput/projects';
import { canTransition } from '@duganlabs/pm/fsm';
import { renewalPage } from './renewals.js';
import { faviconSvg } from '@duganlabs/basenative/logo';
import assets from '../tenants/theduganhouse/brand/assets.generated.js';

// Static household marks contain no private data and do not touch a store.
// Serve only the exact branded asset paths under the authenticated app slot.
const iconFiles=Object.freeze({
  '/favicon.ico':['faviconIco','image/x-icon'],
  '/favicon-light.png':['faviconLight','image/png'],
  '/favicon-dark.png':['faviconDark','image/png'],
  '/apple-touch-icon.png':['appleTouchIcon','image/png'],
});
function householdIcon(request,manifest) {
  const url=new URL(request.url);
  if(url.search||!['GET','HEAD'].includes(request.method)) return null;
  let body,type;
  if(url.pathname==='/favicon.svg'){body=faviconSvg(manifest);type='image/svg+xml';}
  else if(Object.hasOwn(iconFiles,url.pathname)){
    const [key,contentType]=iconFiles[url.pathname];body=Uint8Array.from(atob(assets[key]),c=>c.charCodeAt(0));type=contentType;
  } else return null;
  return new Response(request.method==='HEAD'?null:body,{headers:{...baseSecurityHeaders(),'content-type':type,
    'cache-control':'private,no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex,nofollow,noarchive',
    'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'"}});
}

export async function householdProjects(request, env, { tenant, principal, manifest, nonce }) {
  const url = new URL(request.url);
  if (env.HOUSEHOLD_APP_ENABLED !== 'true' || env.ALLOW_PREVIEW_HOST === 'true'
      || url.origin !== 'https://app.theduganhouse.com' || tenant !== TENANT_EXPERIENCES.theduganhouse
      || manifest?.siteId !== tenant.siteId || !principal?.owner || !env.GREENPUT_OWNER_ID
      || principal.subject !== env.GREENPUT_OWNER_ID || !canAccessExperience(tenant, url.hostname, principal)) {
    return json({ ok: false, error: 'forbidden' }, 403);
  }
  const icon=householdIcon(request,manifest);
  if(icon)return icon;
  const path = url.pathname;
  if (['/', '/owner'].includes(path) && ['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 303, headers: {
      ...baseSecurityHeaders(), location: '/projects', 'cache-control': 'private, no-store',
      'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow, noarchive',
    } });
  }
  if (path === '/renewals') return renewalPage(request,env,{tenant,principal,manifest,nonce,registry:TENANT_EXPERIENCES});
  if (path !== '/projects' && path !== '/api/projects' && !path.startsWith('/api/projects/')) return null;
  const db = env.HOUSEHOLD_DB;
  if (!db?.prepare || db === env.DB || db === env.GREENPUT_DB || db === env.GAME_DB) {
    return json({ ok: false, error: 'projects-unavailable' }, 503);
  }
  const store = createProjectStore(db, { canTransition, household: true });
  const options = { tenant, principal, store, manifest, nonce, household: true, renewals: env.HOUSEHOLD_RENEWALS_ENABLED === 'true' };
  return path === '/projects' ? projectPage(request, options) : projectRoutes(request, options);
}
