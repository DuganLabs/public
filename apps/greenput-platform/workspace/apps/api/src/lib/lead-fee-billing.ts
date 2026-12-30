import type { Env } from '../env';
import {
  confirmOffSessionCharge,
  createOffSessionCharge,
  createStripeCustomer,
  defaultPaymentMethodId,
  getPaymentIntent,
  listCustomerCards,
  refundPaymentIntent,
  retrieveStripeCustomer,
  StripeError,
  type StripePaymentIntent,
} from './stripe';
import { retryFailedUsageTopUpForCustomer } from './usage-balance';
import {
  isDemoWorkspaceSlug,
  PROTECTED_SELF_BOOKING_FEE_STATES_SQL,
  SELF_BOOKING_FEE_CLAIMED,
  SELF_BOOKING_FEE_QUEUED,
  SELF_BOOKING_FEE_RECONCILE,
} from '@greenput/shared/models';

/**
 * Immediate lead-fee charges.
 *
 * The billable event is BOOKING (WS-1, canonical model v14): a booking
 * commit — today schedule-aware delivery — inserts one pending
 * lead_meter_events row (recordLeadMeter) and then calls
 * chargeBookedLeadFee. A staff accept click and a pool accept are state
 * transitions, not bookings, and never reach this file. Nothing is
 * billed before that insert. The call is a no-op when the row was not
 * newly inserted — on conflict recordLeadMeter returns a fresh id that
 * was never written.
 *
 * One Stripe PaymentIntent per meter row, on the platform Customer
 * (GreenPut billing the contractor), not a Connect destination charge.
 * Amount is price_usd converted to cents — the fee only; infrastructure
 * pass-through (usage-balance.ts) is metered and charged on its own
 * rails and is never netted against this amount (FR-1.5). off_session +
 * confirm. Idempotency key `lead-fee-${meterEventId}`
 * (UNIQUE(lead_id, workspace_id) makes that one charge per lead per
 * shop). receipt_email is never set, and this path never creates or
 * sends an invoice.
 *
 * Collected (PaymentIntent succeeded) → status invoiced, payment_status paid.
 * Declines, cancels and no-shows leave the fee standing: the ONLY way a
 * collected fee comes back is refundLeadFee, for proven fraud or
 * platform fault, with the reason recorded (FR-1.4).
 *
 * Not collected → status stays pending:
 *   - no STRIPE_SECRET_KEY → payment_status unconfigured, no Stripe call
 *   - under 50 cents (Stripe's minimum; a $0 override included) → below_minimum
 *   - no saved card → no_payment_method, no PaymentIntent
 *   - declined or authentication_required → failed, PaymentIntent id kept
 * The booking write is not rolled back when a charge that was allowed to
 * start then fails. The gate in lead-billing-gate.ts runs first: with
 * Stripe configured, no saved card means nothing is booked. A decline
 * after that gate leaves the fee pending and pauses further delivery
 * until this charge, or a later chargePendingLeadFees, collects it.
 *
 * A declined create is replayed by Stripe for 24 hours under the same
 * idempotency key, so a later attempt confirms the existing PaymentIntent
 * (`lead-fee-confirm-${id}-${paymentMethodId}`) instead of creating another.
 * A canceled intent may be replaced with `lead-fee-${id}-${paymentMethodId}`.
 *
 * Race: the collector atomically reserves the pending row as processing
 * before creating or confirming an intent. The refund path compares the
 * same snapshot, so only one can win. An uncertain capture stays blocked.
 * If a separate withdrawal waives the row while Stripe captures, the status
 * update is conditional on status = pending, so the row keeps its new
 * status and the capture is not refunded by this path. A
 * payment_intent.succeeded webhook does the same: it marks a pending
 * row paid and does not un-waive. See docs/billing-lead-fees.md.
 *
 * An opt-in isolated staging scheduler owns only new self-booking first
 * attempts. POST /api/billing/lead-fees/collect handles other pending fees. payment_method.attached, customer.updated, and
 * setup_intent.succeeded call retryLeadFeesForStripeCustomer, which is the
 * same collect for the workspace that owns that Stripe customer, and which
 * also retries a failed SMS usage top-up.
 */

/** Stripe customer id on a webhook object, string or expanded. */
function stripeCustomerIdFrom(
  eventType: string,
  object: Record<string, unknown>,
): string | null {
  const raw =
    eventType === 'customer.updated' ? object['id'] : object['customer'];
  if (typeof raw === 'string' && raw.length > 0) return raw;
  if (raw && typeof raw === 'object' && 'id' in raw) {
    const id = (raw as { id?: unknown }).id;
    if (typeof id === 'string' && id.length > 0) return id;
  }
  return null;
}

