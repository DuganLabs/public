import { accountCheck, readerLifecycleBatchStatement } from './platform-dsar.js';
import { ACCOUNT_ERASURE_VERSION, leadsErasurePolicy, platformErasurePolicy } from './account-erasure-policy.js';
import { readBoundedText } from './tenant-request.js';

const tables = Object.values(platformErasurePolicy).flat();
const requiredTables = [...tables, 'account_export_snapshots', 'account_erasure_reviews', 'account_erasure_commits'];
const catalog = requiredTables.map(() => '?').join(',');
const counts = Object.freeze({ platform: tables.length, leads: Object.values(leadsErasurePolicy).flat().length });
const outcome = (status, state, extra = {}) => ({ status, state, ...extra });
const unavailable = () => outcome(503, 'reconciliation-required');

const scope = `WITH scoped AS (
  SELECT r.request_uid, r.consumer_id, r.subject_id, r.verified_at, r.account_check, r.request_type, a.email,
    v.review_id, v.actor_id, v.approved_at, ? AS as_of
  FROM consumer_data_requests r
  JOIN consumer_accounts a ON a.id=r.consumer_id AND a.email_verified_at=r.verified_at
  JOIN consumer_data_subject_links s ON s.consumer_id=r.consumer_id AND s.subject_id=r.subject_id AND s.verified_at=r.verified_at
  JOIN account_erasure_reviews v ON v.request_uid=r.request_uid AND v.consumer_id=r.consumer_id
    AND v.subject_id=r.subject_id AND v.verified_at=r.verified_at AND v.account_check=r.account_check
  WHERE r.request_uid=? AND r.consumer_id=? AND r.request_type='erasure'
    AND v.review_id=? AND v.actor_id=? AND v.policy_version=? AND v.revoked_at IS NULL
    AND v.approved_at<=? AND v.expires_at>? AND NOT EXISTS (
      SELECT 1 FROM consumer_data_request_events e WHERE e.request_uid=r.request_uid AND e.action='erase'
    )
), guarded AS (
  SELECT s.*,
    EXISTS (SELECT 1 FROM consumer_data_grants g WHERE g.consumer_id=s.consumer_id AND (
      (g.snapshot_json IS NOT NULL AND g.retain_until>s.as_of) OR EXISTS (
        SELECT 1 FROM consumer_data_obligations o WHERE o.grant_id=g.id AND o.released_at IS NULL
          AND o.triggered_at<=s.as_of AND (o.kind='legal_hold' OR o.retain_until IS NULL OR o.retain_until>s.as_of)
      ))) AS held,
    ((SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN (${catalog}))<>?
      OR EXISTS (SELECT 1 FROM consumers) OR EXISTS (SELECT 1 FROM consent_records)
      OR EXISTS (SELECT 1 FROM lead_offers) OR EXISTS (SELECT 1 FROM lead_transfers)
      OR EXISTS (SELECT 1 FROM consumer_provider_links l LEFT JOIN customers c
        ON c.id=l.customer_id AND c.workspace_id=l.workspace_id WHERE l.consumer_id=s.consumer_id AND c.id IS NULL)
      OR EXISTS (SELECT 1 FROM consumer_data_grants g LEFT JOIN consumer_provider_links l
        ON l.id=g.link_id AND l.consumer_id=g.consumer_id AND l.workspace_id=g.workspace_id
        WHERE g.consumer_id=s.consumer_id AND l.id IS NULL AND (g.revoked_at IS NULL OR g.snapshot_json IS NOT NULL))
      OR EXISTS (SELECT 1 FROM consumer_provider_links l JOIN portal_tokens p
        ON p.customer_id=l.customer_id AND p.workspace_id=l.workspace_id
        JOIN consumer_provider_links peer ON peer.customer_id=l.customer_id AND peer.workspace_id=l.workspace_id
          AND peer.consumer_id<>l.consumer_id
        WHERE l.consumer_id=s.consumer_id AND p.used_at IS NULL)
      OR EXISTS (SELECT 1 FROM consumer_provider_links l JOIN jobs j
        ON j.customer_id=l.customer_id AND j.workspace_id=l.workspace_id
        JOIN lead_deliveries d ON d.job_id=j.id AND d.workspace_id=j.workspace_id WHERE l.consumer_id=s.consumer_id)
      OR EXISTS (SELECT 1 FROM pricing_photo_reviews p JOIN pricing_quote_sessions q
        ON q.id=p.session_id AND q.workspace_id=p.workspace_id
        WHERE EXISTS (SELECT 1 FROM consumer_service_requests r JOIN consumer_data_grants g
          ON g.id=r.grant_id AND g.workspace_id=q.workspace_id WHERE r.session_id=q.id AND g.consumer_id=s.consumer_id)
        OR EXISTS (SELECT 1 FROM estimates e JOIN consumer_provider_links l
          ON l.customer_id=e.customer_id AND l.workspace_id=e.workspace_id
          WHERE e.quote_session_id=q.id AND e.workspace_id=q.workspace_id AND l.consumer_id=s.consumer_id))) AS uncertain
  FROM scoped s
)`;

