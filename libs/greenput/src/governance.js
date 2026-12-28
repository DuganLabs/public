/**
 * Consumer data access in GreenPut's platform D1. All principals, workspace
 * mappings and times come from server code. Never pass a request body as a
 * principal. The LEADS binding remains authoritative for current terms.
 */
import { getContractorTermsStatus } from './compliance.js';
import { recordReviewedHold } from './hold-audit.js';
import { singleCookie } from './portal-session.js';
import { readerChoices } from './reader-choices.js';

// A form nonce only. The tenant session and verified customer link establish authority.
export function requestAccountToken(request) {
  const value = singleCookie(request, '__Host-account-form');
  return value && /^[0-9a-f]{32}$/.test(value) ? value : null;
}

const PROFILE = Object.freeze({
  firstName: 'first_name', lastName: 'last_name', email: 'email', phone: 'verified_phone',
});
const PURPOSES = new Set(['quote', 'booking', 'service', 'transaction', 'accounting', 'warranty']);
const validId = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const validFields = (v) => Array.isArray(v) && v.length > 0 && v.length <= Object.keys(PROFILE).length
  && new Set(v).size === v.length && v.every((k) => typeof k === 'string' && Object.hasOwn(PROFILE, k));

class GovernanceError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}
function requireValue(test, status = 403, code = 'forbidden') {
  if (!test) throw new GovernanceError(status, code);
}
function policyDetails(row) {
  const fields = JSON.parse(row.fields_json);
  requireValue(validFields(fields) && PURPOSES.has(row.purpose)
    && Number.isSafeInteger(row.access_ms) && row.access_ms > 0);
  return {
    policyId: row.id, workspaceId: row.workspace_id, version: row.version,
    mode: row.mode, purpose: row.purpose, explanation: row.explanation, fields,
    accessMs: row.access_ms, retentionMs: row.retention_ms, retentionTrigger: row.retention_trigger,
  };
}

// SQL fragments below contain only allowlisted fields. A phone grant can
// disclose the verified number only, never a pending profile change.
function projection(fields) {
  return 'json_object(' + fields.map((k) => "'" + k + "', a." + PROFILE[k]).join(', ') + ')';
}

export async function currentTerms(leads, row) {
  if (!leads?.fetch) return false;
  const reply = await getContractorTermsStatus(leads, {
    tenantId: row.tenant_id, contractorId: row.contractor_id,
  });
  return reply.ok && reply.data.contractors?.some((c) => c.tenantId === row.tenant_id
    && c.contractorId === row.contractor_id && c.active === true && c.compliant === true
    && c.acceptedVersion && c.acceptedVersion === reply.data.requiredTermsVersion);
}

const linkedAccount = `
  JOIN consumer_accounts a ON a.id = l.consumer_id AND a.email_verified_at IS NOT NULL
  JOIN customers c ON c.id = l.customer_id AND c.workspace_id = l.workspace_id`;
const activePolicy = `
  FROM consumer_data_policies p
  JOIN consumer_data_businesses b ON b.workspace_id = p.workspace_id
  JOIN consumer_provider_links l ON l.workspace_id = p.workspace_id
  ${linkedAccount}
  WHERE l.consumer_id = ? AND (? IS NULL OR l.workspace_id = ?)
    AND b.suspended_at IS NULL AND p.approved_at <= ? AND p.retired_at IS NULL`;
