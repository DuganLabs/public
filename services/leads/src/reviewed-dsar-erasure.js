import { commitReviewedErasure } from './audit-log.js';
import { DEFAULT_RETENTION_DAYS, subjectIdFor } from './consent-ledger.js';
import { leadScrubFields } from './dsar-erasure-sql.js';
import { hashEmail, iso, sha256, unseal } from './ledger.js';
import { ACCOUNT_ERASURE_VERSION, leadsErasurePolicy } from '../../../libs/greenput/src/account-erasure-policy.js';
import { readBoundedText } from '../../../libs/greenput/src/tenant-request.js';

const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const reply = (status, body) => Response.json(body, { status, headers });
const fail = (status, error) => reply(status, { error });
const syntheticEmail = /^synthetic\+[a-z0-9-]{1,64}@example\.com$/;
const commitIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const leadsTables = Object.values(leadsErasurePolicy).flat().map(name => name === 'contractor_notices' ? 'dsar_contractor_notices' : name);
const requiredTables = [...leadsTables, 'dsar_account_erasure_receipts', 'dsar_export_tokens', 'consent_ledger_contacts'];
const catalog = requiredTables.map(() => '?').join(',');

function eligibleCase({ receipt, email, actorId, reviewId, policyVersion, accountCheck, now }) {
  const { id, subject_id: subject, contact_enc: sealed, verified_at: verifiedAt } = receipt;
  const at = iso(now);
  const wholeAccount = policyVersion ? `AND (SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN (${catalog}))=?
    AND NOT EXISTS (SELECT 1 FROM opt_out_review_queue q WHERE q.subject_id=r.subject_id
      AND q.status='pending' AND q.message_excerpt_enc IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM revocation_propagations p WHERE p.subject_id=r.subject_id)` : '';
  return { sql: `SELECT r.id FROM dsar_requests r JOIN dsar_erasure_reviews v ON v.request_id=r.id
    WHERE r.id=? AND r.status='verified' AND r.request_type='erasure' AND r.contact_channel='email'
      AND r.verification_method='email_code' AND r.source='greenput' AND r.intake_channel='web_form'
      AND r.subject_id=? AND r.contact_enc=? AND r.verified_at=?
      AND v.review_id=? AND v.actor_id=? AND v.subject_id=r.subject_id AND v.verified_at=r.verified_at
      AND v.policy_version IS ? AND v.account_check IS ?
      AND v.approved_at>=r.verified_at AND v.approved_at<=? AND v.expires_at>? AND v.revoked_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM project_inquiries p WHERE p.subject_id=r.subject_id AND p.legal_hold=1)
      AND NOT EXISTS (SELECT 1 FROM dsar_contractor_notices n WHERE n.subject_id=r.subject_id)
      AND NOT EXISTS (SELECT 1 FROM leads l WHERE lower(l.email)=? AND (
        EXISTS (SELECT 1 FROM bookings b WHERE b.lead_id=l.id)
        OR EXISTS (SELECT 1 FROM lead_events e WHERE e.lead_id=l.id))) ${wholeAccount}`,
  values: [id, subject, sealed, verifiedAt, reviewId, actorId, policyVersion, accountCheck, at, at, email,
    ...(policyVersion ? [...requiredTables, requiredTables.length] : [])] };
}