/**
 * A card was added or the customer changed. Charge whatever lead fees are
 * still pending for that customer. No matching workspace is a no-op.
 */
export async function retryLeadFeesForStripeCustomer(
  env: Env,
  eventType: string,
  object: Record<string, unknown>,
): Promise<void> {
  const customerId = stripeCustomerIdFrom(eventType, object);
  if (!customerId) return;
  const workspace = await env.DB.prepare(
    'SELECT id FROM workspaces WHERE stripe_customer_id = ?',
  )
    .bind(customerId)
    .first<{ id: string }>();
  if (!workspace) return;
  await chargePendingLeadFees(env, workspace.id);
  await retryFailedUsageTopUpForCustomer(env, workspace.id);
}

/** Stripe's minimum charge, in cents. A $1 pilot fee is 100 cents. */
const STRIPE_MIN_CENTS = 50;

export type LeadFeeChargeOutcome =
  | 'paid'
  | 'processing'
  | 'failed'
  | 'no_payment_method'
  | 'below_minimum'
  | 'unconfigured'
  | 'skipped_not_pending'
  /** The public demo workspace (slug `demo`) is never charged. */
  | 'demo_exempt';

export interface LeadFeeChargeResult {
  readonly meterEventId: string;
  readonly status: 'pending' | 'invoiced' | 'refunded' | 'waived';
  readonly paymentStatus: string | null;
  readonly stripePaymentIntentId: string | null;
  readonly outcome: LeadFeeChargeOutcome;
}

export interface LeadFeeCollectReport {
  readonly attempted: number;
  readonly paid: number;
  readonly stillPending: number;
}

interface ChargeRow {
  id: string;
  workspace_id: string;
  lead_id: string;
  service_type: string;
  price_usd: number;
  status: string;
  stripe_payment_intent_id: string | null;
  payment_status: string | null;
  workspace_name: string;
  workspace_email: string;
  workspace_slug: string | null;
  stripe_customer_id: string | null;
}

const METER_STATUSES = ['pending', 'invoiced', 'refunded', 'waived'] as const;
type MeterStatus = (typeof METER_STATUSES)[number];

export async function chargeBookedLeadFee(
  env: Env,
  meterEventId: string,
): Promise<LeadFeeChargeResult> {
  return chargeWithFailureRecord(env, meterEventId, false);
}

function isProtectedSelfBookingFee(state: string | null): boolean {
  return (
    state === SELF_BOOKING_FEE_QUEUED ||
    state === SELF_BOOKING_FEE_CLAIMED ||
    state === SELF_BOOKING_FEE_RECONCILE
  );
}

// Processing already pauses delivery and blocks pending refunds. During an
// active retry a delayed failure event for the prior card can name the SAME
// intent. Keep the original notes behind a transient marker until the
// synchronous provider outcome (or a verified success) resolves the claim.
const CLAIM_PREFIX = '[lead-fee-collect-v1]';
const ACTIVE_CLAIM_SQL = `payment_status IS 'processing'
  AND substr(notes, 1, ${CLAIM_PREFIX.length}) = '${CLAIM_PREFIX}'`;
const RESTORE_NOTES_SQL = `CASE WHEN ${ACTIVE_CLAIM_SQL}
  THEN substr(notes, ${CLAIM_PREFIX.length + 1}) ELSE notes END`;

async function claimCollection(env: Env, row: ChargeRow): Promise<boolean> {
  const updated = await env.DB.prepare(
    `UPDATE lead_meter_events
        SET payment_status = 'processing', notes = ? || notes
      WHERE id = ? AND workspace_id = ? AND lead_id = ? AND price_usd = ?
        AND status = 'pending' AND refund_reason IS NULL
        AND payment_status IS ? AND stripe_payment_intent_id IS ?`,
  )
    .bind(
      CLAIM_PREFIX,
      row.id,
      row.workspace_id,
      row.lead_id,
      row.price_usd,
      row.payment_status,
      row.stripe_payment_intent_id,
    )
    .run();
  return updated.meta?.changes === 1;
}