const scopeArgs = ({ requestUid, consumerId, reviewId, actorId }, at) => [at, requestUid, consumerId, reviewId, actorId,
  ACCOUNT_ERASURE_VERSION, at, at, ...requiredTables, requiredTables.length];
const prepare = (db, sql, ...args) => db.prepare(sql).bind(...args);
const getCommit = ({ db, requestUid }) => prepare(db, 'SELECT * FROM account_erasure_commits WHERE request_uid=?', requestUid).first();
const sameCommit = (row, input) => row.consumer_id === input.consumerId && row.review_id === input.reviewId
  && row.actor_id === input.actorId && row.policy_version === ACCOUNT_ERASURE_VERSION;

async function inspect(input, at) {
  const row = await prepare(input.db, `${scope} SELECT * FROM guarded`, ...scopeArgs(input, at)).first();
  if (!row || !/^synthetic\+[a-z0-9-]{1,64}@example\.com$/.test(row.email)
    || !(row.approved_at >= Date.parse(row.verified_at))
    || row.account_check !== await accountCheck(row.request_uid, row.subject_id, row.email)) return { state: 'review-required' };
  if (row.held) return { state: 'retention-hold' };
  if (row.uncertain) return { state: 'coverage-review-required' };
  return { row };
}

async function leadsAction(input, row, operation, accountCommitId) {
  const response = await input.leads.fetch(new Request(`https://leads.internal/dsar/requests/${input.requestUid}/account-erasure-${operation}`, {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json', 'x-dsar-actor-id': input.actorId },
    body: JSON.stringify({ reviewId: input.reviewId, subjectId: row.subject_id, accountCheck: row.account_check,
      policyVersion: ACCOUNT_ERASURE_VERSION, ...(accountCommitId ? { accountCommitId } : {}) }),
  }));
  if (response.status === 409) return { state: 'leads-review-required' };
  if (response.status !== 200) throw new Error('Leads erasure proof unavailable');
  const proof = JSON.parse(await readBoundedText(response, 4096));
  if (proof?.ok !== true) throw new Error('Invalid Leads erasure receipt');
  return proof;
}

function erasureBatch(input, row, leadsCommittedAt, at, id) {
  const { db, consumerId, requestUid, reviewId, actorId } = input;
  const sql = (query, ...values) => prepare(db, query, ...values);
  const date = new Date(at).toISOString();
  // The first statement checks the same scope inside this transaction. A
  // failed or changed hold, link or review supplies a NULL required key.
  const checkpoint = sql(`${scope} INSERT INTO account_erasure_commits VALUES ((SELECT request_uid FROM guarded
    WHERE held=0 AND uncertain=0 AND subject_id=? AND account_check=? AND verified_at=? AND email=? AND approved_at=?),
    ?,?,?,?,?,?,?,?,?)`, ...scopeArgs(input, at), row.subject_id, row.account_check, row.verified_at, row.email, row.approved_at,
  id, reviewId, actorId, consumerId, row.subject_id, row.account_check, ACCOUNT_ERASURE_VERSION, leadsCommittedAt, at);
  const receipt = { requestUid, consumerId, subjectId: row.subject_id, verifiedAt: row.verified_at, email: row.email,
    accountCheck: row.account_check, requestType: 'erasure' };
  return [
    checkpoint,
    sql(`INSERT INTO consumer_data_request_events VALUES (?,?,'erase',?,?,?,NULL)`, id, requestUid, actorId, reviewId, at),
    readerLifecycleBatchStatement(db, receipt, { id, action: 'erase', at }),
    sql('DELETE FROM consumer_passkeys WHERE consumer_id=?', consumerId),
    sql('DELETE FROM consumer_oauth_identities WHERE consumer_id=?', consumerId),
    sql("DELETE FROM email_verification_tokens WHERE subject_type='consumer' AND subject_id=?", consumerId),
    sql(`DELETE FROM portal_tokens WHERE EXISTS (SELECT 1 FROM consumer_provider_links l
      WHERE l.consumer_id=? AND l.customer_id=portal_tokens.customer_id AND l.workspace_id=portal_tokens.workspace_id
      AND NOT EXISTS (SELECT 1 FROM consumer_provider_links peer WHERE peer.customer_id=l.customer_id
        AND peer.workspace_id=l.workspace_id AND peer.consumer_id<>l.consumer_id))`, consumerId),
    sql('UPDATE account_export_snapshots SET ciphertext=NULL,iv=NULL WHERE consumer_id=? AND ciphertext IS NOT NULL', consumerId),
    sql('UPDATE tenant_memberships SET revoked_at=?,revoked_by=? WHERE consumer_id=? AND revoked_at IS NULL', at, actorId, consumerId),
    sql(`UPDATE consumer_data_grants SET revoked_at=COALESCE(revoked_at,?),
      erased_at=CASE WHEN snapshot_json IS NOT NULL THEN ? ELSE erased_at END,snapshot_json=NULL WHERE consumer_id=?`, at, at, consumerId),
    sql('DELETE FROM consumer_provider_links WHERE consumer_id=?', consumerId),
    sql('DELETE FROM consumer_data_subject_links WHERE consumer_id=?', consumerId),
    sql(`UPDATE consumer_accounts SET email=?,first_name='',last_name='',phone='',verified_phone=NULL,phone_verified_at=NULL,
      email_verified_at=NULL,last_seen_at=NULL,updated_at=? WHERE id=?`, `erased+${id}@example.com`, date, consumerId),
  ];
}