function erasureStatements(db, context) {
  const { receipt, email, emailHash, actorId, reviewId, policyVersion, now } = context;
  const { id, subject_id: subject } = receipt;
  const at = iso(now);
  const prepare = (sql, ...args) => db.prepare(sql).bind(...args);
  const eligible = eligibleCase(context);
  // A stale precondition yields NULL and aborts the batch at the required key.
  const commit = prepare(`INSERT INTO dsar_erasure_commits VALUES ((${eligible.sql}), ?, ?, ?, json_object(
    'scrubbedLeads', (SELECT count(*) FROM leads WHERE lower(email)=?),
    'scrubbedInquiries', (SELECT count(*) FROM project_inquiries WHERE subject_id=?),
    'purgedConsentContacts', (SELECT count(*) FROM consent_ledger_contacts WHERE subject_id=?),
    'retainedConsentStubCount', (SELECT count(*) FROM consent_ledger WHERE subject_id=?),
    'erasureEventCount', (SELECT count(DISTINCT channel) FROM consent_ledger WHERE subject_id=?),
    'contractorNoticesSent', 0,
    'appliedExceptions', (SELECT json_group_array(code) FROM (
      SELECT 'ccpa_audit_log_retention' AS code
      UNION ALL SELECT 'tcpa_consent_proof_stub' WHERE EXISTS (SELECT 1 FROM leads WHERE lower(email)=?)
        OR EXISTS (SELECT 1 FROM consent_ledger WHERE subject_id=?)
      UNION ALL SELECT 'can_spam_suppression' WHERE EXISTS (SELECT 1 FROM suppressions WHERE email_hash=?)
      UNION ALL SELECT 'tcpa_internal_dnc' WHERE EXISTS (SELECT 1 FROM internal_dnc WHERE subject_id=?)
    ))))`, ...eligible.values, reviewId, actorId, at, email, subject, subject, subject, subject, email, subject, emailHash, subject);

  const preferences = policyVersion ? [
    prepare('UPDATE preferences_link_requests SET revoked_at=? WHERE subject_id=? AND revoked_at IS NULL', at, subject),
    prepare(`UPDATE consumer_preferences SET resubscribe_pending_json='{}',updated_at=? WHERE subject_id=?
      AND resubscribe_pending_json<>'{}'`, at, subject),
    prepare(`UPDATE opt_out_review_queue SET message_excerpt_enc=NULL WHERE subject_id=? AND status<>'pending'`, subject),
  ] : [];

  return [
    commit,
    prepare(`UPDATE leads SET ${leadScrubFields} WHERE lower(email)=?`, email),
    prepare(`UPDATE project_inquiries SET subject_id=NULL,email_enc=NULL,question_enc=NULL,ip_hash=NULL,
      submission_hash=NULL,erased_at=? WHERE subject_id=?`, at, subject),
    prepare('DELETE FROM consent_ledger_contacts WHERE subject_id=?', subject),
    prepare(`INSERT INTO consent_ledger (subject_id,channel,purpose,seller_id,event_type,recorded_at,
      retention_until,capture_method,reason)
      SELECT subject_id,channel,'*','','erasure',?,MAX(?, (
        SELECT MAX(retention_until) FROM consent_ledger WHERE subject_id=?
      )),'dsar_erasure','dsar_erasure'
      FROM consent_ledger WHERE subject_id=? GROUP BY subject_id,channel`,
    at, iso(now + DEFAULT_RETENTION_DAYS * 86_400_000), subject, subject),
    prepare(`UPDATE dsar_export_tokens SET revoked_at=? WHERE subject_id=? AND revoked_at IS NULL`, at, subject),
    ...preferences,
    prepare(`UPDATE dsar_requests SET contact_enc=NULL,correction_payload_json=NULL,updated_at=? WHERE subject_id=?`, at, subject),
    prepare(`UPDATE dsar_requests SET status=?, completed_at=?,
      fulfillment_summary_json=(SELECT summary_json FROM dsar_erasure_commits WHERE request_id=?),
      exception_codes_json=(SELECT json_extract(summary_json,'$.appliedExceptions') FROM dsar_erasure_commits WHERE request_id=?)
      WHERE id=?`, policyVersion ? 'in_progress' : 'fulfilled', policyVersion ? null : at, id, id, id),
  ];
}

