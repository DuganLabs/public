import { commitReviewedErasure } from './audit-log.js';
import { DEFAULT_RETENTION_DAYS, subjectIdFor } from './consent-ledger.js';
import { leadScrubFields } from './dsar-erasure-sql.js';
import { hashEmail, iso, unseal } from './ledger.js';
import { readBoundedText } from '../../../libs/greenput/src/tenant-request.js';

const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const reply = (status, body) => Response.json(body, { status, headers });
const fail = (status, error) => reply(status, { error });
const syntheticEmail = /^synthetic\+[a-z0-9-]{1,64}@example\.com$/;

function erasureStatements(db, { receipt, email, emailHash, actorId, reviewId, now }) {
  const { id, subject_id: subject, contact_enc: sealed, verified_at: verifiedAt } = receipt;
  const at = iso(now);
  const prepare = (sql, ...args) => db.prepare(sql).bind(...args);
  // The protected snapshot and the mutation use the same transaction. A
  // missing review, changed verification, hold or unknown delivery history
  // yields NULL and the required commit key aborts the batch.
  const commit = prepare(`INSERT INTO dsar_erasure_commits VALUES ((
    SELECT r.id FROM dsar_requests r JOIN dsar_erasure_reviews v ON v.request_id=r.id
    WHERE r.id=? AND r.status='verified' AND r.request_type='erasure' AND r.contact_channel='email'
      AND r.verification_method='email_code' AND r.source='greenput' AND r.intake_channel='web_form'
      AND r.subject_id=? AND r.contact_enc=? AND r.verified_at=?
      AND v.review_id=? AND v.actor_id=? AND v.subject_id=r.subject_id AND v.verified_at=r.verified_at
      AND v.approved_at>=r.verified_at AND v.approved_at<=? AND v.expires_at>? AND v.revoked_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM project_inquiries p WHERE p.subject_id=r.subject_id AND p.legal_hold=1)
      AND NOT EXISTS (SELECT 1 FROM dsar_contractor_notices n WHERE n.subject_id=r.subject_id)
      AND NOT EXISTS (SELECT 1 FROM leads l WHERE lower(l.email)=? AND (
        EXISTS (SELECT 1 FROM bookings b WHERE b.lead_id=l.id)
        OR EXISTS (SELECT 1 FROM lead_events e WHERE e.lead_id=l.id)))
  ), ?, ?, ?, json_object(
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
    ))))`, id, subject, sealed, verifiedAt, reviewId, actorId, at, at, email,
  reviewId, actorId, at, email, subject, subject, subject, subject, email, subject, emailHash, subject);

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
    prepare(`UPDATE dsar_requests SET contact_enc=NULL,correction_payload_json=NULL,updated_at=? WHERE subject_id=?`, at, subject),
    prepare(`UPDATE dsar_requests SET status='fulfilled', completed_at=?,
      fulfillment_summary_json=(SELECT summary_json FROM dsar_erasure_commits WHERE request_id=?),
      exception_codes_json=(SELECT json_extract(summary_json,'$.appliedExceptions') FROM dsar_erasure_commits WHERE request_id=?)
      WHERE id=?`, at, id, id, id),
  ];
}

async function completion(db, id, reviewId, actorId) {
  return db.prepare(`SELECT c.committed_at,c.summary_json FROM dsar_erasure_commits c
    JOIN dsar_requests r ON r.id=c.request_id AND r.completed_at=c.committed_at AND r.status='fulfilled'
    JOIN compliance_audit_log a ON a.subject_id=r.subject_id AND a.actor_id=c.actor_id AND a.event_category='dsar_step'
      AND a.recorded_at=c.committed_at AND a.event_action='dsar_erasure_fulfilled'
      AND json_extract(a.details_json,'$.requestUid')=r.request_uid
      AND json_extract(a.details_json,'$.reviewId')=c.review_id
    WHERE c.request_id=? AND c.review_id=? AND c.actor_id=?`).bind(id, reviewId, actorId).first();
}

const outcome = (commit, state) => reply(200, {
  ok: true, state, completedAt: commit.committed_at, summary: JSON.parse(commit.summary_json),
});

export async function reviewedErasureRoute(request, env, requestUid, now) {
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
  if (typeof reviewId !== 'string' || !/^review_[0-9a-f]{16,64}$/.test(reviewId)
    || typeof subjectId !== 'string' || !/^sub_[0-9a-f]{64}$/.test(subjectId) || Object.keys(body).length !== 2) {
    return fail(400, 'invalid-erasure-reference');
  }
  const db = env.DB;
  try {
    const receipt = await db.prepare(`SELECT r.* FROM dsar_requests r JOIN dsar_erasure_reviews v ON v.request_id=r.id
      WHERE r.request_uid=? AND v.review_id=? AND v.actor_id=? AND r.subject_id=? AND v.revoked_at IS NULL
        AND v.subject_id=r.subject_id AND v.verified_at=r.verified_at AND r.request_type='erasure'
        AND r.contact_channel='email' AND r.verification_method='email_code' AND r.source='greenput' AND r.intake_channel='web_form'`)
      .bind(requestUid, reviewId, actorId, subjectId).first();
    if (!receipt) return fail(409, 'review-required');
    const prior = await completion(db, receipt.id, reviewId, actorId);
    if (prior) return outcome(prior, 'already-completed');
    if (receipt.status !== 'verified') return fail(409, 'review-required');
    const email = await unseal(env, receipt.contact_enc).catch(() => null);
    if (!syntheticEmail.test(email ?? '') || await subjectIdFor(env, email) !== receipt.subject_id) {
      return fail(409, 'review-required');
    }
    const statements = erasureStatements(db, { receipt, email, emailHash: await hashEmail(env, email), actorId, reviewId, now });
    try {
      const result = await commitReviewedErasure(env, { requestUid, reviewId, subjectId: receipt.subject_id, actorId }, now, statements);
      if (result.status !== 201) return fail(503, 'erasure-reconciliation-required');
    } catch (error) {
      const committed = await completion(db, receipt.id, reviewId, actorId);
      if (committed) return outcome(committed, 'already-completed');
      if (/NOT NULL constraint failed: dsar_erasure_commits\.request_id/i.test(error?.message)) {
        return fail(409, 'review-required');
      }
      return fail(503, 'erasure-reconciliation-required');
    }
    const committed = await completion(db, receipt.id, reviewId, actorId);
    return committed ? outcome(committed, 'completed') : fail(503, 'erasure-reconciliation-required');
  } catch {
    return fail(503, 'erasure-reconciliation-required');
  }
}
