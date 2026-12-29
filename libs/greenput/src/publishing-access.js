import { verifyAccessJwt } from '@duganlabs/basenative/auth/access';
import { address, UUID } from './portal-session.js';

const capability = 'site:publish';
const teamDomain = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/;
const accessAudience = /^[a-f0-9]{64}$/;
const jwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const canDiscover = method => method === 'GET' || method === 'HEAD';

/**
 * Each origin requires a reviewed, single-origin Access application and its own audience.
 * readGrants(scope, env) reads the current reviewed records for that exact scope on each
 * request. It must return an array so duplicate records can be rejected. This adapter
 * can be passed to createTenantSiteWorker({ authorizePublishing }) after both are available.
 */
export function createAccessPublishingAuthorizer({ team, applications, readGrants, fetchImpl = fetch }) {
  if (typeof team !== 'string' || !teamDomain.test(team) || !Array.isArray(applications) ||
      !applications.length || typeof readGrants !== 'function') throw new TypeError('Invalid publishing authority');

  const audiences = new Map();
  const usedAudiences = new Set();
  for (const { origin, audience } of applications) {
    const url = typeof origin === 'string' && URL.parse(origin);
    if (!url || url.protocol !== 'https:' || url.port || url.origin !== origin ||
        typeof audience !== 'string' || !accessAudience.test(audience) ||
        audiences.has(origin) || usedAudiences.has(audience)) throw new TypeError('Invalid publishing application');
    audiences.set(origin, audience);
    usedAudiences.add(audience);
  }
  const issuer = 'https://' + team;

  return async function authorizePublishing(request, target, env) {
    const { origin } = new URL(request.url);
    const audience = audiences.get(origin);
    const assertion = request.headers.get('cf-access-jwt-assertion');
    if (!audience || !assertion || !jwt.test(assertion) || !target ||
        (origin !== 'https://' + target.ownerHost && !canDiscover(request.method))) return null;

    try {
      const claims = await verifyAccessJwt(assertion, {
        team, aud: audience, fetchImpl: url => fetchImpl(url, { redirect: 'error' }),
      });
      const expiresAt = claims?.exp * 1000;
      const validFrom = claims?.nbf * 1000;
      const now = Date.now();
      if (claims?.type !== 'app' || typeof claims.sub !== 'string' || !UUID.test(claims.sub) || !address(claims.email) ||
          !Array.isArray(claims.aud) || claims.aud.length !== 1 || claims.aud[0] !== audience ||
          !Number.isSafeInteger(claims.exp) || !Number.isSafeInteger(expiresAt) || expiresAt <= now ||
          !Number.isSafeInteger(claims.nbf) || !Number.isSafeInteger(validFrom) || validFrom > now) return null;

      const { tenantId, siteId, ownerHost, apexHost } = target;
      const scope = Object.freeze({ issuer, subject: claims.sub, origin, audience, tenantId, siteId, ownerHost, apexHost, capability });
      const grants = await readGrants(scope, env);
      if (!Array.isArray(grants) || grants.length !== 1) return null;
      const [grant] = grants;
      if (!grant || Object.keys(scope).some(key => grant[key] !== scope[key]) ||
          grant.reviewed !== true || grant.revokedAt !== null || !['owner', 'editor'].includes(grant.role) ||
          !Number.isSafeInteger(grant.expiresAt) || Math.min(grant.expiresAt, expiresAt) <= Date.now()) return null;

      return { ...scope, verified: true, expiresAt: Math.min(grant.expiresAt, expiresAt) };
    } catch {
      return null;
    }
  };
}
