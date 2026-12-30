// Shared gate for optional product adapters. Each client retains its own
// application handler and data binding. Do not forward unmatched requests.
import { baseSecurityHeaders, buildOwnerSessionCookie, htmlHeaders, json, withBrand } from '@duganlabs/basenative';
import { login, actionPage, mountPaths, OWNER_PATHS } from '@duganlabs/basenative/render';
import { canAccessExperience, resolveExperience, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { tenantSessionRoutes } from '@duganlabs/greenput/handoff';
import { resolveExperiencePrincipal } from '@duganlabs/greenput/invitations';
import { fontResponse } from './font-response.js';
import { faviconSvg, greenputIconPath } from '@duganlabs/basenative/logo';
import { siteIcon } from './private-hosts.js';
import { tenantOverview } from './overview.js';
import { providerGrantsConfigured, providerGrantsPage, providerMapped } from './provider-grants.js';
import { jobScheduleConfigured, jobSchedulePage } from './job-schedule.js';
import { servicePermissionsPage } from './service-permissions.js';
import { serviceRequestsPage } from './service-requests.js';
import { estimatesConfigured, requestAccountConfigured, serviceEstimatePage } from './service-estimates.js';
import { listingClaimsPage } from './listing-claims.js';
import { archiveAdmin } from './archive.js';
import { activeEntry, registrationContext } from './registration-routes.js';
import { frameworkConfigured, frameworkReviewPage } from './framework-review.js';
import { reviewProjectInquiries, inquiriesConfigured } from './project-inquiries.js';
import { releasePolicy } from './publication-access.js';

const headers = {
  'cache-control': 'private, no-store, no-transform', 'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow, noarchive',
};
// Login documents already name these public, bundled brand files. Keep the
// exact allowlist inside the enabled canonical admin or request account gate; no sessions.
const adminIconTypes = Object.freeze({
  '/favicon.svg': 'image/svg+xml', '/favicon.ico': 'image/x-icon',
  '/favicon-light.png': 'image/png', '/favicon-dark.png': 'image/png',
  '/apple-touch-icon.png': 'image/png',
});
function redirect(location, cookie) {
  return new Response(null, {status:303, headers:{...baseSecurityHeaders(), ...headers, location,
    ...(cookie ? {'set-cookie':cookie} : {})}});
}
function fail(status, error) {
  const response = json({ok:false,error}, status);
  for (const [key,value] of Object.entries(headers)) response.headers.set(key,value);
  return response;
}

export function applicationKind(tenant, route, env) {
  if (route.publication !== 'application' || route.access !== 'roles') return null;
  if (route.surface === 'app' && tenant.siteId === 'theduganhouse'
    && route.hostname === 'app.theduganhouse.com' && tenant.capabilities.includes('household')
    && env.HOUSEHOLD_APP_ENABLED === 'true') return 'household';
  return null;
}

// Use the parent domain for existing owner passkeys. Other products' stores
// must never participate in the admin or household sign-in ceremony.
function passkeyEnv(env, host) {
  return {...env, PRIVATE_HOST:host, APP:undefined, OWNER_HANDLES:env.OWNER_HANDLES ?? ''};
}

function adminTools(tenant, env) {
  const links = [];
  if (env.GREENPUT_GRANT_REVIEW_ENABLED === 'true' && tenant === TENANT_EXPERIENCES.greenput) {
    links.push({href:'/grant-review',label:'Grant activity'});
  }
  if (env.GREENPUT_PROVISIONING_ENABLED === 'true' && tenant.siteId === 'greenput') {
    links.push({href:'/provision',label:'Prepare site'});
  }
  if (env.GREENPUT_ENGINEERING_ENABLED === 'true' && tenant.projectMode === 'engineering') {
    links.push({href:'/projects',label:'Projects'});
  }
  if (env.STUDIO_OPERATIONS_ENABLED === 'true') {
    if (tenant === TENANT_EXPERIENCES.greenput && tenant.capabilities.includes('workspaces')) links.push({href:'/workspaces',label:'Workspaces'});
    if (tenant.siteId === 'duganlabs') links.push({href:'/operations',label:'Operations'});
    if (typeof env.STUDIO_USAGE?.getWithMetadata === 'function') links.push({href:'/costs',label:'Costs'});
  }
  if (frameworkConfigured(env,tenant)) links.push({href:'/releases',label:'Framework releases'},{href:'/framework-components',label:'Component review'});
  if (env.GREENPUT_TEAM_REVIEW_ENABLED === 'true' && tenant.siteId === 'basenative') {
    links.push({href:'/team',label:'Team'});
  }
  if (inquiriesConfigured(env, tenant)) links.push({href:'/inquiries',label:'Project inquiries'});
  if (jobScheduleConfigured(env, tenant)) links.push({href:'/jobs',label:'Job schedule'});
  const release = releasePolicy(env, tenant.siteId);
  if (env.WARRENMD_ARCHIVE_ENABLED === 'true' && tenant === TENANT_EXPERIENCES.warrenmd && release.configured && release.launch) links.push({href:'/archive',label:'Archive materials'});
  if (env.VISITNORTHWOOD_CLAIMS_ENABLED === 'true' && tenant === TENANT_EXPERIENCES.visitnorthwood && tenant.registration === 'owner-only' && tenant.capabilities.includes('directory')) links.push({href:'/claims',label:'Listing claims'});
  if (estimatesConfigured(env, TENANT_EXPERIENCES, tenant)) {
    links.push({href:'/services',label:'Service estimates'});
    if (providerMapped(env,tenant,TENANT_EXPERIENCES)) links.push({href:'/service-readiness',label:'Service readiness'});
  }
  if (providerGrantsConfigured(env, tenant)) links.push({href:'/provider-grants',label:'Provider grants'});
  if (env.GREENPUT_OVERVIEW_ENABLED === 'true') links.unshift({href:'/overview',label:'Overview'});
  return links;
}

export { adminTools };

// Supplying an adapter is required in addition to the product's opt-in.
// The caller provides only handlers shipped in this build. Session APIs
// and invite redemption continue to use registrationRoute.
export async function privateApplication(request, env, {store, auth, nonce, editorFor, adapters = {}}) {
  const url = new URL(request.url);
  const match = resolveExperience(url.hostname);
  if (!match) return null;
  const {tenant,route} = match;
  const admin = route.surface === 'admin' && route.access === 'roles' && route.publication === 'application';
  const account = route.hostname === 'account.hipowerinc.com' && route.surface === 'account'
    && route.access === 'roles' && route.publication === 'application'
    && requestAccountConfigured(env, TENANT_EXPERIENCES, tenant);
  const kind = admin ? 'admin' : account ? 'account' : applicationKind(tenant, route, env);
  const links = admin ? adminTools(tenant,env) : [];
  if (!kind || (admin ? !links.length : !account && typeof adapters[kind] !== 'function')) return null;
  if (admin && url.origin !== 'https://' + route.hostname) return fail(404,'not-found');
  if (env.ALLOW_PREVIEW_HOST === 'true' || url.origin !== 'https://' + route.hostname) return fail(403,'forbidden');
  const paths = admin || account ? OWNER_PATHS : mountPaths('/owner');
  const read = request.method === 'GET' || request.method === 'HEAD';
  const {pathname} = url;
  // T4BS already has its own dedicated, separately gated brand handler.
  const iconPath = tenant.siteId === 'greenput' ? greenputIconPath(pathname) : pathname;
  const publicAdminIcon = (admin || account) && tenant.siteId !== 't4bs'
    && read && !url.search && Object.hasOwn(adminIconTypes, iconPath);
  const overview = admin && pathname === '/overview' && links.some(link => link.href === pathname);
  const archive = admin && (pathname === '/archive' || pathname.startsWith('/archive/')) && links.some(link=>link.href==='/archive');
  const claims = admin && pathname === '/claims' && links.some(link=>link.href===pathname);
  const provider = admin && pathname === '/provider-grants' && links.some(link => link.href === pathname);
  const inquiries = admin && pathname === '/inquiries' && links.some(link => link.href === pathname);
  const jobs = admin && pathname === '/jobs' && links.some(link => link.href === pathname);
  const framework = admin && ['/releases','/framework-components'].includes(pathname) && links.some(link => link.href === pathname);
  const readiness = admin && pathname === '/service-readiness' && links.some(link => link.href === pathname);
  const estimates = readiness || (admin && (pathname === '/services' || pathname.startsWith('/services/'))
    && links.some(link => link.href === '/services'));
  if (admin && !publicAdminIcon && !overview && !provider && !estimates && !jobs && !framework && !claims && !archive && !inquiries && !['/',paths.login,paths.logout].includes(pathname)
    && !pathname.startsWith(paths.auth + '/') && !pathname.startsWith('/_bn/fonts/')) return null;
  try {
    if (!env.GREENPUT_OWNER_ID || !store?.getActiveByHostname) return fail(503,'unavailable');
    const entry = await activeEntry(store, tenant);
    const manifest = entry?.config.manifest;
    if (!manifest) return fail(404,'unknown-site');
    const brand = withBrand({brand:manifest.brand, name:manifest.siteName, domain:tenant.domain});
    if (publicAdminIcon) {
      if (manifest.brand?.mark !== tenant.siteId) return fail(404, 'not-found');
      const svg = iconPath === '/favicon.svg';
      const file = svg ? faviconSvg(brand) : siteIcon(tenant.siteId, iconPath);
      if (!file) return fail(404, 'not-found');
      return new Response(request.method === 'HEAD' ? null : file, { headers: {
        ...baseSecurityHeaders(), ...headers, 'content-type': adminIconTypes[iconPath],
        ...(svg ? { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } : {}),
      }});
    }
    const assets = (!admin && !account && fontResponse(request, '/owner')) || fontResponse(request);
    if (assets) return assets;
    const page = body => new Response(request.method === 'HEAD' ? null : body, {
      headers:htmlHeaders(nonce,{allowScript:true,allowFonts:true,extra:headers}),
    });
    const context = async () => ({
      ...await registrationContext(env,TENANT_EXPERIENCES), registry:TENANT_EXPERIENCES,
      tenant, sessionKey:env.GREENPUT_HANDOFF_KEY, adminEnabled:env.GREENPUT_ADMIN_HANDOFF_ENABLED === 'true',
    });
    if (!admin && !account && read && pathname === '/login') return redirect(paths.login);
    // A separate host sign-in may interrupt review. Resume only a fixed,
    // local, read-only destination, never a command or an arbitrary URL.
    const resumable = path => account
      ? /^\/requests(?:\/estimate\/[a-z][a-z0-9-]{0,63}\/[a-f0-9]{64})?$/.test(path)
      : admin && (links.some(link => link.href === path)
        || (links.some(link => link.href === '/services') && /^\/services\/[a-z][a-z0-9-]{0,63}$/.test(path)));
    if (read && pathname === paths.login) {
      if (url.search && !(url.searchParams.size === 1 && resumable(url.searchParams.get('next')))) {
        return redirect(paths.login);
      }
      return page(login(brand,{nonce,host:url.hostname,enrolled:true,paths}));
    }
    if (read && pathname === paths.logout) return page(actionPage(brand,{
      nonce,title:'Sign out',text:'End your session on this site.',home:'https://' + tenant.domain + '/',
      action:{href:paths.logout,label:'Sign out'},
    }));
    const loginOptions = pathname === paths.auth + '/login/options';
    const loginVerify = pathname === paths.auth + '/login/verify';
    const logout = pathname === paths.logout || pathname === paths.auth + '/logout';
    if (loginOptions || loginVerify || logout) {
      if (request.method !== 'POST') return fail(405,'method-not-allowed');
      if (request.headers.get('origin') !== url.origin || url.search) return fail(403,'forbidden');
      if (logout) {
        const response = redirect(paths.login,buildOwnerSessionCookie('',{maxAge:0}));
        if (admin && tenant.registration === 'invite-only' && request.headers.get('cookie')?.includes('__Host-gp-tenant=')) {
          const session = await tenantSessionRoutes(new Request(url.origin + '/api/session/logout',
            {method:'POST',headers:request.headers}),await context());
          if (!session?.headers.has('set-cookie')) return fail(503,'session-unavailable');
          response.headers.append('set-cookie',session.headers.get('set-cookie'));
        }
        return response;
      }
      const scoped = passkeyEnv(env,url.hostname);
      return loginOptions ? await auth.authLoginOptions(brand,url,scoped)
        : await auth.authLoginVerify(brand,url,request,scoped);
    }
    if (admin && pathname === '/' && tenant.siteId === 'basenative' && env.GREENPUT_TEAM_REVIEW_ENABLED === 'true') {
      return null; // The delegated team selector owns its dashboard and checks the live assignment.
    }
    if (pathname.startsWith(paths.auth + '/') || pathname === paths.setup) return fail(404,'not-found');
    const principal = await resolveExperiencePrincipal(request,tenant,{
      ownerEnv:env, ownerSubject:env.GREENPUT_OWNER_ID,
    });
    if (!canAccessExperience(tenant, url.hostname, principal)) {
      if (!principal && !request.headers.get('cookie')?.includes('dl_owner_session=')) {
        if (read && !pathname.startsWith('/api/')) {
          const resume = (account || estimates) && !url.search && resumable(pathname);
          return redirect(resume ? paths.login + '?next=' + encodeURIComponent(pathname) : paths.login);
        }
        return fail(401,'sign-in-required');
      }
      return fail(403,'forbidden');
    }
    if (!principal.owner || principal.subject !== env.GREENPUT_OWNER_ID) return fail(403,'forbidden');
    if (account) {
      const scope = {tenant, registry:TENANT_EXPERIENCES, identity:principal, entry, manifest, nonce};
      return ['/', '/actions'].includes(pathname)
        ? await servicePermissionsPage(request, env, scope)
        : await serviceRequestsPage(request, env, scope);
    }
    if (admin) {
      if (inquiries) return await reviewProjectInquiries(request,env,{entry,tenant,registry:TENANT_EXPERIENCES,principal,manifest,nonce});
      if (jobs) return await jobSchedulePage(request, env, {
        entry, tenant, registry: TENANT_EXPERIENCES, principal, manifest, nonce,
      });
      if (archive) return await archiveAdmin(request,env,{tenant,registry:TENANT_EXPERIENCES,entry,principal,manifest,nonce});
      if (framework) return frameworkReviewPage(request,env,{tenant,principal,brand,nonce});
      if (claims) return await listingClaimsPage(request, env, { tenant, registry:TENANT_EXPERIENCES, principal, entry, manifest, nonce });
      if (estimates) return await serviceEstimatePage(request, env, { entry, tenant, principal, nonce });
      if (provider) return await providerGrantsPage(request, env, {
        tenant, registry: TENANT_EXPERIENCES, principal, manifest, nonce,
      });
      if (overview && !url.search) {
        if (!read) return fail(405,'method-not-allowed');
        return await tenantOverview(tenant,env,{links,brand,nonce,entry,editorFor,head:request.method === 'HEAD'});
      }
      if (!read || url.search) return fail(404,'not-found');
      return page(actionPage(brand,{nonce,title:'Administration',text:'Choose a workspace.',links:[
        ...links,{href:paths.logout,label:'Sign out'},
      ],home:'https://' + tenant.domain + '/'}));
    }
    return await adapters[kind](request,env,{tenant,route,principal,manifest,nonce,registry:TENANT_EXPERIENCES})
      ?? fail(404,'not-found');
  } catch {
    return fail(503,'unavailable');
  }
}