export function createGovernance({ db, leads, now = Date.now, resolveHoldReview, resolveReaderPublication }) {
  const query = (sql, ...args) => db.prepare(sql).bind(...args);
  const rows = async (...args) => (await query(...args).all()).results;

  function account({ consumerId, workspaceId = null, verifiedIdentity = null, relationship = null }) {
    requireValue(validId(consumerId) && (workspaceId === null || validId(workspaceId)));
    const scope = [consumerId, workspaceId, workspaceId];
    const sameLink = relationship
      ? ' AND l.id=? AND l.customer_id=? AND b.tenant_id=? AND b.contractor_id=?' : '';
    const linkValues = relationship
      ? [relationship.link_id, relationship.customer_id, relationship.tenant_id, relationship.contractor_id] : [];
    // The Worker binds decisions to the exact verified account the form used.
    const verification = verifiedIdentity ? [verifiedIdentity.email, verifiedIdentity.email_verified_at] : [];
    const sameAccount = verifiedIdentity ? ' AND a.email = ? AND a.email_verified_at = ?' : '';

    async function overview() {
      const at = now();
      const profile = await query(`SELECT a.first_name AS firstName, a.last_name AS lastName,
        a.email, a.verified_phone AS phone
        FROM consumer_accounts a
        WHERE a.id = ? AND a.email_verified_at IS NOT NULL${sameAccount}`, consumerId, ...verification).first();
      requireValue(profile);
      const connections = await rows(`SELECT w.id AS workspaceId, w.name, b.source, l.created_at AS connectedAt
        FROM consumer_provider_links l ${linkedAccount}
        JOIN workspaces w ON w.id = l.workspace_id
        LEFT JOIN consumer_data_businesses b ON b.workspace_id = w.id
        WHERE l.consumer_id = ? AND (? IS NULL OR l.workspace_id = ?)
        ORDER BY w.name, w.id`, ...scope);
      requireValue(!workspaceId || connections.length === 1);

      const policies = await rows(`SELECT p.* ${activePolicy} ORDER BY p.id`, ...scope, at);
      const transactions = await rows(`SELECT j.workspace_id AS workspaceId, j.id AS jobId,
        j.job_number AS jobNumber, j.status, j.scheduled_start AS scheduledStart, j.actual_end AS completedAt
        FROM consumer_provider_links l ${linkedAccount}
        JOIN jobs j ON j.workspace_id = l.workspace_id AND j.customer_id = l.customer_id
        WHERE l.consumer_id = ? AND (? IS NULL OR l.workspace_id = ?)
        AND j.status IN ('scheduled','in_progress','completed','invoiced','paid')
        ORDER BY j.scheduled_start DESC`, ...scope);
      const grants = await rows(`SELECT g.id AS grantId, g.workspace_id AS workspaceId,
        g.version, g.policy_id AS policyId, g.purpose, g.mode, g.explanation, g.fields_json,
        g.granted_at AS grantedAt, g.expires_at AS expiresAt, g.revoked_at AS revokedAt,
        g.retention_trigger AS retentionTrigger, g.trigger_at AS triggerAt,
        g.retain_until AS retainUntil, g.erased_at AS erasedAt,
        CASE WHEN g.revoked_at IS NOT NULL THEN 'revoked' WHEN g.expires_at <= ? THEN 'expired'
          WHEN b.suspended_at IS NOT NULL OR b.workspace_id IS NULL OR l.id IS NULL THEN 'restricted'
          ELSE 'active' END AS status
        FROM consumer_data_grants g
        LEFT JOIN consumer_provider_links l ON l.id = g.link_id AND l.consumer_id = g.consumer_id AND l.workspace_id = g.workspace_id
        LEFT JOIN consumer_data_businesses b ON b.workspace_id = g.workspace_id
          AND b.tenant_id = g.tenant_id AND b.contractor_id = g.contractor_id
        WHERE g.consumer_id = ? AND (? IS NULL OR g.workspace_id = ?)
        ORDER BY g.granted_at DESC`, at, ...scope);
      const retention = await rows(`SELECT o.grant_id AS grantId, o.public_explanation AS explanation,
        o.retain_until AS retainUntil FROM consumer_data_obligations o
        JOIN consumer_data_grants g ON g.id = o.grant_id
        WHERE g.consumer_id = ? AND (? IS NULL OR g.workspace_id = ?)
        AND o.public_explanation IS NOT NULL AND o.released_at IS NULL
        AND o.triggered_at <= ? AND (o.retain_until IS NULL OR o.retain_until > ?)`, ...scope, at, at);
      const history = await rows(`SELECT e.grant_id AS grantId, e.action, e.occurred_at AS occurredAt, e.fields_json
        FROM consumer_data_events e JOIN consumer_data_grants g
          ON g.id = e.grant_id AND g.workspace_id = e.workspace_id
        WHERE g.consumer_id = ? AND (? IS NULL OR g.workspace_id = ?)
        ORDER BY e.occurred_at DESC, e.rowid DESC LIMIT 100`, ...scope);
      const withFields = ({ fields_json, ...rest }) => ({ ...rest, fields: JSON.parse(fields_json) });
      return {
        // A tenant context never receives the universal personal profile.
        ...(workspaceId ? {} : { profile }),
        connections, transactions, policies: policies.map(policyDetails),
        grants: grants.map(withFields), retention, history: history.map(withFields),
      };
    }

    async function grant({ policyId, version, fields, jobId = null }) {
      requireValue(workspaceId && validId(policyId), 400, 'invalid-grant');
      const row = await query(`SELECT p.*, b.tenant_id, b.contractor_id, l.id AS link_id
        ${activePolicy} AND p.id = ?${sameAccount}${sameLink}`, ...scope, now(), policyId, ...verification, ...linkValues).first();
      requireValue(row && row.version === version);
      const policy = policyDetails(row);
      if (!validFields(fields)) {
        const error = new GovernanceError(400, 'invalid-grant');
        error.policyId = policyId;
        throw error;
      }
      requireValue(fields.every((field) => policy.fields.includes(field)));
      requireValue(await currentTerms(leads, row));
      const at = now();
      const keep = row.mode === 'grant_keep';
      let triggerAt = keep ? at : null;
      let job;
      if (row.retention_trigger === 'job_completed') {
        requireValue(validId(jobId), 400, 'job-required');
        job = await query(`SELECT j.customer_id, j.actual_end FROM jobs j JOIN consumer_provider_links l
          ON l.customer_id = j.customer_id AND l.workspace_id = j.workspace_id
          WHERE l.id = ? AND j.id = ? AND j.status IN ('completed','invoiced','paid')`,
          row.link_id, jobId).first();
        triggerAt = Date.parse(job?.actual_end);
        requireValue(Number.isSafeInteger(triggerAt) && triggerAt <= at);
      } else requireValue(jobId === null, 400, 'unexpected-job');
      const expires = at + row.access_ms;
      const until = keep ? triggerAt + row.retention_ms : null;
      requireValue(Number.isSafeInteger(expires) && (!keep || (Number.isSafeInteger(until) && until > expires)));
      const id = crypto.randomUUID();
      // Recheck the relationship, disclosure and selected completion in the transaction
      // that captures the selected snapshot and records the decision.
      const [insert] = await db.batch([
        query(`INSERT INTO consumer_data_grants
          (id, consumer_id, link_id, workspace_id, tenant_id, contractor_id, policy_id, version,
           explanation, purpose, mode, fields_json, granted_at, expires_at, retention_trigger,
           trigger_at, job_id, retain_until, snapshot_json)
          SELECT ?, l.consumer_id, l.id, l.workspace_id, b.tenant_id, b.contractor_id, p.id, p.version,
            p.explanation, p.purpose, p.mode, ?, ?, ?, p.retention_trigger, ?, ?, ?, ${keep ? projection(fields) : 'NULL'}
          ${activePolicy} AND p.id = ? AND p.version = ? AND p.fields_json = ? AND p.explanation = ?
          AND p.purpose = ? AND p.mode = ? AND p.access_ms = ? AND p.retention_ms IS ?
          AND p.retention_trigger IS ? AND l.id = ? AND b.tenant_id = ? AND b.contractor_id = ?${sameAccount}${sameLink}
          AND (p.retention_trigger IS NOT 'job_completed' OR EXISTS (
            SELECT 1 FROM jobs j WHERE j.id = ? AND j.workspace_id = l.workspace_id
              AND j.customer_id = l.customer_id AND j.customer_id = ?
              AND j.status IN ('completed','invoiced','paid') AND j.actual_end = ?))
          AND NOT EXISTS (SELECT 1 FROM consumer_data_grants existing
            WHERE existing.consumer_id = l.consumer_id AND existing.policy_id = p.id
            AND existing.revoked_at IS NULL AND existing.expires_at > ?)`,
          id, JSON.stringify(fields), at, expires, triggerAt, jobId, until, ...scope, at,
          policyId, version, row.fields_json, row.explanation, row.purpose, row.mode,
          row.access_ms, row.retention_ms, row.retention_trigger, row.link_id, row.tenant_id, row.contractor_id, ...verification, ...linkValues,
          jobId, job?.customer_id ?? null, job?.actual_end ?? null, at),
        query(`INSERT INTO consumer_data_events
          SELECT ?, workspace_id, id, consumer_id, 'grant', fields_json, granted_at
          FROM consumer_data_grants WHERE id = ?`, crypto.randomUUID(), id),
      ]);
      requireValue(insert.meta.changes === 1);
      return { grantId: id, expiresAt: expires, retainUntil: until };
    }

    async function revoke(grantId) {
      requireValue(workspaceId && validId(grantId), 400, 'invalid-grant');
      // Revocation stays available after unlink or business suspension.
      const at = now();
      const [updated] = await db.batch([
        query(`UPDATE consumer_data_grants SET revoked_at = ?
          WHERE id = ? AND consumer_id = ? AND workspace_id = ? AND revoked_at IS NULL
          AND EXISTS (SELECT 1 FROM consumer_accounts a WHERE a.id = consumer_id
            AND a.email_verified_at IS NOT NULL${sameAccount})`,
          at, grantId, consumerId, workspaceId, ...verification),
        query(`INSERT INTO consumer_data_events
          SELECT ?, workspace_id, id, consumer_id, 'revoke', fields_json, revoked_at
          FROM consumer_data_grants WHERE id = ? AND consumer_id = ? AND workspace_id = ?
          AND revoked_at = ? AND NOT EXISTS (SELECT 1 FROM consumer_data_events WHERE grant_id = ? AND action = 'revoke')`,
          crypto.randomUUID(), grantId, consumerId, workspaceId, at, grantId),
      ]);
      requireValue(updated.meta.changes === 1, 404, 'grant-unavailable');
      return { revokedAt: at };
    }

    // No HTTP route provisions this core. Only an explicitly verified universal
    // account and server-owned publication resolver can use it; a tenant
    // workspace or relationship must never read unrelated reader choices.
    const readers = workspaceId === null && relationship === null && verifiedIdentity && resolveReaderPublication
      ? readerChoices({ db, consumerId, verifiedIdentity, resolvePublication: resolveReaderPublication }) : undefined;
    return { overview, grant, revoke, ...(readers ? { readers } : {}) };
  }

  // The first-party operator can review one known ordinary permission.
  // Do not load a profile, snapshot or list of grant references here.
  function provider({ actorId, workspaceId, source }) {
    requireValue(validId(actorId) && validId(workspaceId) && validId(source));
    async function authorize() {
      const allowed = await query(`SELECT 1 AS allowed FROM consumer_data_businesses b
        JOIN users u ON u.workspace_id = b.workspace_id AND u.id = ?
        WHERE b.workspace_id = ? AND b.source = ? AND b.suspended_at IS NULL
          AND u.role IN ('owner','admin') AND u.email_verified_at IS NOT NULL`,
        actorId, workspaceId, source).first();
      requireValue(allowed?.allowed === 1);
    }
    async function review(grantId) {
      requireValue(validId(grantId));
      const current = at => query(`SELECT g.tenant_id, g.contractor_id, g.consumer_id, g.link_id, g.purpose, g.fields_json, g.expires_at
        FROM consumer_data_grants g
        JOIN consumer_provider_links l ON l.id = g.link_id AND l.consumer_id = g.consumer_id AND l.workspace_id = g.workspace_id
        ${linkedAccount}
        JOIN consumer_data_businesses b ON b.workspace_id = g.workspace_id
          AND b.tenant_id = g.tenant_id AND b.contractor_id = g.contractor_id
        JOIN users u ON u.workspace_id = b.workspace_id AND u.id = ?
        WHERE g.id = ? AND g.workspace_id = ? AND b.source = ? AND g.mode = 'grant'
          AND g.revoked_at IS NULL AND g.granted_at <= ? AND g.expires_at > ? AND g.erased_at IS NULL
          AND u.role IN ('owner','admin') AND u.email_verified_at IS NOT NULL AND b.suspended_at IS NULL`,
        actorId, grantId, workspaceId, source, at, at).first();
      const row = await current(now());
      requireValue(row && PURPOSES.has(row.purpose) && Number.isSafeInteger(row.expires_at));
      const fields = JSON.parse(row.fields_json);
      requireValue(validFields(fields) && await currentTerms(leads, row));
      // Do not offer a stale read after an operator change or revocation during the service call.
      const confirmed = await current(now());
      requireValue(confirmed && Object.keys(row).every(key => confirmed[key] === row[key]));
      return { purpose: row.purpose, fields, expiresAt: row.expires_at };
    }
    return { authorize, review, read: selection => read({ actorId, workspaceId }, selection, source) };
  }

  /**
   * Internal only. Actor and workspace are supplied by the business session.
   * Nothing about access, even under a legal hold, grants an export or a
   * transfer. Grants intentionally have no external-recipient path.
   */
  async function read({ actorId, workspaceId }, { grantId, purpose, fields, operation = 'read' }, providerSource, quote) {
    requireValue(validId(actorId) && validId(workspaceId) && validId(providerSource));
    const row = validId(grantId) && await query(`SELECT g.id, g.consumer_id, g.link_id, g.mode, g.purpose, g.fields_json,
      g.tenant_id, g.contractor_id FROM consumer_data_grants g
      WHERE g.id = ? AND g.workspace_id = ?`, grantId, workspaceId).first();
    const approved = row && JSON.parse(row.fields_json);
    const permitted = row && validFields(approved) && operation === 'read' && row.purpose === purpose && PURPOSES.has(purpose)
      && row.mode === (quote ? 'grant_keep' : 'grant')
      && (!quote || (approved.length === 2 && row.consumer_id === quote.who.consumer_id
        && row.link_id === quote.who.link_id && row.tenant_id === quote.who.tenant_id
        && row.contractor_id === quote.who.contractor_id))
      && validFields(fields) && fields.every((key) => approved.includes(key));
    let terms = false;
    if (permitted) {
      try { terms = await currentTerms(leads, row); } catch { /* Deny and record a failed check. */ }
    }
    const at = now();
    const eventId = crypto.randomUUID();
    const event = query(`INSERT INTO consumer_data_events
      SELECT ?, ?, ?, ?,
        CASE WHEN ? = 0 THEN 'deny'
        WHEN NOT EXISTS (
          SELECT 1 FROM consumer_data_grants g
          JOIN consumer_provider_links l ON l.id = g.link_id AND l.consumer_id = g.consumer_id AND l.workspace_id = g.workspace_id
          ${linkedAccount}
          JOIN consumer_data_businesses b ON b.workspace_id = g.workspace_id
            AND b.tenant_id = g.tenant_id AND b.contractor_id = g.contractor_id
          JOIN users u ON u.workspace_id = b.workspace_id AND u.id = ?
          WHERE g.id = ? AND g.workspace_id = ? AND g.tenant_id = ? AND g.contractor_id = ?
            AND g.consumer_id = ? AND g.link_id = ? AND g.mode = ? AND g.fields_json = ? AND g.purpose = ?
            AND g.revoked_at IS NULL AND g.expires_at > ? AND g.erased_at IS NULL
            AND u.role IN ('owner','admin') AND b.suspended_at IS NULL
            AND b.source = ? AND g.granted_at <= ?
            AND u.email_verified_at IS NOT NULL
            ${quote ? `AND u.role='owner' AND u.email_verified_at=? AND l.customer_id=? AND a.email_verified_at=?
              AND g.mode='grant_keep' AND g.retain_until>=g.expires_at
              AND json_extract(g.snapshot_json,'$.email')=a.email
              AND json_extract(g.snapshot_json,'$.firstName')=a.first_name
              AND EXISTS (SELECT 1 FROM consumer_data_policies p WHERE p.id=g.policy_id AND p.workspace_id=g.workspace_id
                AND p.id=? AND p.version=? AND p.version=g.version AND p.mode=g.mode AND p.purpose=g.purpose
                AND p.approved_at<=g.granted_at AND p.retired_at IS NULL AND p.explanation=g.explanation
                AND g.retention_trigger='granted' AND p.retention_trigger=g.retention_trigger
                AND g.granted_at+p.retention_ms=g.retain_until AND g.granted_at+p.access_ms=g.expires_at
                AND EXISTS(SELECT 1 FROM json_each(p.fields_json) WHERE value='firstName')
                AND EXISTS(SELECT 1 FROM json_each(p.fields_json) WHERE value='email'))` : "AND g.mode='grant'"}
        ) THEN 'deny'
        WHEN (SELECT count(*) FROM consumer_data_events
          WHERE workspace_id = ? AND action = 'read' AND occurred_at > ?) >=
          (SELECT access_limit_per_minute FROM consumer_data_businesses WHERE workspace_id = ?)
        THEN 'rate_limit' ELSE 'read' END, ?, ?`,
      eventId, workspaceId, row?.id ?? null, actorId, terms ? 1 : 0, actorId, row?.id ?? null,
      workspaceId, row?.tenant_id ?? null, row?.contractor_id ?? null,
      row?.consumer_id ?? null, row?.link_id ?? null, row?.mode ?? null,
      row?.fields_json ?? null, row?.purpose ?? null, at, providerSource, at,
      ...(quote ? [quote.who.operator_verified_at,quote.who.customer_id,quote.who.email_verified_at,
        quote.policy.id,quote.policy.version] : []),
      workspaceId, at - 60000, workspaceId,
      validFields(fields) ? JSON.stringify(fields) : null, at);
    if (!terms) {
      await event.run();
      throw new GovernanceError(403, 'forbidden');
    }

    // D1 batch is atomic. A revocation, unlink, rate limit or suspension
    // concurrent with the terms check is effective before any data is read.
    const [, decision] = await db.batch([
      event,
      query(`SELECT e.action,
        CASE WHEN e.action = 'read' THEN ${projection(fields)} END AS selected
        FROM consumer_data_events e JOIN consumer_data_grants g ON g.id = e.grant_id
        JOIN consumer_accounts a ON a.id = g.consumer_id WHERE e.id = ?`, eventId),
    ]);
    const outcome = decision.results[0];
    requireValue(outcome?.action !== 'rate_limit', 429, 'access-limit');
    requireValue(outcome?.action === 'read');
    return JSON.parse(outcome.selected);
  }

  // No current route supplies this resolver and this service never erases records.
  // The count is an administrative rehearsal, not an erasure operation.
  async function eraseExpired({ dryRun = true } = {}) {
    requireValue(dryRun === true);
    const at = now();
    const due = `g.snapshot_json IS NOT NULL AND g.retain_until <= ? AND NOT EXISTS (
      SELECT 1 FROM consumer_data_obligations o WHERE o.grant_id=g.id AND o.released_at IS NULL
      AND o.triggered_at<=? AND (o.retain_until IS NULL OR o.retain_until>?))`;
    const result = await query('SELECT count(*) AS count FROM consumer_data_grants g WHERE ' + due, at, at, at).first();
    return { dryRun: true, count: result.count };
  }
  const recordHold = reviewId => recordReviewedHold({ db, resolveHoldReview, now }, reviewId);
  // Internal only. The customer has explicitly requested one quote. Recheck
  // their retained snapshot and operator in the same audit batch as the read.
  // Ordinary provider reads remain restricted to non-retained grants.
  function quoteContact({ actorId, workspaceId, grantId, policy, who }) {
    requireValue(who?.workspace_id === workspaceId && policy?.workspaceId === workspaceId
      && validId(policy.id) && validId(policy.version) && who.operator_verified_at && who.email_verified_at);
    return read({ actorId, workspaceId }, { grantId, purpose:'quote', fields:['firstName','email'] },
      'hipowerinc', { policy, who });
  }

  return { account, provider, quoteContact, eraseExpired, recordHold };
}
