// Account-originated F15 cases only. No direct dl-leads DB access, no
// customer-supplied contact matching, verification codes or export URLs.
import { TenantRequestError } from './tenant-request.js';

const UID = /^dsar_[0-9a-f]{16,64}$/;
const SUBJECT = /^sub_[0-9a-f]{64}$/;

const check = (ok, status = 409, code = 'review-required') => {
  if (!ok) throw new TenantRequestError(status, code);
};
const proofOf = (entry) => entry?.source === 'greenput' && entry.intakeChannel === 'web_form'
  && entry.contactChannel === 'email' && entry.verificationMethod === 'email_code'
  && UID.test(entry.requestUid) && SUBJECT.test(entry.subjectId)
  && Number.isFinite(Date.parse(entry.clock?.receivedAt));

// A request-specific equality check catches an email change even when a
// profile writer forgot to refresh the email verification timestamp.
// It is pseudonymous case data, never an identity proof or an access token.
export async function accountCheck(uid, subject, email) {
  const value = JSON.stringify([uid, subject, email.trim().toLowerCase()]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const activeApproval = `EXISTS (SELECT 1 FROM consumer_data_request_events approval
  WHERE r.request_type IN ('access','export') AND approval.request_uid=r.request_uid
  AND approval.action='release' AND approval.occurred_at<=? AND approval.expires_at>?
  AND NOT EXISTS (SELECT 1 FROM consumer_data_request_events used
    WHERE used.request_uid=r.request_uid AND used.action='download')
  AND NOT EXISTS (SELECT 1 FROM consumer_data_requests er
    JOIN consumer_data_request_events e ON e.request_uid=er.request_uid
    WHERE er.consumer_id=r.consumer_id AND e.action='erase' AND e.occurred_at>=approval.occurred_at))`;

const openStatuses = ['pending_verification', 'verified', 'in_progress'];
const closedStatuses = ['fulfilled', 'unverifiable', 'denied_exception', 'rejected'];
const requestLimit = 5;
const matchesReceipt = (entry, receipt) => proofOf(entry)
  && entry.requestUid === receipt.request_uid && entry.subjectId === receipt.subject_id
  && entry.clock.receivedAt === receipt.received_at && entry.requestType === receipt.request_type;
const verifiedSinceIntake = entry => Date.parse(entry.verifiedAt) >= Date.parse(entry.clock.receivedAt);

// Keep F15 authoritative. Inspect only the current account's own receipts.
// The status projection is intentionally separate from fulfillment evidence:
// no contact, subject, case notes, exception data, notices or staff identifiers.
export async function accountRequestSummary(db, consumerId, now, lookup) {
  const recent = at => db.prepare(`SELECT r.*, a.email, ${activeApproval} AS ready,
    release.expires_at, outcome.action AS outcome, outcome.occurred_at AS outcome_at
    FROM consumer_data_requests r
    JOIN consumer_accounts a ON a.id=r.consumer_id AND a.email_verified_at=r.verified_at
    LEFT JOIN consumer_data_request_events release
      ON release.request_uid=r.request_uid AND release.action='release'
    LEFT JOIN consumer_data_request_events outcome
      ON outcome.request_uid=r.request_uid AND outcome.action=CASE
        WHEN r.request_type IN ('access','export') THEN 'download'
        WHEN r.request_type='correction' THEN 'correct'
        WHEN r.request_type='erasure' THEN 'erase' END
    WHERE r.consumer_id=? AND NOT EXISTS (
      SELECT 1 FROM consumer_data_subject_links s WHERE
        (s.subject_id=r.subject_id AND s.consumer_id<>r.consumer_id)
        OR (s.consumer_id=r.consumer_id AND (s.subject_id<>r.subject_id OR s.verified_at<>r.verified_at)))
    ORDER BY ready DESC,r.received_at DESC,r.rowid DESC LIMIT ?`).bind(at, at, consumerId, requestLimit + 1).all();
  const selected = await recent(now());
  // A failure or identity mismatch suppresses only that case. Do not fall
  // back to the local receipt or an unverified download offer.
  const evidence = new Map();
  await Promise.allSettled(selected.results.slice(0, requestLimit).map(async receipt => {
    const uid = receipt.request_uid;
    check(UID.test(uid) && receipt.account_check === await accountCheck(uid, receipt.subject_id, receipt.email));
    const response = await lookup(uid);
    const entry = response?.data?.request;
    check(response?.ok && response.status === 200 && response.data?.ok === true && matchesReceipt(entry, receipt));
    evidence.set(uid, { entry, receipt });
  }));

  // A release can be consumed, or the account reverified, while F15 is
  // responding. Recheck the bounded local view once without extra F15 calls.
  const result = selected.results.length ? await recent(now()) : selected;
  const entries = await Promise.allSettled(result.results.slice(0, requestLimit).map(async receipt => {
    const proof = evidence.get(receipt.request_uid);
    check(proof && proof.receipt.verified_at === receipt.verified_at && proof.receipt.email === receipt.email
      && proof.receipt.account_check === receipt.account_check && matchesReceipt(proof.entry, receipt));
    const { entry } = proof;
    const open = openStatuses.includes(entry.status);
    check(open || closedStatuses.includes(entry.status));
    const verified = ['verified','in_progress','fulfilled'].includes(entry.status);
    if (verified) check(verifiedSinceIntake(entry));
    const requested = Date.parse(entry.clock.receivedAt);
    const deadline = Date.parse(entry.clock.dueAt);
    if (open) check(deadline >= requested);
    const item = {
      type: entry.requestType, status: entry.status, requestedAt: new Date(requested).toISOString(),
      dueAt: open ? new Date(deadline).toISOString() : null,
    };
    const canDownload = verified && ['access','export'].includes(entry.requestType)
      && receipt.ready === 1 && Number.isSafeInteger(receipt.expires_at)
      && Number.isFinite(new Date(receipt.expires_at).getTime()) && receipt.expires_at > now();
    if (verified && receipt.outcome) {
      check(Number.isSafeInteger(receipt.outcome_at) && Number.isFinite(new Date(receipt.outcome_at).getTime()));
      item.accountAction = receipt.outcome;
      item.actionAt = receipt.outcome_at;
    }
    // This surface is read-only. Never return a request ID or grant a download.
    if (canDownload) item.deliveryExpiresAt = receipt.expires_at;
    return item;
  }));
  const visible = entries.filter(row => row.status === 'fulfilled').map(row => row.value);
  return {
    requests: visible,
    requestsUnavailable: visible.length !== entries.length || entries.length < Math.min(requestLimit, selected.results.length),
    requestsLimited: result.results.length > requestLimit,
  };
}
// Internal integration slice for future full-account export/erasure. Never
// consume the existing one-time download receipt for a partial reader export.
// A reviewed erasure route must establish its separate approved operator
// action; this function is read-only and cannot erase or claim fulfillment.
export async function readerLifecyclePreview(db, lookup, { consumerId, requestUid, now = Date.now }) {
  check(typeof consumerId==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(consumerId) && UID.test(requestUid));
  const read = at => db.prepare(`SELECT r.*,a.email,${activeApproval} AS ready
    FROM consumer_data_requests r JOIN consumer_accounts a ON a.id=r.consumer_id AND a.email_verified_at=r.verified_at
    WHERE r.request_uid=? AND r.consumer_id=? AND NOT EXISTS (
      SELECT 1 FROM consumer_data_subject_links s WHERE
        (s.subject_id=r.subject_id AND s.consumer_id<>r.consumer_id)
        OR (s.consumer_id=r.consumer_id AND (s.subject_id<>r.subject_id OR s.verified_at<>r.verified_at)))`)
    .bind(at,at,requestUid,consumerId).first();
  const receipt=await read(now());
  check(receipt && receipt.account_check===await accountCheck(requestUid,receipt.subject_id,receipt.email));
  const response=await lookup(requestUid);
  const proof=response?.data?.request;
  check(response?.ok && response.status===200 && response.data?.ok===true && matchesReceipt(proof,receipt) && verifiedSinceIntake(proof));
  const exportCase=['access','export'].includes(receipt.request_type);
  check(exportCase ? ['verified','in_progress','fulfilled'].includes(proof.status) :
    receipt.request_type==='erasure' && ['verified','in_progress'].includes(proof.status));
  const current=await read(now());
  check(current && current.email===receipt.email && current.verified_at===receipt.verified_at &&
    current.account_check===receipt.account_check && matchesReceipt(proof,current) && (!exportCase || current.ready===1));
  // Read rows only against the exact verified current receipt. A release
  // consumed or erased concurrently is checked again before returning.
  const {results}=await db.prepare(`SELECT c.site_id AS publication,c.kind AS choice,nullif(c.slug,'') AS article
    FROM consumer_reader_choices c JOIN consumer_accounts a ON a.id=c.consumer_id
    WHERE c.consumer_id=? AND a.email=? AND a.email_verified_at=? ORDER BY c.site_id,c.kind,c.slug`)
    .bind(consumerId,current.email,current.verified_at).all();
  const final=await read(now());check(final && final.email===current.email && final.verified_at===current.verified_at &&
    final.account_check===current.account_check && matchesReceipt(proof,final) && (!exportCase || final.ready===1));
  return exportCase ? { preview:true, requiresFullAccountRelease:true, readerChoices:results }
    : { dryRun:true, requiresReviewedErasureAuthority:true, readerChoiceCount:results.length };
}
// Reader-only statement for the existing reviewed FULL-account lifecycle
// transaction. The caller must append it immediately after its single-use
// claim insert, together with the other account data statements. This helper
// does not establish reviewer authority, insert a claim, execute a query,
// expose a route, or consume an independent download. In particular, never
// run a statement from an older completed claim as a standalone transaction.
export function readerLifecycleBatchStatement(db, receipt, claim) {
  const { requestUid,consumerId,subjectId,verifiedAt,email,accountCheck:accountProof,requestType }=receipt??{};
  const { id,action,at }=claim??{};
  check(typeof id==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) && Number.isSafeInteger(at) && UID.test(requestUid) &&
    typeof consumerId==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(consumerId) && SUBJECT.test(subjectId) &&
    typeof email==='string' && Number.isFinite(Date.parse(verifiedAt)) && /^[a-f0-9]{64}$/.test(accountProof));
  const download=action==='download';
  check(download ? ['access','export'].includes(requestType) : action==='erase' && requestType==='erasure');
  const guard=`EXISTS (SELECT 1 FROM consumer_data_request_events e
    JOIN consumer_data_requests r ON r.request_uid=e.request_uid
    JOIN consumer_accounts a ON a.id=r.consumer_id AND a.email_verified_at=r.verified_at
    WHERE e.id=? AND e.action=? AND e.occurred_at=? AND r.request_uid=? AND r.consumer_id=?
      AND r.subject_id=? AND r.verified_at=? AND r.account_check=? AND r.request_type=? AND a.email=?
      AND ${download ? "e.actor_id='self' AND e.review_id IS NULL" : "e.review_id IS NOT NULL AND length(e.review_id)>0"}
      AND NOT EXISTS (SELECT 1 FROM consumer_data_subject_links s WHERE
        (s.subject_id=r.subject_id AND s.consumer_id<>r.consumer_id)
        OR (s.consumer_id=r.consumer_id AND (s.subject_id<>r.subject_id OR s.verified_at<>r.verified_at))))`;
  const args=[consumerId,id,action,at,requestUid,consumerId,subjectId,verifiedAt,accountProof,requestType,email];
  const sql=download ? `SELECT site_id AS publication,kind AS choice,nullif(slug,'') AS article
    FROM consumer_reader_choices WHERE consumer_id=? AND ${guard} ORDER BY site_id,kind,slug`
    : `DELETE FROM consumer_reader_choices WHERE consumer_id=? AND ${guard}`;
  return db.prepare(sql).bind(...args);
}
