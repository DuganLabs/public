import { json } from '@duganlabs/basenative/headers';
import { TENANT_EXPERIENCES, resolveExperience } from '@duganlabs/greenput/experiences';
import { createRegistrationStore, invitationLeadSource, registrationRoutes } from '@duganlabs/greenput/invitations';
import { tenantSessionRoutes } from '@duganlabs/greenput/handoff';

const fail = (status, error) => json({ ok: false, error }, status);

async function registrationContext(env, registry) {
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

// Match only the existing registration and handoff paths. Resolve the
// published apex independently of the role policy, never from form data.
export async function registrationRoute(request, env, { store, registry = TENANT_EXPERIENCES } = {}) {
  const url = new URL(request.url);
  const registration = url.pathname.startsWith('/api/registration/');
  if (!registration && !url.pathname.startsWith('/api/session/')) return null;
  const match = resolveExperience(url.hostname, registry);
  if (!match || !['account', 'admin', 'play', 'api'].includes(match.route.surface)) return null;
  const { tenant, route } = match;
  if (url.origin !== 'https://' + route.hostname || env.ALLOW_PREVIEW_HOST === 'true') return fail(403, 'forbidden');
  if (route.access !== 'roles' || route.publication !== 'application'
    || (registration && (tenant.siteId !== 'greenput' || !['account', 'api'].includes(route.surface)))) {
    return fail(404, 'not-found');
  }
  if (!store?.getActiveByHostname) return fail(503, 'unavailable');
  try {
    const entry = await store.getActiveByHostname(tenant.domain);
    if (entry?.hostname !== tenant.domain || entry.role !== 'public_apex'
        || entry.canonicalOrigin !== 'https://' + tenant.domain || entry.config?.status !== 'published'
        || entry.config.manifest?.siteId !== tenant.siteId
        || (entry.slug ?? tenant.siteId) !== tenant.siteId
        || (entry.config.slug ?? tenant.siteId) !== tenant.siteId) return fail(404, 'unknown-site');
    const context = await registrationContext(env, registry);
    if (registration) return await registrationRoutes(request, { ...context, registry }) ?? fail(404, 'not-found');
    return await tenantSessionRoutes(request, {
      ...context, tenant, registry, sessionKey: env.GREENPUT_HANDOFF_KEY,
      adminEnabled: env.GREENPUT_ADMIN_HANDOFF_ENABLED === 'true',
    }) ?? fail(404, 'not-found');
  } catch {
    return fail(503, 'unavailable');
  }
}
