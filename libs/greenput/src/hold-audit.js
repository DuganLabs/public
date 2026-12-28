import { TenantRequestError } from './tenant-request.js';

const reference = /^review_[0-9a-f]{16,64}$/;
const code = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(value);
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const time = n => Number.isSafeInteger(n) && n > 0 && Number.isFinite(new Date(n).getTime());
const required = ok => {
  if (!ok) throw new TenantRequestError(403, 'review-required');
};
const fields = ['approved','reviewId','actorId','action','holdId','grantId','workspaceId',
  'tenantId','contractorId','jurisdiction','policyVersion','trigger','retainUntil','reviewedAt','expiresAt'];

// No request handler supplies this resolver. An isolated platform process
// must verify the review and its exact grant scope before returning evidence.
export async function recordReviewedHold({ db, resolveHoldReview, now }, reviewId) {
  required(typeof resolveHoldReview === 'function' && typeof reviewId === 'string' && reference.test(reviewId));
  const evidence = await resolveHoldReview(reviewId);
  const at = now();
  required(evidence?.approved === true && evidence.reviewId === reviewId);
  const { action, actorId, holdId, grantId, workspaceId, tenantId, contractorId, reviewedAt,
    expiresAt, jurisdiction, policyVersion, trigger, retainUntil, placementReviewId } = evidence;
  const place = action === 'place';
  const allowed = place ? fields : [...fields, 'placementReviewId'];
  required(Object.keys(evidence).length === allowed.length && allowed.every(key => Object.hasOwn(evidence, key)));
  required(place || (action === 'release' && typeof placementReviewId === 'string'
    && reference.test(placementReviewId) && placementReviewId !== reviewId));
  required(typeof actorId === 'string' && /^operator_[0-9a-f]{16,64}$/.test(actorId)
    && typeof holdId === 'string' && /^hold_[0-9a-f]{16,64}$/.test(holdId)
    && id(grantId) && id(workspaceId) && Number.isSafeInteger(tenantId) && tenantId > 0
    && Number.isSafeInteger(contractorId) && contractorId > 0
    && code(jurisdiction) && code(policyVersion) && code(trigger)
    && time(at) && time(reviewedAt) && reviewedAt <= at && time(expiresAt) && at < expiresAt
    && (retainUntil === null || (time(retainUntil) && (!place || retainUntil > at))));

  // A release needs the original placement and the unchanged obligation.
  // Historical mandatory exceptions and pre-existing untracked holds are
  // outside this method. Account unlinking never cancels a retention rule.
  const condition = place
    ? 'NOT EXISTS (SELECT 1 FROM consumer_data_obligations o WHERE o.id=?)'
    : `EXISTS (SELECT 1 FROM consumer_data_obligations o
        JOIN consumer_data_hold_events p ON p.hold_id=o.id AND p.grant_id=o.grant_id
          AND p.action='place' AND p.occurred_at=o.triggered_at AND p.review_id=o.justification
        WHERE o.id=? AND o.grant_id=g.id AND o.kind='legal_hold' AND o.released_at IS NULL
          AND p.review_id=? AND p.occurred_at<=? AND o.jurisdiction=? AND o.policy_version=?
          AND o.trigger=? AND o.retain_until IS ?)`;
  const expected = place ? [holdId] : [holdId, placementReviewId, reviewedAt, jurisdiction, policyVersion, trigger, retainUntil];
  const eventId = crypto.randomUUID();
  const receipt = db.prepare(`INSERT INTO consumer_data_hold_events
      (id,hold_id,grant_id,action,actor_id,review_id,reviewed_at,occurred_at)
    SELECT ?,?,g.id,?,?,?,?,? FROM consumer_data_grants g
    WHERE g.id=? AND g.workspace_id=? AND g.tenant_id=? AND g.contractor_id=?
      AND g.mode='grant_keep' AND g.snapshot_json IS NOT NULL AND g.erased_at IS NULL
      AND g.granted_at<=? AND ${condition} ON CONFLICT DO NOTHING`)
    .bind(eventId, holdId, action, actorId, reviewId, reviewedAt, at,
      grantId, workspaceId, tenantId, contractorId, reviewedAt, ...expected);

  // Only this batch's successful receipt can authorize a state change.
  // D1 rolls the receipt back if the obligation write fails.
  const change = place
    ? db.prepare(`INSERT INTO consumer_data_obligations
        (id,grant_id,kind,justification,jurisdiction,policy_version,trigger,triggered_at,retain_until)
      SELECT hold_id,grant_id,'legal_hold',review_id,?,?,?,occurred_at,?
      FROM consumer_data_hold_events WHERE id=?`).bind(jurisdiction, policyVersion, trigger, retainUntil, eventId)
    : db.prepare(`UPDATE consumer_data_obligations SET released_at=?
      WHERE id=? AND grant_id=? AND kind='legal_hold' AND released_at IS NULL
        AND EXISTS (SELECT 1 FROM consumer_data_hold_events WHERE id=?)`).bind(at, holdId, grantId, eventId);
  const [logged, changed] = await db.batch([receipt, change]);
  if (logged.meta.changes !== 1 || changed.meta.changes !== 1) throw new TenantRequestError(409, 'hold-conflict');
  return { action, occurredAt: at };
}
