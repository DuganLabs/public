import { accountCheck, readerLifecycleBatchStatement } from './platform-dsar.js';

// Account half of the isolated reviewed erasure. Keep this service function
// unregistered until a reviewed caller can supply the authenticated actor,
// account and review. Its only platform mutation is the reader-choice batch.
export async function recoverReviewedReaderErasure({ db, leads, scope, consumerId, requestUid, actorId, reviewId }) {
  const blocked = { status: 409, state: 'review-required' };
  if (scope !== 'isolated-synthetic') return { status: 404, state: 'unavailable' };
  if (!/^dsar_[0-9a-f]{16,64}$/.test(requestUid ?? '') || !/^operator_[0-9a-f]{16,64}$/.test(actorId ?? '')
    || !/^review_[0-9a-f]{16,64}$/.test(reviewId ?? '') || !/^[a-zA-Z0-9_-]{1,128}$/.test(consumerId ?? '')) return blocked;

  const account = `FROM consumer_data_requests r
    JOIN consumer_accounts a ON a.id=r.consumer_id AND a.email_verified_at=r.verified_at
    JOIN consumer_data_subject_links s ON s.consumer_id=r.consumer_id AND s.subject_id=r.subject_id AND s.verified_at=r.verified_at
    WHERE r.request_uid=? AND r.consumer_id=? AND r.request_type='erasure'`;
  const bindings = [requestUid, consumerId];
  const sql = (text, ...params) => db.prepare(text).bind(...params);
  const receipt = await sql(`SELECT r.subject_id AS subjectId,r.verified_at AS verifiedAt,r.account_check AS accountCheck,
    r.request_type AS requestType,a.email ${account}`, ...bindings).first();
  if (!receipt || !/^synthetic\+[a-z0-9-]{1,64}@example\.com$/.test(receipt.email)) return blocked;
  if (receipt.accountCheck !== await accountCheck(requestUid, receipt.subjectId, receipt.email)) return blocked;

  const readCompleted = () => sql(`SELECT actor_id, review_id FROM consumer_data_request_events
    WHERE request_uid=? AND action='erase'`, requestUid).first();
  const outcome = row => row?.actor_id === actorId && row.review_id === reviewId
    ? { status: 200, state: 'already-completed' } : blocked;
  const prior = await readCompleted();
  if (prior) return outcome(prior);

  // Leads matches the approved actor and review, commits and audits atomically,
  // and reconciles retries before returning. No account claim precedes that proof.
  const retry = { status: 503, state: 'reconciliation-required' };
  try {
    const response = await leads.fetch(new Request(`https://leads.internal/dsar/requests/${requestUid}/reviewed-erasure`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-dsar-actor-id': actorId },
      body: JSON.stringify({ reviewId, subjectId: receipt.subjectId }), redirect: 'error',
    }));
    if (response.status === 409) return blocked;
    if (response.status !== 200) return retry;
    const result = await response.json();
    if (result?.ok !== true || !['completed', 'already-completed'].includes(result.state)
      || !(Date.parse(result.completedAt) >= Date.parse(receipt.verifiedAt))
      || result.summary?.contractorNoticesSent !== 0) return retry;
  } catch {
    return retry;
  }

  const id = crypto.randomUUID();
  const at = Date.now();
  const claim = sql(`INSERT INTO consumer_data_request_events
    SELECT ?,r.request_uid,'erase',?,?,?,NULL ${account}
      AND r.subject_id=? AND r.verified_at=? AND r.account_check=? AND a.email=?`, id, actorId, reviewId, at,
  ...bindings, receipt.subjectId, receipt.verifiedAt, receipt.accountCheck, receipt.email);
  const remove = readerLifecycleBatchStatement(db, { ...receipt, consumerId, requestUid }, { id, action: 'erase', at });
  try {
    const [used, deleted] = await db.batch([claim, remove]);
    if (used.meta.changes !== 1) return blocked;
    return { status: 200, state: 'completed', removed: deleted.meta.changes };
  } catch {
    const committed = await readCompleted();
    return committed ? outcome(committed) : retry;
  }
}