async function finish(input, commit) {
  const proof = await leadsAction(input, commit, 'finish', commit.id);
  return proof.state === 'completed' ? outcome(200, 'completed', { stores: counts }) : unavailable();
}

// Unregistered synthetic service. The caller supplies the isolated bindings
// and exact reviewed operator, case and account. A dry run records no claims.
export async function reviewAccountErasure(input = {}) {
  const { scope: activation, consumerId, requestUid, reviewId, actorId, dryRun = true, now = Date.now } = input;
  if (activation !== 'isolated-synthetic') return outcome(404, 'unavailable');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(consumerId ?? '') || !/^dsar_[a-f0-9]{16,64}$/.test(requestUid ?? '')
    || !/^review_[a-f0-9]{16,64}$/.test(reviewId ?? '') || !/^operator_[a-f0-9]{16,64}$/.test(actorId ?? '')
    || typeof dryRun !== 'boolean') return outcome(409, 'review-required');
  try {
    const prior = await getCommit(input);
    if (prior) {
      if (!sameCommit(prior, input)) return outcome(409, 'review-required');
      return dryRun ? outcome(200, 'account-committed', { dryRun, stores: counts }) : await finish(input, prior);
    }
    const { row, state } = await inspect(input, now());
    if (!row) return outcome(409, state, { dryRun });
    let lead = await leadsAction(input, row, 'plan');
    if (lead.state === 'leads-review-required') return outcome(409, lead.state, { dryRun });
    if (!['ready', 'leads-completed'].includes(lead.state)) return unavailable();
    if (dryRun) return outcome(200, lead.state, { dryRun, stores: counts });
    if (lead.state === 'ready') {
      const fresh = await inspect(input, now());
      if (!fresh.row) return outcome(409, fresh.state);
      if (fresh.row.account_check !== row.account_check || fresh.row.verified_at !== row.verified_at
        || fresh.row.approved_at !== row.approved_at) return outcome(409, 'review-required');
      lead = await leadsAction(input, row, 'apply');
    }
    if (lead.state === 'leads-review-required') return outcome(409, lead.state);
    if (lead.state !== 'leads-completed' || !(Date.parse(lead.completedAt) >= Date.parse(row.verified_at))
      || lead.summary?.contractorNoticesSent !== 0) return unavailable();

    try {
      await input.db.batch(erasureBatch(input, row, lead.completedAt, now(), crypto.randomUUID()));
    } catch {
      const recovered = await getCommit(input);
      if (recovered) return sameCommit(recovered, input) ? await finish(input, recovered) : outcome(409, 'review-required');
      const current = await inspect(input, now());
      return current.row ? unavailable() : outcome(409, current.state, { leadsCommitted: true });
    }
    const committed = await getCommit(input);
    return committed && sameCommit(committed, input) ? await finish(input, committed) : unavailable();
  } catch {
    return unavailable();
  }
}
