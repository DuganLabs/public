/** Evidence for the contractor's customer invoice, never the receiver fee.
 * Absence of a provider observation is unknown, not zero. All amounts are
 * observed customer USD cents, not net merchant bank payouts. */
export async function invoicePaymentEvidence(
  db: D1Database,
  workspaceId: string,
  jobId: string,
) {
  const job = await db
    .prepare(
      `SELECT j.id,j.status,j.total FROM jobs j
    JOIN customers c ON c.id=j.customer_id AND c.workspace_id=j.workspace_id
    WHERE j.id=? AND j.workspace_id=?`,
    )
    .bind(jobId, workspaceId)
    .first<{ id: string; status: string; total: number }>();
  if (!job) return null;
  const { results: payments } = await db
    .prepare(
      `SELECT p.id,p.amount,p.status,p.stripe_payment_intent_id AS intent,p.currency,
    CASE WHEN p.customer_id=j.customer_id
      AND NOT EXISTS (SELECT 1 FROM lead_meter_events WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
      AND NOT EXISTS (SELECT 1 FROM deposits WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
      AND NOT EXISTS (SELECT 1 FROM workspace_usage_ledger WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
      THEN 1 ELSE 0 END AS scoped
    FROM payments p JOIN jobs j ON j.id=p.job_id AND j.workspace_id=p.workspace_id
    WHERE p.job_id=? AND p.workspace_id=? AND p.status IN ('succeeded','refunded')`,
    )
    .bind(jobId, workspaceId)
    .all<{
      id: string;
      amount: number;
      status: string;
      intent: string | null;
      currency: string;
      scoped: number;
    }>();
  const { results: records } = await db
    .prepare(
      `SELECT action,meta FROM activity_log
    WHERE workspace_id=? AND entity_type='job' AND entity_id=? AND action IN ('merchant_capture_verified','merchant_refund_observed','merchant_refund_total_observed')`,
    )
    .bind(workspaceId, jobId)
    .all<{ action: string; meta: string }>();
  const evidence = records.map((r) => ({
    ...r,
    data: JSON.parse(r.meta) as Record<string, unknown>,
  }));
  let captured = 0,
    refunded = 0,
    unknown = false;
  for (const payment of payments) {
    const p = payment;
    const match = evidence.filter(
      (e) => e.data.paymentId === p.id && e.data.intentId === p.intent,
    );
    if (
      !p.intent ||
      p.scoped !== 1 ||
      p.currency.toLowerCase() !== 'usd' ||
      !Number.isSafeInteger(p.amount) ||
      p.amount <= 0 ||
      !match.some(
        (e) =>
          e.action === 'merchant_capture_verified' &&
          e.data.amount === p.amount &&
          e.data.currency === 'usd',
      )
    ) {
      unknown = true;
      continue;
    }
    const refunds = new Map<
      unknown,
      { amount: number; statuses: Set<unknown> }
    >();
    for (const e of match.filter(
      (e) => e.action === 'merchant_refund_observed',
    )) {
      const r = e.data;
      if (
        typeof r.refundId !== 'string' ||
        typeof r.amount !== 'number' ||
        !Number.isSafeInteger(r.amount) ||
        r.amount <= 0 ||
        r.currency !== 'usd'
      ) {
        unknown = true;
        continue;
      }
      const item = refunds.get(r.refundId) ?? {
        amount: r.amount,
        statuses: new Set(),
      };
      if (item.amount !== r.amount) unknown = true;
      item.statuses.add(r.status);
      refunds.set(r.refundId, item);
    }
    let returned = 0;
    for (const r of refunds.values()) {
      if (r.statuses.has('succeeded')) {
        if (r.statuses.has('failed') || r.statuses.has('canceled'))
          unknown = true;
        returned += r.amount;
      } else if (!r.statuses.has('failed') && !r.statuses.has('canceled'))
        unknown = true;
    }
    for (const e of match.filter(
      (e) => e.action === 'merchant_refund_total_observed',
    )) {
      if (
        e.data.currency !== 'usd' ||
        typeof e.data.amount !== 'number' ||
        !Number.isSafeInteger(e.data.amount) ||
        e.data.amount > returned
      )
        unknown = true;
    }
    if (
      returned > p.amount ||
      (p.status === 'refunded' && returned !== p.amount)
    )
      unknown = true;
    captured += p.amount;
    refunded += returned;
  }
  const net =
    payments.length &&
    !unknown &&
    Number.isSafeInteger(captured) &&
    Number.isSafeInteger(refunded)
      ? captured - refunded
      : null;
  const paidFlag = job.status === 'paid';
  const invoiceTotal =
    Number.isSafeInteger(job.total) && job.total >= 0 ? job.total : null;
  const issued = ['invoiced', 'paid'].includes(job.status);
  const status =
    net === null
      ? paidFlag && payments.length === 0
        ? 'manual_unverified'
        : 'unknown'
      : issued && net === 0 && refunded > 0
        ? 'verified_refunded'
        : issued && invoiceTotal !== null && net === invoiceTotal
          ? 'verified_paid'
          : 'verified_partial_or_mismatch';
  return {
    invoiceTotalCents: invoiceTotal,
    invoiceIssued: issued,
    manualPaidFlag: paidFlag,
    verificationStatus: status,
    verifiedCapturedCents: net === null ? null : captured,
    verifiedRefundCents: net === null ? null : refunded,
    verifiedNetCents: net,
  };
}
