import { allowedOwners, requireOwner } from '@duganlabs/basenative/auth/access';
import { resolveExperience, tenantExperience, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';

// Existing public release gates also protect registration and delivery adapters.
// A CMS grant never supplies either of these settings.
export function releasePolicy(env, siteId) {
  return {
    configured: Boolean(siteId) && env.TENANT_PUBLICATION_SITE === siteId,
    launch: Boolean(siteId) && env.TENANT_LAUNCH_SITE === siteId,
  };
}

export function publicationTarget(entry) {
  const { hostname, canonicalOrigin, tenantId, slug: siteId, role, config } = entry ?? {};
  if (role !== 'private_owner' || config?.status !== 'published' || !siteId ||
      config.manifest?.siteId !== siteId || config.slug !== siteId || config.tenantId !== tenantId ||
      !Number.isSafeInteger(tenantId) || tenantId < 1 || typeof canonicalOrigin !== 'string') return null;
  const apex = URL.parse(canonicalOrigin);
  if (!apex || apex.protocol !== 'https:' || apex.origin !== canonicalOrigin || apex.port ||
      hostname !== 'private.' + apex.hostname) return null;
  const registered = tenantExperience(siteId);
  if ((registered && registered.domain !== apex.hostname) ||
      (!registered && Object.values(TENANT_EXPERIENCES).some(({ domain }) =>
        apex.hostname === domain || apex.hostname.endsWith('.' + domain))) ||
      [apex.hostname, hostname].some(host => {
        const match = resolveExperience(host);
        return match && match.tenant !== registered;
      })) return null;
  return { tenantId, siteId, ownerHost: hostname, apexHost: apex.hostname };
}

// authorizePublishing(request, target, env) may return a current grant with
// verified, subject, origin, tenantId, siteId, ownerHost, capability and expiresAt (epoch ms).
// It authenticates the session for the request origin and resolves a reviewed grant from
// the identity authority. A manifest, host row, or owner email alone is not a grant.
export async function publicationAuthority(request, env, entry, { authorizePublishing, legacyHost }) {
  const target = publicationTarget(entry);
  if (!target || !env.DB?.prepare) return null;
  const { tenantId, siteId, ownerHost, apexHost } = target;
  const origin = new URL(request.url).origin;
  if (authorizePublishing) {
    try {
      const grant = await authorizePublishing(request, Object.freeze(target), env);
      if (grant?.verified !== true || grant.capability !== 'site:publish' ||
          typeof grant.subject !== 'string' || !grant.subject.trim() || grant.origin !== origin ||
          grant.tenantId !== tenantId || grant.siteId !== siteId || grant.ownerHost !== ownerHost ||
          !Number.isFinite(grant.expiresAt) || grant.expiresAt <= Date.now()) return null;
      const mapping = await env.DB.prepare(`SELECT t.id, t.approved_draft_generation FROM tenants t
        JOIN tenant_hostnames owner ON owner.tenant_id=t.id AND owner.role='private_owner' AND owner.hostname=?
        JOIN tenant_hostnames apex ON apex.tenant_id=t.id AND apex.role='public_apex' AND apex.hostname=?
        WHERE t.id=? AND t.slug=? AND 2=(SELECT count(*) FROM tenant_hostnames h
          WHERE h.tenant_id=t.id AND h.role IN ('private_owner','public_apex'))`)
        .bind(ownerHost, apexHost, tenantId, siteId).first();
      if (!mapping) return null;
      return { owner: true, siteId, approvalRequired: true, launch: false, pause: false };
    } catch {
      return null;
    }
  }
  const release = releasePolicy(env, siteId);
  if (!release.configured || !legacyHost(siteId, apexHost)) return null;
  const who = await requireOwner(request, env);
  if (who.role !== 'owner' || who.dev || who.email.toLowerCase() !== allowedOwners(env)[0]) return null;
  return { owner: true, siteId, email: who.email, launch: release.launch &&
    (siteId !== 'theduganhouse' || env.HOUSEHOLD_APP_ENABLED === 'true') };
}
