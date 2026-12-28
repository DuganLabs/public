// An owner's deliberate decision is independent of developer and player roles.
// The browser receives a short-lived review proof, never a consumer identifier.
import { address, opaqueId } from './portal-session.js';
import { adminDestination } from './delegation.js';
import { TenantRequestError } from './tenant-request.js';

const reviewMs = 5 * 60_000;
const encoder = new TextEncoder();
const blocked = (ok, status = 409) => {
  if (!ok) throw new TenantRequestError(status, 'review-unavailable');
};

export function teamAvailable(tenant, enabled) {
  return adminDestination(
    tenant,
    tenant.routes.find((r) => r.surface === 'admin'),
    enabled,
  );
}

export function ownerAssignments({ tenant, principal, portal, recipientKey, teamEnabled, adminEnabled }) {
  const db = portal?.DB;
  const actor = principal?.subject;
  const site = tenant.siteId;
  blocked(
    teamAvailable(tenant, teamEnabled) &&
      principal?.owner === true &&
      principal.verified === true &&
      opaqueId(actor) &&
      principal.memberships.some((m) => m.siteId === site && m.active && m.role === 'owner'),
    403,
  );
  blocked(db?.batch && recipientKey?.algorithm?.name === 'HMAC' && recipientKey.extractable === false, 503);
  const sql = (statement, ...args) => db.prepare(statement).bind(...args);

  async function activity() {
    const { results } = await sql(
      `SELECT decision,occurred_at FROM tenant_admin_decisions WHERE site_id=?
        ORDER BY occurred_at DESC, id DESC LIMIT 20`,
      site,
    ).all();
    return results;
  }

  async function target(raw) {
    const email = address(raw);
    blocked(email, 400);
    const { results } = await sql(
      `SELECT a.id, a.email_verified_at AS verified, m.granted_at AS granted, m.revoked_at AS revoked,
          m.granted_by AS assignedBy, m.source
       FROM consumer_accounts a LEFT JOIN tenant_memberships m
         ON m.consumer_id=a.id AND m.site_id=? AND m.role='admin'
       WHERE lower(a.email)=? LIMIT 2`,
      site,
      email,
    ).all();
    const row = results[0];
    blocked(
      results.length === 1 &&
        opaqueId(row.id) &&
        actor !== row.id &&
        (row.source === null || row.source === 'assignment'),
    );
    const decision = row.granted !== null && row.revoked === null ? 'revoke' : 'grant';
    // Losing verification or disabling admin sign-in must not strand a grant.
    if (decision === 'grant') blocked(adminEnabled === true && Number.isFinite(Date.parse(row.verified)));
    return { ...row, decision, email };
  }

  function message(row, expires) {
    return encoder.encode(
      JSON.stringify([
        'team-review-v1',
        site,
        actor,
        row.id,
        row.email,
        row.verified,
        row.granted,
        row.assignedBy,
        row.revoked,
        row.decision,
        expires,
      ]),
    );
  }

  async function review(raw) {
    const row = await target(raw);
    const expires = Date.now() + reviewMs;
    const bytes = await crypto.subtle.sign('HMAC', recipientKey, message(row, expires));
    const signature = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
    return { confirmation: expires + '.' + signature, decision: row.decision, expires };
  }

  async function confirm(raw, confirmation) {
    blocked(typeof confirmation === 'string' && /^\d{1,15}\.[a-f0-9]{64}$/.test(confirmation), 400);
    const [stamp, signature] = confirmation.split('.');
    const expires = Number(stamp);
    const row = await target(raw);
    const bytes = Uint8Array.from(signature.match(/../g), (pair) => parseInt(pair, 16));
    blocked(await crypto.subtle.verify('HMAC', recipientKey, bytes, message(row, expires)));
    const now = Date.now();
    blocked(now < expires && expires <= now + reviewMs);
    const grant = row.decision === 'grant';
    // A regrant always has a new epoch. Old handoffs cannot authorize it.
    if (grant && row.granted !== null) blocked(now > row.granted && now > row.revoked);
    const id = crypto.randomUUID();
    // Both statements are one D1 transaction. The first compares the entire
    // reviewed account and assignment version. Only its fresh decision can
    // drive the second write. Conflicting reviews make no state change.
    const decision = sql(
      `INSERT INTO tenant_admin_decisions (id,site_id,consumer_id,actor_id,decision,occurred_at,grant_epoch)
       SELECT ?,?,a.id,?,?,?,? FROM consumer_accounts a LEFT JOIN tenant_memberships m
         ON m.consumer_id=a.id AND m.site_id=? AND m.role='admin'
       WHERE a.id=? AND lower(a.email)=? AND a.email_verified_at IS ?
         AND m.granted_at IS ? AND m.revoked_at IS ? AND m.granted_by IS ? AND m.source IS ?`,
      id,
      site,
      actor,
      row.decision,
      now,
      grant ? now : row.granted,
      site,
      row.id,
      row.email,
      row.verified,
      row.granted,
      row.revoked,
      row.assignedBy,
      row.source,
    );
    const change = grant
      ? sql(
          `INSERT INTO tenant_memberships (site_id,consumer_id,role,source,granted_at,granted_by)
       SELECT site_id,consumer_id,'admin','assignment',grant_epoch,actor_id FROM tenant_admin_decisions WHERE id=?
       ON CONFLICT(site_id,consumer_id,role) DO UPDATE SET granted_at=excluded.granted_at,
         granted_by=excluded.granted_by, revoked_at=NULL, revoked_by=NULL`,
          id,
        )
      : sql(
          `UPDATE tenant_memberships SET revoked_by=?,revoked_at=? WHERE site_id=? AND consumer_id=?
       AND role='admin' AND EXISTS (SELECT 1 FROM tenant_admin_decisions WHERE id=?)`,
          actor,
          now,
          site,
          row.id,
          id,
        );
    const result = await db.batch([decision, change]);
    blocked(result.every((step) => step.meta.changes === 1));
    return row.decision;
  }
  return { activity, review, confirm };
}
