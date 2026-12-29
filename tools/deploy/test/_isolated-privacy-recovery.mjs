import { readerLifecycleBatchStatement } from '../../../libs/greenput/src/platform-dsar.js';
import { getDsarRequest } from '../../../services/leads/src/dsar.js';
import { sha256 } from '../../../services/leads/src/ledger.js';

// This checkpoint table exists only in disposable test databases.
export const recoveryFixtureSchema = `CREATE TABLE fixture_erasure_attempts (
  request_uid TEXT PRIMARY KEY, claim_id TEXT NOT NULL, actor_id TEXT NOT NULL,
  review_id TEXT NOT NULL, reviewed_at INTEGER NOT NULL
)`;

const accountScope = `FROM consumer_data_requests r
  JOIN consumer_accounts a ON a.id=r.consumer_id AND a.email_verified_at=r.verified_at
  JOIN consumer_data_subject_links s
    ON s.consumer_id=r.consumer_id AND s.subject_id=r.subject_id AND s.verified_at=r.verified_at
  WHERE r.request_uid=? AND r.consumer_id=? AND r.subject_id=? AND r.verified_at=?
    AND r.account_check=? AND r.received_at=? AND r.request_type='erasure' AND a.email=?`;

export async function recoverFixtureErasure({ account, leads, receipt, review, eraseLeads }) {
  const { requestUid, consumerId, subjectId, verifiedAt, accountCheck, receivedAt, email, requestType } = receipt;
  const { id, actorId, reviewId, at } = review;
  if (account === leads.DB || email !== `${consumerId}@example.com` || !/^reader-proof-lost-\d+$/.test(consumerId)
    || requestType !== 'erasure' || !/^fixture-[a-z-]+$/.test(actorId) || !/^fixture-[a-z-]+$/.test(reviewId)
    || accountCheck !== await sha256(JSON.stringify([requestUid, subjectId, email]))) {
    throw new Error('Invalid synthetic erasure scope');
  }
  const bindings = [requestUid, consumerId, subjectId, verifiedAt, accountCheck, receivedAt, email];
  const sql = (query, ...values) => account.prepare(query).bind(...values);
  const reader = readerLifecycleBatchStatement(account, receipt, { id, at, action: 'erase' });
  if (!await sql(`SELECT 1 ${accountScope}`, ...bindings).first()) throw new Error('Account linkage changed');

  const readLeads = async () => {
    const { status, body } = await getDsarRequest(leads, requestUid);
    const entry = body?.request;
    if (status !== 200 || entry?.requestUid !== requestUid || entry.subjectId !== subjectId
      || entry.requestType !== requestType || entry.source !== 'greenput' || entry.intakeChannel !== 'web_form'
      || entry.contactChannel !== 'email' || entry.verificationMethod !== 'email_code'
      || entry.clock.receivedAt !== receivedAt || !(Date.parse(entry.verifiedAt) >= Date.parse(receivedAt))) {
      throw new Error('Leads request does not match the reviewed account receipt');
    }
    return entry;
  };

  // Reserve before calling Leads. If the result is uncertain, only a matching
  // fulfilled request and audit can advance the account step on a retry.
  let entry = await readLeads();
  if (!['verified', 'fulfilled'].includes(entry.status)) throw new Error('Leads requires reconciliation');
  const readCompleted = () => sql(`SELECT id AS claim_id, actor_id, review_id, occurred_at AS reviewed_at
    FROM consumer_data_request_events WHERE request_uid=? AND action='erase'`, requestUid).first();
  if (entry.status === 'verified' && await readCompleted()) {
    throw new Error('Account completion precedes Leads fulfillment');
  }
  const reserved = entry.status === 'verified' && await sql(`INSERT INTO fixture_erasure_attempts
    SELECT ?,?,?,?,? ${accountScope} ON CONFLICT(request_uid) DO NOTHING`,
    requestUid, id, actorId, reviewId, at, ...bindings).run();
  const matchesReview = row => row?.claim_id === id && row.actor_id === actorId
    && row.review_id === reviewId && row.reviewed_at === at;
  const attempt = await sql('SELECT * FROM fixture_erasure_attempts WHERE request_uid=?', requestUid).first();
  if (!matchesReview(attempt)) throw new Error('Erasure checkpoint conflicts with the reviewed claim');
  if (reserved && reserved.meta.changes === 1) await eraseLeads(requestUid);

  entry = await readLeads();
  const audit = await leads.DB.prepare(`SELECT count(*) AS n FROM compliance_audit_log
    WHERE subject_id=? AND actor_id=? AND event_action='dsar_erasure_fulfilled'
      AND json_extract(details_json,'$.requestUid')=? AND recorded_at=?`)
    .bind(subjectId, actorId, requestUid, entry.completedAt).first();
  if (entry.status !== 'fulfilled' || !(Date.parse(entry.completedAt) >= Date.parse(entry.verifiedAt))
    || entry.fulfillmentSummary?.contractorNoticesSent !== 0 || audit.n !== 1) {
    throw new Error('Leads requires reconciliation');
  }

  const prior = await readCompleted();
  if (prior) {
    if (!matchesReview(prior)) throw new Error('Account completion conflicts with the reviewed claim');
    return { account: 'already-completed', removed: 0 };
  }
  const claim = sql(`INSERT INTO consumer_data_request_events
    SELECT ?,r.request_uid,'erase',?,?,?,NULL ${accountScope}`, id, actorId, reviewId, at, ...bindings);
  try {
    const [used, deleted] = await account.batch([claim, reader]);
    if (used.meta.changes === 1) return { account: 'completed', removed: deleted.meta.changes };
  } catch (error) {
    if (!matchesReview(await readCompleted())) throw error;
    return { account: 'already-completed', removed: 0 };
  }
  throw new Error('Account linkage changed');
}