async function chargeWithFailureRecord(
  env: Env,
  meterEventId: string,
  claimedSelfBooking: boolean,
): Promise<LeadFeeChargeResult> {
  try {
    return await chargeOne(env, meterEventId, claimedSelfBooking);
  } catch (err) {
    // The booking write has already committed. A Stripe failure records
    // the miss and must not fail that request.
    const paymentIntentId =
      err instanceof StripeError ? err.paymentIntentId : null;
    const paymentStatus =
      claimedSelfBooking && !paymentIntentId
        ? SELF_BOOKING_FEE_RECONCILE
        : 'failed';
    try {
      if (paymentStatus === SELF_BOOKING_FEE_RECONCILE) {
        await recordSelfBookingReconciliation(env, meterEventId);
      } else {
        await setPendingPayment(
          env,
          meterEventId,
          paymentStatus,
          paymentIntentId,
        );
      }
    } catch {
      // The row may already be gone or no longer pending.
    }
    const row = await loadRow(env, meterEventId).catch(() => null);
    if (row && row.status !== 'pending') {
      return resultFrom(row, 'skipped_not_pending');
    }
    return {
      meterEventId,
      status: 'pending',
      paymentStatus: row?.payment_status ?? paymentStatus,
      stripePaymentIntentId: row?.stripe_payment_intent_id ?? paymentIntentId,
      outcome: 'failed',
    };
  }
}