async function completion(db, id, reviewId, actorId, policyVersion) {
  return db.prepare(`SELECT c.committed_at,c.summary_json FROM dsar_erasure_commits c
    JOIN dsar_requests r ON r.id=c.request_id ${policyVersion ? "AND r.status IN ('in_progress','fulfilled')"
    : "AND r.completed_at=c.committed_at AND r.status='fulfilled'"}
    JOIN compliance_audit_log a ON a.subject_id=r.subject_id AND a.actor_id=c.actor_id AND a.event_category='dsar_step'
      AND a.recorded_at=c.committed_at AND a.event_action=?
      AND json_extract(a.details_json,'$.requestUid')=r.request_uid
      AND json_extract(a.details_json,'$.reviewId')=c.review_id
    WHERE c.request_id=? AND c.review_id=? AND c.actor_id=?`)
    .bind(policyVersion ? 'dsar_account_leads_erased' : 'dsar_erasure_fulfilled', id, reviewId, actorId).first();
}

const outcome = (commit, state) => reply(200, {
  ok: true, state, completedAt: commit.committed_at, summary: JSON.parse(commit.summary_json),
});

async function finishAccountErasure(env, receipt, context, leadsCommittedAt) {
  const { requestUid, reviewId, actorId, subjectId, policyVersion, accountCommitId, now } = context;
  const db = env.DB;
  const at = iso(now);
  const existing = () => db.prepare(`SELECT f.account_commit_id FROM dsar_account_erasure_receipts f
    JOIN dsar_requests r ON r.id=f.request_id AND r.status='fulfilled' AND r.completed_at=f.recorded_at
    JOIN compliance_audit_log a ON a.subject_id=r.subject_id AND a.actor_id=f.actor_id AND a.recorded_at=f.recorded_at
      AND a.event_category='dsar_step' AND a.event_action='dsar_account_erasure_fulfilled'
      AND json_extract(a.details_json,'$.requestUid')=r.request_uid AND json_extract(a.details_json,'$.reviewId')=f.review_id
      AND json_extract(a.details_json,'$.accountCommitId')=f.account_commit_id
    WHERE f.request_id=? AND f.review_id=? AND f.actor_id=?`).bind(receipt.id, reviewId, actorId).first();
  const resultFor = row => row.account_commit_id === accountCommitId ? reply(200, { ok: true, state: 'completed' })
    : fail(409, 'review-required');
  const prior = await existing();
  if (prior) return resultFor(prior);
  const statements = [
    db.prepare(`INSERT INTO dsar_account_erasure_receipts VALUES ((SELECT r.id FROM dsar_requests r
      JOIN dsar_erasure_commits c ON c.request_id=r.id AND c.committed_at=? AND c.review_id=? AND c.actor_id=?
      WHERE r.id=? AND r.status='in_progress'),?,?,?,?)`)
      .bind(leadsCommittedAt, reviewId, actorId, receipt.id, accountCommitId, reviewId, actorId, at),
    db.prepare(`UPDATE dsar_requests SET status='fulfilled',completed_at=?,updated_at=?,
      fulfillment_summary_json=json_set(fulfillment_summary_json,'$.accountErasureCommitted',json('true')) WHERE id=?`)
      .bind(at, at, receipt.id),
  ];
  try {
    await commitReviewedErasure(env, { requestUid, reviewId, actorId, subjectId, policyVersion, accountCommitId }, now, statements);
  } catch { /* Check the durable account receipt after an ambiguous write. */ }
  const recorded = await existing();
  return recorded ? resultFor(recorded) : fail(503, 'erasure-reconciliation-required');
}

