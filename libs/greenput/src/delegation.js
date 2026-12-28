// Membership roles alone do not issue an administrative session. The only
// eligible destinations are the existing shared editor contracts. Adding a
// tenant to the registry or changing registration cannot silently opt it in.
import { canAccessExperience, TENANT_EXPERIENCES } from './experiences.js';
import { opaqueId } from './portal-session.js';

const assignments = new WeakMap();
const same = (a, b) => a && b && a.grantedAt === b.grantedAt && a.verifiedAt === b.verifiedAt;

export function adminDestination(tenant, route, enabled) {
  return enabled === true && tenant && tenant === TENANT_EXPERIENCES[tenant.siteId]
    && tenant.domain === tenant.siteId + '.com' && tenant.projectMode === 'engineering'
    && tenant.registration === 'invite-only'
    && ((tenant.siteId === 'basenative' && tenant.registrationRole === 'developer')
      || (tenant.siteId === 't4bs' && tenant.registrationRole === 'player'))
    && route?.surface === 'admin' && tenant.routes.includes(route)
    && route.hostname === 'admin.' + tenant.domain && route.publication === 'application'
    && route.access === 'roles' && route.roles.includes('admin');
}

// The role, site, identity, origin and verification epoch are all binding.
// A new assignment or another verification requires another confirmation.
export async function currentAssignment(db, tenant, principal, role) {
  if (!db?.prepare || tenant?.registration === 'owner-only' || principal?.verified !== true
    || !opaqueId(principal.subject) || !['owner','admin','employee','contributor'].includes(role)
    || !principal.memberships?.some((m) => m.active === true && m.siteId === tenant.siteId && m.role === role))
    return null;
  const row = await db.prepare(`SELECT m.granted_at AS grantedAt, a.email_verified_at AS verifiedAt
    FROM tenant_memberships m JOIN consumer_accounts a ON a.id=m.consumer_id
    WHERE m.site_id=? AND m.consumer_id=? AND m.role=? AND m.source='assignment'
      AND m.revoked_at IS NULL AND m.granted_at<=? AND a.email_verified_at IS NOT NULL`)
    .bind(tenant.siteId, principal.subject, role, Date.now()).first();
  if (!row || !Number.isSafeInteger(row.grantedAt) || !Number.isFinite(Date.parse(row.verifiedAt))) return null;
  const session = assignments.get(principal);
  if (session && (session.tenant !== tenant || !same(session.live, row))) return null;
  return { grantedAt: row.grantedAt, verifiedAt: row.verifiedAt };
}

// Only server code resolving a sealed, claimed admin session creates this
// principal. No email, secondary roles, or portal identifier reaches the view.
export async function adminPrincipal(db, tenant, principal, expected, route, enabled) {
  if (!adminDestination(tenant, route, enabled)) return null;
  const live = await currentAssignment(db, tenant, principal, 'admin');
  if (!same(live, expected)) return null;
  const selected = Object.freeze({
    subject: principal.subject, verified: true,
    memberships: Object.freeze([Object.freeze({ siteId: tenant.siteId, role: 'admin', active: true })]),
  });
  if (!canAccessExperience(tenant, 'admin.' + tenant.domain, selected)) return null;
  assignments.set(selected, { tenant, live });
  return selected;
}

export async function currentAdminSession(db, tenant, principal) {
  return assignments.has(principal) && !!await currentAssignment(db, tenant, principal, 'admin');
}
