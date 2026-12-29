import { json } from '@duganlabs/basenative/headers';
import { TENANT_EXPERIENCES, resolveExperience } from '@duganlabs/greenput/experiences';
import { createRegistrationStore, invitationLeadSource, registrationRoutes, resolveExperiencePrincipal } from '@duganlabs/greenput/invitations';
import { singleCookie } from '../../../libs/greenput/src/portal-session.js';
import { tenantSessionRoutes } from '@duganlabs/greenput/handoff';
import { administrationPage, enrollmentPage, roleReviewRequest, teamPage } from '@duganlabs/greenput/enrollment';
import { accountStatus, accountStatusRequest } from '../../../libs/greenput/src/account-status.js';
import { dormantReaderPage } from '../../../libs/greenput/src/reader-interface.js';
import { getDsarRequest } from '../../../libs/greenput/src/dsar.js';
import { fontResponse } from './font-response.js';
import { serviceRequestSummary } from './service-requests.js';
import { releasePolicy } from './publication-access.js';

import { invitedPlayerClaim } from './t4bs-player-claim.js';
import { isT4bsMembershipPath, t4bsMembership } from './t4bs-membership.js';
import { isT4bsWaitlistPath, t4bsWaitlist } from './t4bs-waitlist.js';
import { t4bsEnrollment } from './t4bs-enrollment.js';
import { t4bsOwnerLogin, t4bsOwnerPaths } from './t4bs-owner-login.js';

export function isT4bsRoute(url) {
  return (url.hostname === 'account.greenput.com' && ['/join/t4bs', '/join/t4bs/invitations'].includes(url.pathname)) ||
    (url.hostname === 'admin.t4bs.com' && isT4bsWaitlistPath(url.pathname)) ||
    (url.hostname === 'account.t4bs.com' && isT4bsMembershipPath(url.pathname)) ||
    (url.hostname === 'play.t4bs.com' && (url.pathname === '/api/play/access' || t4bsOwnerPaths.has(url.pathname)));
}

const fail = (status, error) => json({ ok: false, error }, status);

export { roleReviewRequest, accountStatusRequest };
export function readerRequest(url) {
  return url.hostname === 'account.greenput.com' && (url.pathname === '/reader' || url.pathname.startsWith('/reader/'));
}

async function roleReview(request, env, options) {
  const url = new URL(request.url);
  if (url.search) return fail(404, 'not-found');
  if (url.pathname.startsWith('/_bn/fonts/')) return fontResponse(request) ?? fail(404, 'not-found');
  if (!options.portal || !options.store || !options.recipientKey) return fail(503, 'unavailable');
  if (options.tenant.siteId === 'greenput') return enrollmentPage(request, options);
  const principal = await resolveExperiencePrincipal(request, options.tenant, {
    ...options, ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID,
  });
  const context = { ...options, principal, brandHref: '/' };
  if (url.pathname === '/team') return teamPage(request, context);
  return administrationPage(request, context);
}

export async function registrationContext(env, registry) {
  if (!env.GREENPUT_DB || !env.GREENPUT_SESSIONS) return {};
  const portal = { DB: env.GREENPUT_DB, SESSIONS: env.GREENPUT_SESSIONS };
  let recipientKey;
  if (typeof env.INVITATION_KEY === 'string' && env.INVITATION_KEY.length >= 32) {
    recipientKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.INVITATION_KEY),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign','verify']);
  }
  return { portal, recipientKey, store: createRegistrationStore(portal.DB, {
    registry, recipientKey, ...invitationLeadSource(env.LEADS),
    waitlistOwner: env.T4BS_WAITLIST_REVIEW_ENABLED === 'true' && typeof env.LEADS?.fetch === 'function'
      ? env.GREENPUT_OWNER_ID : undefined,
  }) };
}

export async function activeEntry(store, tenant) {
  const entry = await store.getActiveByHostname(tenant.domain);
  if (entry?.hostname !== tenant.domain || entry.role !== 'public_apex'
      || entry.canonicalOrigin !== 'https://' + tenant.domain || entry.config?.status !== 'published'
      || entry.config.manifest?.siteId !== tenant.siteId
      || (entry.slug ?? tenant.siteId) !== tenant.siteId
      || (entry.config.slug ?? tenant.siteId) !== tenant.siteId) return null;
  return entry;
}

export async function activeManifest(store, tenant) {
  const entry = await activeEntry(store, tenant);
  return entry?.config.manifest ?? null;
}