/** Charge every still-pending positive fee for one workspace. Not a schedule. */
export async function chargePendingLeadFees(
  env: Env,
  workspaceId: string,
): Promise<LeadFeeCollectReport> {
  const rows =
    (
      await env.DB.prepare(
        `SELECT id FROM lead_meter_events
          WHERE workspace_id = ? AND status = 'pending' AND price_usd > 0
            AND COALESCE(payment_status, '') NOT IN ('processing', ${PROTECTED_SELF_BOOKING_FEE_STATES_SQL})
          ORDER BY created_at`,
      )
        .bind(workspaceId)
        .all<{ id: string }>()
    ).results ?? [];

  let paid = 0;
  for (const row of rows) {
    const charged = await chargeBookedLeadFee(env, row.id);
    if (charged.outcome === 'paid') paid += 1;
  }

  const left = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM lead_meter_events
      WHERE workspace_id = ? AND status = 'pending' AND price_usd > 0`,
  )
    .bind(workspaceId)
    .first<{ n: number }>();

  return {
    attempted: rows.length,
    paid,
    stillPending: Number(left?.n ?? 0),
  };
}

/**
 * Bounded, staging/test-mode-only drain of the atomic self-booking outbox.
 * No public route, historical sweep, new Stripe customer, or automatic retry
 * after a claimed/ambiguous attempt. Stripe's existing event key and verified
 * webhook correlate settlement; an interrupted claim remains visible and
 * blocks delivery until reconciled. A claim acquired by this tick alone can
 * enter the charge path. A missing binding/configuration never charges.
 */
export async function drainSelfBookedLeadFees(env: Env): Promise<number> {
  const workspaceId = env.SELF_BOOKING_COLLECTION_WORKSPACE_ID?.trim();
  if (
    env.ENVIRONMENT !== 'staging' ||
    !workspaceId ||
    !env.STRIPE_SECRET_KEY?.startsWith('sk_test_')
  )
    return 0;

  const candidates =
    (
      await env.DB.prepare(
        `SELECT e.id
       FROM lead_meter_events e
       JOIN jobs j ON j.id = e.job_id AND j.workspace_id = e.workspace_id
       JOIN opportunities o ON o.id = j.opportunity_id
                           AND o.workspace_id = e.workspace_id AND o.lead_id = e.lead_id
       JOIN leads l ON l.id = e.lead_id AND l.qualified_at IS NOT NULL
       JOIN workspaces w ON w.id = e.workspace_id AND w.slug <> 'demo'
      WHERE e.workspace_id = ? AND e.status = 'pending'
        AND e.payment_status = ? AND e.delivery_id IS NULL
        AND e.stripe_payment_intent_id IS NULL AND e.price_usd >= 0.5
      ORDER BY e.created_at, e.id LIMIT 4`,
      )
        .bind(workspaceId, SELF_BOOKING_FEE_QUEUED)
        .all<{ id: string }>()
    ).results ?? [];

  let attempted = 0;
  for (const { id } of candidates) {
    const claim = await env.DB.prepare(
      `UPDATE lead_meter_events SET payment_status = ?
        WHERE id = ? AND workspace_id = ? AND status = 'pending'
          AND payment_status = ? AND stripe_payment_intent_id IS NULL`,
    )
      .bind(SELF_BOOKING_FEE_CLAIMED, id, workspaceId, SELF_BOOKING_FEE_QUEUED)
      .run();
    if ((claim.meta?.changes ?? 0) !== 1) continue;
    attempted++;
    await chargeWithFailureRecord(env, id, true);
  }
  return attempted;
}

async function recordSelfBookingReconciliation(
  env: Env,
  id: string,
): Promise<void> {
  await env.DB.prepare(
    `UPDATE lead_meter_events SET payment_status = ?
      WHERE id = ? AND status = 'pending' AND payment_status = ?
        AND stripe_payment_intent_id IS NULL`,
  )
    .bind(SELF_BOOKING_FEE_RECONCILE, id, SELF_BOOKING_FEE_CLAIMED)
    .run();
}

/**
 * The ONLY refund cases for a lead fee (FR-1.4, canonical model v14):
 * proven fraud, and platform fault. Every other unhappy ending —
 * declines, cancels, no-shows — leaves the fee standing, because the
 * deliverable, a real verified booked job, existed.
 */
export type LeadFeeRefundReason = 'fraud' | 'platform_fault';

export const LEAD_FEE_REFUND_REASONS: readonly LeadFeeRefundReason[] =
  Object.freeze(['fraud', 'platform_fault']);

/** A refund was asked for outside the two cases FR-1.4 allows. */
export class LeadFeeRefundError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'LeadFeeRefundError';
    this.code = code;
  }
}

export interface LeadFeeRefundResult {
  readonly meterEventId: string;
  readonly status: 'refunded';
  readonly reason: LeadFeeRefundReason;
  /** The Stripe refund id, or null when nothing had been collected. */
  readonly stripeRefundId: string | null;
}

// The current ledger has no dedicated refund receipt columns. Keep one
// versioned receipt on the meter event, retaining the previous notes verbatim.
interface RefundReceipt {
  kind: 'lead-fee-refund-v1';
  fingerprint: string;
  priorNotes: string;
  startedAt: number;
  attempt: string | null;
  stripeRefundId: string | null;
}

function readRefundReceipt(notes: string): RefundReceipt | null {
  try {
    const value = JSON.parse(notes);
    return value?.kind === 'lead-fee-refund-v1' &&
      typeof value.fingerprint === 'string' &&
      typeof value.priorNotes === 'string' &&
      Number.isSafeInteger(value.startedAt) &&
      (value.attempt === null || typeof value.attempt === 'string') &&
      (value.stripeRefundId === null || validRefundId(value.stripeRefundId))
      ? value
      : null;
  } catch {
    return null;
  }
}

function validRefundId(id: unknown): id is string {
  return typeof id === 'string' && /^re_[a-zA-Z0-9_]+$/.test(id);
}

function refundUncertain(): LeadFeeRefundError {
  return new LeadFeeRefundError(
    'REFUND_RECONCILIATION_REQUIRED',
    'Verify the original refund with the provider before proceeding.',
  );
}

/** Claim the exact fee before issuing a refund. Only an identical retry
 * may use the original provider key or replay a completed receipt. */
export async function refundLeadFee(
  env: Env,
  meterEventId: string,
  reason: LeadFeeRefundReason,
): Promise<LeadFeeRefundResult> {
  if (!LEAD_FEE_REFUND_REASONS.includes(reason)) {
    throw new LeadFeeRefundError(
      'INVALID_REFUND_REASON',
      `A lead fee can only be refunded for 'fraud' or 'platform_fault' — got "${String(reason)}". Declines, cancels and no-shows leave the fee standing.`,
    );
  }
  const row = await env.DB.prepare(
    `SELECT id, workspace_id, lead_id, price_usd, status, payment_status,
            stripe_payment_intent_id, refund_reason, notes
       FROM lead_meter_events WHERE id = ?`,
  )
    .bind(meterEventId)
    .first<
      Pick<
        ChargeRow,
        | 'id'
        | 'workspace_id'
        | 'lead_id'
        | 'price_usd'
        | 'status'
        | 'payment_status'
        | 'stripe_payment_intent_id'
      > & { refund_reason: string | null; notes: string }
    >();
  if (!row) {
    throw new LeadFeeRefundError(
      'METER_EVENT_NOT_FOUND',
      `No lead meter event ${meterEventId} to refund.`,
    );
  }
  const intent = row.stripe_payment_intent_id;
  const amountCents = row.price_usd * 100;
  const fingerprint = JSON.stringify([
    row.id,
    row.workspace_id,
    row.lead_id,
    intent,
    row.payment_status,
    amountCents,
    reason,
  ]);
  const prior = readRefundReceipt(row.notes);
  if (
    (row.refund_reason !== null && (row.refund_reason !== reason || !prior)) ||
    (row.status === 'refunded' && !prior) ||
    !['pending', 'invoiced', 'refunded'].includes(row.status)
  ) {
    throw new LeadFeeRefundError(
      'NOT_REFUNDABLE',
      'This fee cannot be refunded.',
    );
  }
  if (
    prior &&
    (prior.fingerprint !== fingerprint || row.refund_reason !== reason)
  ) {
    throw refundUncertain();
  }
  const result = (stripeRefundId: string | null): LeadFeeRefundResult => ({
    meterEventId,
    status: 'refunded',
    reason,
    stripeRefundId,
  });
  if (row.status === 'refunded' && prior) {
    if (
      prior.attempt !== null ||
      (row.payment_status === 'paid'
        ? !prior.stripeRefundId
        : prior.stripeRefundId !== null)
    ) {
      throw refundUncertain();
    }
    return result(prior.stripeRefundId);
  }

  // Every transition compares the snapshot, including the attempt token.
  // A delayed writer cannot release or complete a different attempt.
  const transition = async (
    fromNotes: string,
    fromReason: string | null,
    next: RefundReceipt,
    status: string,
  ) => {
    const updated = await env.DB.prepare(
      `UPDATE lead_meter_events SET status = ?, refund_reason = ?, notes = ?
        WHERE id = ? AND workspace_id = ? AND lead_id = ? AND price_usd = ?
          AND status = ? AND payment_status IS ? AND stripe_payment_intent_id IS ?
          AND refund_reason IS ? AND notes = ?`,
    )
      .bind(
        status,
        reason,
        JSON.stringify(next),
        row.id,
        row.workspace_id,
        row.lead_id,
        row.price_usd,
        row.status,
        row.payment_status,
        intent,
        fromReason,
        fromNotes,
      )
      .run();
    if (updated.meta?.changes !== 1) throw refundUncertain();
  };
  const receipt: RefundReceipt = prior ?? {
    kind: 'lead-fee-refund-v1',
    fingerprint,
    priorNotes: row.notes,
    startedAt: Date.now(),
    attempt: null,
    stripeRefundId: null,
  };
  if (row.status === 'pending') {
    if (
      prior ||
      (intent && row.payment_status !== 'failed') ||
      ![
        null,
        SELF_BOOKING_FEE_QUEUED,
        'failed',
        'unconfigured',
        'preflight_failed',
        'no_payment_method',
        'below_minimum',
      ].includes(row.payment_status)
    ) {
      throw reconciliationRequired();
    }
    await transition(row.notes, null, receipt, 'refunded');
    return result(null);
  }
  if (
    !intent ||
    row.payment_status !== 'paid' ||
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0
  ) {
    throw reconciliationRequired();
  }
  // Never resend after the original key's 24-hour retention window. An
  // abandoned in-flight claim also needs manual provider reconciliation.
  const age = Date.now() - receipt.startedAt;
  if (
    receipt.attempt !== null ||
    receipt.stripeRefundId !== null ||
    !Number.isSafeInteger(receipt.startedAt) ||
    age < 0 ||
    age >= 24 * 60 * 60 * 1000
  ) {
    throw refundUncertain();
  }
  const claim = { ...receipt, attempt: crypto.randomUUID() };
  await transition(row.notes, row.refund_reason, claim, 'invoiced');
  const claimedNotes = JSON.stringify(claim);
  try {
    const refund = await refundPaymentIntent(env, intent, {
      amountCents,
      idempotencyKey: `lead-fee-refund-${row.id}`,
    });
    if (
      refund.status !== 'succeeded' ||
      refund.payment_intent !== intent ||
      refund.amount !== amountCents ||
      refund.currency !== 'usd' ||
      !validRefundId(refund.id)
    ) {
      throw refundUncertain();
    }
    await transition(
      claimedNotes,
      reason,
      { ...receipt, stripeRefundId: refund.id },
      'refunded',
    );
    return result(refund.id);
  } catch (error) {
    // Conflicting provider evidence or a changed ledger requires review.
    if (error instanceof LeadFeeRefundError) throw error;
    // A lost response may hide success. Keep the immutable key inputs and
    // first timestamp. Never reopen a completed or externally changed row.
    await transition(claimedNotes, reason, receipt, 'invoiced').catch(
      () => undefined,
    );
    throw error;
  }
}

function reconciliationRequired(): LeadFeeRefundError {
  return new LeadFeeRefundError(
    'COLLECTION_RECONCILIATION_REQUIRED',
    'Verify the current provider outcome before reversing a fee whose collection may have started.',
  );
}

/**
 * Webhook half. payment_intent.succeeded marks a still-pending lead-fee
 * row invoiced/paid. payment_intent.payment_failed records failed and
 * leaves it pending. Anything that is not
 * metadata.kind = lead_fee is ignored, so a job payment or a deposit
 * intent is not a lead fee. A waived row is not flipped back and is
 * not refunded.
 */
export async function reconcileLeadFeeCharge(
  env: Env,
  outcome: 'succeeded' | 'failed',
  pi: Record<string, unknown>,
  nowIso: string,
): Promise<void> {
  const metadata = pi['metadata'];
  if (!metadata || typeof metadata !== 'object') return;
  if ((metadata as Record<string, unknown>)['kind'] !== 'lead_fee') return;
  const piId = pi['id'];
  if (typeof piId !== 'string' || piId.length === 0) return;
  const meterRaw = (metadata as Record<string, unknown>)['meter_event_id'];
  const meterEventId = typeof meterRaw === 'string' ? meterRaw : '';

  if (outcome === 'succeeded') {
    await env.DB.prepare(
      `UPDATE lead_meter_events
          SET status = 'invoiced',
              payment_status = 'paid',
              stripe_payment_intent_id = ?,
              invoiced_at = COALESCE(invoiced_at, ?),
              notes = ${RESTORE_NOTES_SQL}
        WHERE status = 'pending'
          AND (
            stripe_payment_intent_id = ?
            OR (
              id = ?
              AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id = ?)
            )
          )`,
    )
      .bind(piId, nowIso, piId, meterEventId, piId)
      .run();
    return;
  }

  await env.DB.prepare(
    `UPDATE lead_meter_events
        SET payment_status = 'failed',
            stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, ?)
      WHERE status = 'pending'
        AND NOT (${ACTIVE_CLAIM_SQL})
        AND (
          stripe_payment_intent_id = ?
          OR (
            id = ?
            AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id = ?)
          )
        )`,
  )
    .bind(piId, piId, meterEventId, piId)
    .run();
}

async function chargeOne(
  env: Env,
  meterEventId: string,
  claimedSelfBooking: boolean,
): Promise<LeadFeeChargeResult> {
  const row = await loadRow(env, meterEventId);
  if (
    !row ||
    row.status !== 'pending' ||
    row.payment_status === 'processing' ||
    (claimedSelfBooking
      ? row.payment_status !== SELF_BOOKING_FEE_CLAIMED
      : isProtectedSelfBookingFee(row.payment_status))
  ) {
    return resultFrom(row, 'skipped_not_pending', meterEventId);
  }
  // The public demo shop is never charged: no Stripe call, no row change.
  if (isDemoWorkspaceSlug(row.workspace_slug)) {
    return resultFrom(row, 'demo_exempt');
  }

  if (!env.STRIPE_SECRET_KEY) {
    await setPendingPayment(env, row.id, 'unconfigured', null);
    return {
      ...resultFrom(row, 'unconfigured'),
      paymentStatus: 'unconfigured',
    };
  }

  const cents = Math.round(Number(row.price_usd) * 100);
  if (cents < STRIPE_MIN_CENTS) {
    await setPendingPayment(env, row.id, 'below_minimum', null);
    return {
      ...resultFrom(row, 'below_minimum'),
      paymentStatus: 'below_minimum',
    };
  }

  // Auto-collection does not provision a provider account/customer. If
  // the reviewed tenant lost its saved billing relationship, pause it.
  const customerId = claimedSelfBooking
    ? row.stripe_customer_id
    : await ensureCustomer(env, row);
  if (!customerId) {
    await setPendingPayment(env, row.id, 'failed', null);
    return { ...resultFrom(row, 'no_payment_method'), paymentStatus: 'failed' };
  }
  // A withdrawal between the insert and the charge leaves the fee waived.
  // Do not open a PaymentIntent for a row that is no longer pending.
  if (!(await isPending(env, row.id))) {
    const current = await loadRow(env, row.id);
    return resultFrom(current, 'skipped_not_pending', row.id);
  }

  const paymentMethodId = await savedCardId(env, customerId);
  if (!paymentMethodId) {
    const paymentStatus = claimedSelfBooking ? 'failed' : 'no_payment_method';
    await setPendingPayment(env, row.id, paymentStatus, null);
    return { ...resultFrom(row, 'no_payment_method'), paymentStatus };
  }

  const canCharge = claimedSelfBooking
    ? await isPending(env, row.id)
    : await claimCollection(env, row);
  if (!canCharge) {
    const current = await loadRow(env, row.id);
    return resultFrom(current, 'skipped_not_pending', row.id);
  }

  let intent: StripePaymentIntent;
  try {
    intent = await chargeOrConfirm(
      env,
      row,
      customerId,
      paymentMethodId,
      cents,
    );
  } catch (err) {
    if (
      !(err instanceof StripeError) ||
      !err.paymentIntentId ||
      (!claimedSelfBooking && err.status !== 402)
    )
      throw err;
    await setPendingPayment(env, row.id, 'failed', err.paymentIntentId, true);
    const current = await loadRow(env, row.id);
    return {
      meterEventId: row.id,
      status: asStatus(current?.status ?? 'pending'),
      paymentStatus:
        current?.status === 'pending'
          ? 'failed'
          : (current?.payment_status ?? null),
      stripePaymentIntentId:
        current?.stripe_payment_intent_id ?? err.paymentIntentId,
      outcome: current?.status === 'pending' ? 'failed' : 'skipped_not_pending',
    };
  }

  // An unexpected provider state is not a decline. Retain the claim
  // instead of making the fee eligible for a pending-only refund.
  if (
    !claimedSelfBooking &&
    (!intent.id ||
      ![
        'succeeded',
        'processing',
        'requires_payment_method',
        'requires_action',
        'canceled',
      ].includes(intent.status))
  ) {
    throw new Error('Lead-fee collection requires provider reconciliation.');
  }
  return applyIntent(env, row.id, intent);
}

async function chargeOrConfirm(
  env: Env,
  row: ChargeRow,
  customerId: string,
  paymentMethodId: string,
  cents: number,
): Promise<StripePaymentIntent> {
  const metadata = {
    workspace_id: row.workspace_id,
    lead_id: row.lead_id,
    meter_event_id: row.id,
    kind: 'lead_fee',
  };
  const description = `GreenPut lead fee — ${row.service_type || row.lead_id}`;

  if (row.stripe_payment_intent_id) {
    const existing = await getPaymentIntent(env, row.stripe_payment_intent_id);
    if (existing.status === 'succeeded' || existing.status === 'processing') {
      return existing;
    }
    if (existing.status === 'canceled') {
      return createOffSessionCharge(env, {
        customerId,
        paymentMethodId,
        amountCents: cents,
        description,
        metadata,
        idempotencyKey: `lead-fee-${row.id}-${paymentMethodId}`,
      });
    }
    return confirmOffSessionCharge(
      env,
      row.stripe_payment_intent_id,
      paymentMethodId,
      `lead-fee-confirm-${row.id}-${paymentMethodId}`,
    );
  }

  return createOffSessionCharge(env, {
    customerId,
    paymentMethodId,
    amountCents: cents,
    description,
    metadata,
    idempotencyKey: `lead-fee-${row.id}`,
  });
}

async function applyIntent(
  env: Env,
  meterEventId: string,
  intent: StripePaymentIntent,
): Promise<LeadFeeChargeResult> {
  if (intent.status === 'succeeded') {
    const now = new Date().toISOString();
    const updated = await env.DB.prepare(
      `UPDATE lead_meter_events
          SET status = 'invoiced',
              payment_status = 'paid',
              stripe_payment_intent_id = ?,
              invoiced_at = ?,
              notes = ${RESTORE_NOTES_SQL}
        WHERE id = ? AND status = 'pending'`,
    )
      .bind(intent.id, now, meterEventId)
      .run();
    if ((updated.meta?.changes ?? 0) === 0) {
      // Waived (or otherwise no longer pending) while Stripe captured.
      // Record the intent. Do not refund and do not un-waive.
      await env.DB.prepare(
        `UPDATE lead_meter_events
            SET stripe_payment_intent_id = ?,
                notes = ${RESTORE_NOTES_SQL},
                payment_status = CASE WHEN payment_status = 'processing' THEN 'paid' ELSE payment_status END
          WHERE id = ? AND status = 'waived'
            AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id = ?)`,
      )
        .bind(intent.id, meterEventId, intent.id)
        .run();
      const current = await loadRow(env, meterEventId);
      return resultFrom(current, 'skipped_not_pending', meterEventId);
    }
    return {
      meterEventId,
      status: 'invoiced',
      paymentStatus: 'paid',
      stripePaymentIntentId: intent.id,
      outcome: 'paid',
    };
  }

  if (intent.status === 'processing') {
    await setPendingPayment(env, meterEventId, 'processing', intent.id, true);
    return {
      meterEventId,
      status: 'pending',
      paymentStatus: 'processing',
      stripePaymentIntentId: intent.id,
      outcome: 'processing',
    };
  }

  // requires_action / requires_payment_method: off-session could not
  // finish. Keep the intent so the next attempt confirms it.
  await setPendingPayment(env, meterEventId, 'failed', intent.id, true);
  return {
    meterEventId,
    status: 'pending',
    paymentStatus: 'failed',
    stripePaymentIntentId: intent.id,
    outcome: 'failed',
  };
}

async function savedCardId(
  env: Env,
  customerId: string,
): Promise<string | null> {
  const customer = await retrieveStripeCustomer(env, customerId);
  const preferred = defaultPaymentMethodId(customer);
  if (preferred) return preferred;
  const cards = await listCustomerCards(env, customerId);
  return cards[0]?.id ?? null;
}

async function ensureCustomer(env: Env, row: ChargeRow): Promise<string> {
  if (row.stripe_customer_id) return row.stripe_customer_id;
  const customer = await createStripeCustomer(env, {
    email: row.workspace_email,
    name: row.workspace_name,
    workspaceId: row.workspace_id,
    idempotencyKey: `lead-fee-customer-${row.workspace_id}`,
  });
  await env.DB.prepare(
    `UPDATE workspaces
        SET stripe_customer_id = ?
      WHERE id = ? AND stripe_customer_id IS NULL`,
  )
    .bind(customer.id, row.workspace_id)
    .run();
  const stored = await env.DB.prepare(
    'SELECT stripe_customer_id FROM workspaces WHERE id = ?',
  )
    .bind(row.workspace_id)
    .first<{ stripe_customer_id: string | null }>();
  return stored?.stripe_customer_id ?? customer.id;
}

async function loadRow(env: Env, id: string): Promise<ChargeRow | null> {
  return env.DB.prepare(
    `SELECT e.id, e.workspace_id, e.lead_id, e.service_type, e.price_usd,
            e.status, e.stripe_payment_intent_id, e.payment_status,
            w.name AS workspace_name, w.email AS workspace_email,
            w.slug AS workspace_slug, w.stripe_customer_id
       FROM lead_meter_events e
       JOIN workspaces w ON w.id = e.workspace_id
      WHERE e.id = ?`,
  )
    .bind(id)
    .first<ChargeRow>();
}

async function isPending(env: Env, id: string): Promise<boolean> {
  const row = await env.DB.prepare(
    'SELECT status FROM lead_meter_events WHERE id = ?',
  )
    .bind(id)
    .first<{ status: string }>();
  return row?.status === 'pending';
}

async function setPendingPayment(
  env: Env,
  id: string,
  paymentStatus: string,
  paymentIntentId: string | null,
  providerResult = false,
): Promise<void> {
  await env.DB.prepare(
    `UPDATE lead_meter_events
        SET payment_status = ?,
            stripe_payment_intent_id = COALESCE(?, stripe_payment_intent_id),
            notes = ${RESTORE_NOTES_SQL}
      WHERE id = ? AND status = 'pending'
        AND (? = 1 OR payment_status IS NOT 'processing')`,
  )
    .bind(paymentStatus, paymentIntentId, id, providerResult ? 1 : 0)
    .run();
}

function asStatus(status: string): MeterStatus {
  return (METER_STATUSES as readonly string[]).includes(status)
    ? (status as MeterStatus)
    : 'pending';
}

function resultFrom(
  row: ChargeRow | null,
  outcome: LeadFeeChargeOutcome,
  fallbackId = '',
): LeadFeeChargeResult {
  return {
    meterEventId: row?.id ?? fallbackId,
    status: asStatus(row?.status ?? 'pending'),
    paymentStatus: row?.payment_status ?? null,
    stripePaymentIntentId: row?.stripe_payment_intent_id ?? null,
    outcome,
  };
}