export async function reviewedErasureRoute(request, env, requestUid, now, operation = 'reader') {
  // The service-binding action has no public proxy and is disabled in every
  // checked-in deployment. Only dedicated synthetic bindings may enable it.
  if (env.DSAR_ERASURE_SCOPE !== 'isolated-synthetic' || new URL(request.url).origin !== 'https://leads.internal') {
    return fail(404, 'not-found');
  }
  if (request.method !== 'POST') return fail(405, 'method-not-allowed');
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return fail(415, 'json-required');
  const actorId = request.headers.get('x-dsar-actor-id');
  if (!/^dsar_[0-9a-f]{16,64}$/.test(requestUid) || !/^operator_[0-9a-f]{16,64}$/.test(actorId ?? '')) {
    return fail(400, 'invalid-erasure-reference');
  }
  let body;
  try { body = JSON.parse(await readBoundedText(request, 512)); }
  catch { return fail(400, 'invalid-erasure-reference'); }
  const reviewId = body?.reviewId;
  const subjectId = body?.subjectId;
  const policyVersion = operation === 'reader' ? null : ACCOUNT_ERASURE_VERSION;
  const accountCheck = policyVersion ? body?.accountCheck : null;
  const accountCommitId = operation === 'finish' ? body?.accountCommitId : null;
  if (typeof reviewId !== 'string' || !/^review_[0-9a-f]{16,64}$/.test(reviewId)
    || typeof subjectId !== 'string' || !/^sub_[0-9a-f]{64}$/.test(subjectId)
    || (policyVersion && (body?.policyVersion !== policyVersion || typeof accountCheck !== 'string' || !/^[a-f0-9]{64}$/.test(accountCheck)))
    || (operation === 'finish' && (typeof accountCommitId !== 'string' || !commitIdPattern.test(accountCommitId)))
    || Object.keys(body).length !== (operation === 'finish' ? 5 : policyVersion ? 4 : 2)) {
    return fail(400, 'invalid-erasure-reference');
  }
  const db = env.DB;
  try {
    const receipt = await db.prepare(`SELECT r.* FROM dsar_requests r JOIN dsar_erasure_reviews v ON v.request_id=r.id
      WHERE r.request_uid=? AND v.review_id=? AND v.actor_id=? AND r.subject_id=?
        AND v.policy_version IS ? AND v.account_check IS ? ${operation === 'finish' ? '' : 'AND v.revoked_at IS NULL'}
        AND v.subject_id=r.subject_id AND v.verified_at=r.verified_at AND r.request_type='erasure'
        AND r.contact_channel='email' AND r.verification_method='email_code' AND r.source='greenput' AND r.intake_channel='web_form'`)
      .bind(requestUid, reviewId, actorId, subjectId, policyVersion, accountCheck).first();
    if (!receipt) return fail(409, 'review-required');
    const readCompletion = () => completion(db, receipt.id, reviewId, actorId, policyVersion);
    const prior = await readCompletion();
    const completedState = policyVersion ? 'leads-completed' : 'already-completed';
    if (operation === 'finish') return prior
      ? finishAccountErasure(env, receipt, { requestUid, reviewId, actorId, subjectId, policyVersion, accountCommitId, now }, prior.committed_at)
      : fail(409, 'review-required');
    if (prior) return outcome(prior, completedState);
    if (receipt.status !== 'verified') return fail(409, 'review-required');
    const email = await unseal(env, receipt.contact_enc).catch(() => null);
    if (!syntheticEmail.test(email ?? '') || await subjectIdFor(env, email) !== receipt.subject_id
      || (policyVersion && await sha256(JSON.stringify([requestUid, subjectId, email])) !== accountCheck)) {
      return fail(409, 'review-required');
    }
    const context = { receipt, email, emailHash: await hashEmail(env, email), actorId, reviewId, policyVersion, accountCheck, now };
    if (operation === 'plan') {
      const eligible = eligibleCase(context);
      return await db.prepare(eligible.sql).bind(...eligible.values).first()
        ? reply(200, { ok: true, state: 'ready' }) : fail(409, 'review-required');
    }
    const statements = erasureStatements(db, context);
    try {
      const result = await commitReviewedErasure(env, { requestUid, reviewId, subjectId, actorId, policyVersion }, now, statements);
      if (result.status !== 201) return fail(503, 'erasure-reconciliation-required');
    } catch (error) {
      const committed = await readCompletion();
      if (committed) return outcome(committed, completedState);
      if (/NOT NULL constraint failed: dsar_erasure_commits\.request_id/i.test(error?.message)) {
        return fail(409, 'review-required');
      }
      return fail(503, 'erasure-reconciliation-required');
    }
    const committed = await readCompletion();
    return committed ? outcome(committed, policyVersion ? completedState : 'completed') : fail(503, 'erasure-reconciliation-required');
  } catch {
    return fail(503, 'erasure-reconciliation-required');
  }
}