// Match only the existing registration and handoff paths. Resolve the
// published apex independently of the role policy, never from form data.
export async function registrationRoute(request, env, { store, registry = TENANT_EXPERIENCES } = {}) {
  const url = new URL(request.url);
  const registration = url.pathname.startsWith('/api/registration/');
  const review = roleReviewRequest(url, env);
  const status = accountStatusRequest(url, env);
  const reader = readerRequest(url);
  const playAccess = url.pathname === '/api/play/access';
  const t4bs = isT4bsRoute(url);
  if (!reader && !status && !review && !registration && !t4bs && !url.pathname.startsWith('/api/session/')) return null;
  const match = resolveExperience(url.hostname, registry);
  if (!match || !['account', 'admin', 'play', 'api'].includes(match.route.surface)) return null;
  const { tenant, route } = match;
  if (url.origin !== 'https://' + route.hostname || env.ALLOW_PREVIEW_HOST === 'true') return fail(403, 'forbidden');
  if (route.access !== 'roles' || route.publication !== 'application'
    || (registration && (tenant.siteId !== 'greenput' || !['account', 'api'].includes(route.surface)))) {
    return fail(404, 'not-found');
  }
  if (reader && (registry !== TENANT_EXPERIENCES || tenant !== TENANT_EXPERIENCES.greenput ||
      env.GREENPUT_READER_ENABLED !== 'true' || env.GREENPUT_DSAR_MODE !== 'reviewed' ||
      env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED !== 'true')) return fail(404, 'not-found');
  if (!store?.getActiveByHostname) return fail(503, 'unavailable');
  try {
    const manifest = await activeManifest(store, tenant);
    if (!manifest) return fail(404, 'unknown-site');
    const context = await registrationContext(env, registry);
    if (reader) {
      const identity = await resolveExperiencePrincipal(request, tenant, {
        ...context, ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID,
      });
      const resolveReaderPublication = async site => {
        const release = registry[site];
        const policy = releasePolicy(env, site);
        return release ? { entry: await store.getActiveByHostname(release.domain),
          publicationSite: policy.configured ? site : null, launchSite: policy.launch ? site : null } : null;
      };
      const email = env.GREENPUT_READER_EMAIL_ENABLED === 'true' && typeof env.LEADS?.fetch === 'function';
      return await dormantReaderPage(request, env, { tenant, identity, manifest, resolveReaderPublication,
        lookupReaderSubject: email ? uid => getDsarRequest(env.LEADS, uid) : undefined,
        readerTransport: email ? request => env.LEADS.fetch(request) : undefined,
        nonce: crypto.randomUUID().replaceAll('-', '') });
    }
    if (status) {
      if (url.pathname.startsWith('/_bn/fonts/')) return fontResponse(request) ?? fail(404, 'not-found');
      const identity = await resolveExperiencePrincipal(request, tenant, {
        ...context, ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID,
      });
      const loadServiceSummary = request.method === 'GET' && url.pathname === '/' && registry === TENANT_EXPERIENCES
        ? connections => serviceRequestSummary(env, { registry, identity, siteStore: store }, connections)
        : undefined;
      return await accountStatus(request, env, { tenant, identity, manifest, loadServiceSummary, nonce: crypto.randomUUID().replaceAll('-', '') });
    }
    if (t4bs && env.T4BS_PLAY_ENABLED !== 'true') return fail(404, 'not-found');
    if (t4bs && url.hostname === 'account.greenput.com') return await t4bsEnrollment(request, { ...context, registry, sessionKey: env.GREENPUT_HANDOFF_KEY });
    if (t4bs && url.hostname === 'admin.t4bs.com') return await t4bsWaitlist(request, env, { ...context, tenant, registry, sessionKey: env.GREENPUT_HANDOFF_KEY });
    if (t4bs && url.hostname === 'account.t4bs.com') return await t4bsMembership(request, env, { ...context, tenant, registry, sessionKey: env.GREENPUT_HANDOFF_KEY });
    if (t4bs && !playAccess) return await t4bsOwnerLogin(request, env, { ...context, tenant, registry, sessionKey: env.GREENPUT_HANDOFF_KEY });
    if (playAccess) {
      if (tenant.siteId !== 't4bs' || route.hostname !== 'play.t4bs.com' || env.T4BS_PLAY_ENABLED !== 'true') return fail(404, 'not-found');
      return await playPrincipal(request, env, tenant, context);
    }
    if (review) return await roleReview(request, env, {
      ...context, tenant, registry, sessionKey: env.GREENPUT_HANDOFF_KEY, manifest,
      nonce: crypto.randomUUID().replaceAll('-', ''), adminEnabled: env.GREENPUT_ADMIN_HANDOFF_ENABLED === 'true',
      teamEnabled: env.GREENPUT_TEAM_REVIEW_ENABLED === 'true',
    });
    if (registration) return await registrationRoutes(request, { ...context, registry }) ?? fail(404, 'not-found');
    return await tenantSessionRoutes(request, {
      ...context, tenant, registry, sessionKey: env.GREENPUT_HANDOFF_KEY,
      adminEnabled: env.GREENPUT_ADMIN_HANDOFF_ENABLED === 'true',
    }) ?? fail(404, 'not-found');
  } catch {
    return fail(503, 'unavailable');
  }
}

// The original verified invitation grant is the stable player identity. This
// path never accepts a player identifier or role asserted by the browser.
async function playPrincipal(request, env, tenant, context) {
  const url = new URL(request.url);
  if (url.search || url.origin !== 'https://play.t4bs.com') return fail(404, 'not-found');
  if (request.method !== 'GET') return fail(405, 'method-not-allowed');
  const ownerCookie = singleCookie(request, 'dl_owner_session');
  const tenantCookie = singleCookie(request, '__Host-gp-tenant');
  if (!ownerCookie && !tenantCookie) return fail(403, 'forbidden');
  // A direct request may contain unrelated headers/cookies. Only the two
  // host-local credentials can reach the existing identity resolver.
  const credentials = [ownerCookie && 'dl_owner_session=' + ownerCookie,
    tenantCookie && '__Host-gp-tenant=' + tenantCookie].filter(Boolean).join('; ');
  const identity = await resolveExperiencePrincipal(new Request(request.url, { headers: { cookie: credentials } }), tenant, {
    ...context, ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID, sessionKey: env.GREENPUT_HANDOFF_KEY,
  });
  if (!identity?.verified) return fail(403, 'forbidden');
  const respond = body => {
    const result = json(body);
    result.headers.set('cache-control', 'private, no-store');
    result.headers.set('x-robots-tag', 'noindex, nofollow');
    return result;
  };
  if (identity.owner === true && identity.subject === env.GREENPUT_OWNER_ID) return respond({ access: 'owner' });
  if (!env.GREENPUT_DB?.prepare) return fail(503, 'unavailable');
  const claim = await invitedPlayerClaim(env, identity);
  if (!claim) return fail(403, 'forbidden');
  return respond({ access: 'player', player: claim });
}
