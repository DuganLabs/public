// Fees, ledger -> Stripe sync and the invoice webhook. Stripe calls reuse GreenPut's api client
// (apps/greenput-platform/workspace/apps/api/src/lib/stripe.ts): same request code, same live-key guard
// (lifted only for hipowerinc when tenants.stripe_live_allowed = 1), same webhook signature check.
// Loaded lazily so unit tests and the Workers that never bill stay light.
import { recordEvent } from './routing.js';
import { isSyntheticEmail } from './synthetic.js';

export const loadStripe = () => import('../../../apps/greenput-platform/workspace/apps/api/src/lib/stripe.ts');

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);

/** Live keys only for hipowerinc, and only when tenants.stripe_live_allowed is explicitly 1 (default 0). */
export function liveStripeAllowed(tenant) {
  return tenant?.slug === 'hipowerinc' && Number(tenant.stripe_live_allowed) === 1;
}

/** Valid pass-through lines from tenants.infra_lines; bad entries are ignored, never thrown on. */
export function infraLines(tenant) {
  try {
    const a = JSON.parse(tenant.infra_lines || '[]');
    return (Array.isArray(a) ? a : []).filter((l) => l && typeof l.label === 'string' && l.label && Number.isInteger(l.unit_amount_cents) && l.unit_amount_cents > 0)
      .map((l) => ({ kind: `infra:${slug(l.label)}`, description: l.label.slice(0, 60), unit: l.unit_amount_cents }));
  } catch { return []; }
}

async function insertLedger(env, tenantId, leadId, kind, qty, unit, description) {
  const r = await env.DB.prepare(
    'INSERT INTO usage_ledger (tenant_id, lead_id, kind, qty, unit_amount_cents, description) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (lead_id, kind) WHERE lead_id IS NOT NULL DO NOTHING',
  ).bind(tenantId, leadId, kind, qty, unit, description).run();
  return r?.meta?.changes > 0;
}

/** Exactly one fee (and one of each pass-through line) per lead: the unique (lead_id, kind) index is the guard. */
export async function recordFee(env, booking, tenant) {
  // A synthetic+ lead is never billed: no lead fee and no pass-through lines.
  const who = await env.DB.prepare('SELECT email FROM leads WHERE id = ?').bind(booking.lead_id).first();
  if (isSyntheticEmail(who?.email)) return false;
  let fee = false;
  if (tenant.lead_fee_cents > 0) {
    fee = await insertLedger(env, tenant.id, booking.lead_id, 'lead_fee', 1, tenant.lead_fee_cents, `Lead fee, booking ${booking.id}`);
    if (fee) await recordEvent(env, booking.lead_id, tenant.id, 'fee_recorded', { cents: tenant.lead_fee_cents });
  }
  for (const l of infraLines(tenant)) await insertLedger(env, tenant.id, booking.lead_id, l.kind, 1, l.unit, l.description);
  return fee;
}

/** Cancelled AFTER commit: one negative row cancels the fee. Pass-through infra lines stay (that cost was incurred). */
export async function recordReversal(env, booking, tenant) {
  const orig = await env.DB.prepare(`SELECT unit_amount_cents AS u FROM usage_ledger WHERE lead_id = ? AND kind = 'lead_fee'`).bind(booking.lead_id).first();
  if (!orig) return false;
  const done = await insertLedger(env, tenant.id, booking.lead_id, 'lead_fee_reversal', -1, orig.u, `Lead fee reversal, booking ${booking.id}`);
  if (done) await recordEvent(env, booking.lead_id, tenant.id, 'fee_reversed', { cents: orig.u });
  return done;
}

/**
 * Push unsynced ledger rows to Stripe as invoice items on the tenant's Customer. No stripe_customer_id: nothing
 * is sent and rows just accrue (they are pushed once the id is set). Idempotent per ledger row (Stripe key
 * ledger-<id>, plus the stripe_item_id write). A failure is an event, never an exception, and stops the loop.
 */
export async function syncLedger(env, tenant, loader = loadStripe) {
  if (!tenant.stripe_customer_id) return { skipped: 'no-customer' };
  const { results } = await env.DB.prepare('SELECT id, lead_id, qty, unit_amount_cents, description FROM usage_ledger WHERE tenant_id = ? AND stripe_item_id IS NULL ORDER BY id').bind(tenant.id).all();
  let synced = 0;
  for (const row of results ?? []) {
    try {
      const stripe = await loader();
      const item = await stripe.createStripeInvoiceItem(env, {
        customerId: tenant.stripe_customer_id,
        amountCents: row.qty * row.unit_amount_cents,
        description: row.description || 'Usage',
        idempotencyKey: `ledger-${row.id}`,
        allowLive: liveStripeAllowed(tenant),
      });
      await env.DB.prepare('UPDATE usage_ledger SET stripe_item_id = ? WHERE id = ? AND stripe_item_id IS NULL').bind(item.id, row.id).run();
      synced++;
    } catch (e) {
      await recordEvent(env, row.lead_id, tenant.id, 'fee_sync_failed', { ledgerId: row.id, code: String(e?.code ?? 'error').slice(0, 40) }).catch(() => {});
      console.error('ledger sync failed', e?.code ?? e?.message);
      return { synced, failed: true };
    }
  }
  return { synced };
}

const STATUS = { 'invoice.paid': 'paid', 'invoice.voided': 'void', 'invoice.payment_failed': 'payment_failed' };
const iso = (unix) => (Number.isFinite(unix) ? new Date(unix * 1000).toISOString() : null);

/** POST /stripe/webhook (raw body + Stripe-Signature, forwarded by the site Worker). Returns { status, body }. */
export async function handleStripeWebhook(env, raw, signature, loader = loadStripe) {
  if (!env.STRIPE_WEBHOOK_SECRET) return { status: 503, body: { error: 'not-configured' } };
  const stripe = await loader();
  if (!signature || !(await stripe.verifyWebhookSignature(raw, signature, env.STRIPE_WEBHOOK_SECRET))) return { status: 400, body: { error: 'signature' } };
  let event;
  try { event = JSON.parse(raw); } catch { return { status: 400, body: { error: 'json' } }; }
  const status = STATUS[event?.type];
  const inv = event?.data?.object;
  if (!status || !inv?.id) return { status: 200, body: { ok: true, ignored: event?.type ?? null } };
  const tenant = typeof inv.customer === 'string' ? await env.DB.prepare('SELECT id FROM tenants WHERE stripe_customer_id = ?').bind(inv.customer).first() : null;
  await env.DB.prepare(
    `INSERT INTO invoices (stripe_invoice_id, tenant_id, status, hosted_invoice_url, amount_cents, amount_paid_cents, period_start, period_end, last_event_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (stripe_invoice_id) DO UPDATE SET status = excluded.status, hosted_invoice_url = excluded.hosted_invoice_url,
       amount_cents = excluded.amount_cents, amount_paid_cents = excluded.amount_paid_cents, tenant_id = COALESCE(excluded.tenant_id, invoices.tenant_id),
       period_start = excluded.period_start, period_end = excluded.period_end, last_event_at = excluded.last_event_at,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE excluded.last_event_at >= invoices.last_event_at`,
  ).bind(inv.id, tenant?.id ?? null, status, inv.hosted_invoice_url ?? null, inv.total ?? inv.amount_due ?? 0, inv.amount_paid ?? 0, iso(inv.period_start), iso(inv.period_end), event.created ?? 0).run();
  return { status: 200, body: { ok: true, status, matchedTenant: !!tenant } };
}

/**
 * T27 (greenput F25): after a booking commits and its ledger rows are pushed, issue one Stripe invoice for the tenant's
 * Customer that picks up the pending items, finalize it, and email the hosted invoice link to the pilot operator.
 * Test mode only unless the tenant allows live (stripe_live_allowed stays 0). Idempotent per booking: the invoice id is
 * stored on bookings (migration 0010) and the Stripe idempotency key is booking-<id>. Never throws.
 */
export async function issueBookingInvoice(env, booking, tenant, deps = {}) {
  const { stripe: loader = loadStripe, email = null } = deps;
  try {
    if (!tenant.stripe_customer_id) return { skipped: 'no-customer' };
    const b = await env.DB.prepare('SELECT stripe_invoice_id FROM bookings WHERE id = ?').bind(booking.id).first();
    if (b?.stripe_invoice_id) return { skipped: 'already-issued', invoiceId: b.stripe_invoice_id };
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(stripe_item_id IS NULL) AS unsynced FROM usage_ledger WHERE lead_id = ?').bind(booking.lead_id).first();
    if (!cnt?.n || cnt.unsynced) return { skipped: 'ledger-not-synced' };
    if (liveStripeAllowed(tenant)) return { skipped: 'live-not-in-scope' }; // T27 is Stripe test mode only
    const stripe = await loader();
    const draft = await stripe.createStripeInvoice(env, {
      customerId: tenant.stripe_customer_id, workspaceId: tenant.slug, description: 'Booking ' + booking.id,
      collectionMethod: 'send_invoice', daysUntilDue: 14, idempotencyKey: 'booking-' + booking.id, pendingInvoiceItems: true,
    });
    const inv = draft.status === 'draft' ? await stripe.finalizeStripeInvoice(env, draft.id) : draft;
    const won = await env.DB.prepare('UPDATE bookings SET stripe_invoice_id = ?, hosted_invoice_url = ? WHERE id = ? AND stripe_invoice_id IS NULL')
      .bind(inv.id, inv.hosted_invoice_url ?? null, booking.id).run();
    if (!(won?.meta?.changes > 0)) return { skipped: 'already-issued', invoiceId: inv.id };
    await recordEvent(env, booking.lead_id, tenant.id, 'invoice_issued', { invoiceId: inv.id, livemode: false });
    // Stored as 'open' until the signed webhook says paid; payment is never inferred from here.
    await env.DB.prepare("INSERT INTO invoices (stripe_invoice_id, tenant_id, status, hosted_invoice_url, amount_cents, amount_paid_cents, last_event_at) VALUES (?, ?, 'open', ?, ?, 0, 0) ON CONFLICT (stripe_invoice_id) DO NOTHING")
      .bind(inv.id, tenant.id, inv.hosted_invoice_url ?? null, inv.amount_due ?? 0).run();
    let mailed = false;
    if (email && inv.hosted_invoice_url) {
      const c = await env.DB.prepare('SELECT notify_email FROM contractors WHERE id = (SELECT contractor_id FROM bookings WHERE id = ?) AND active = 1').bind(booking.id).first();
      if (c?.notify_email) {
        const url = inv.hosted_invoice_url;
        const r = await email(env, { to: c.notify_email, subject: tenant.name + ': invoice for confirmed booking ' + booking.id, text: 'A booking was confirmed by both sides.\n\nView and pay the invoice: ' + url, html: '<p>A booking was confirmed by both sides.</p><p><a href="' + url + '">View and pay the invoice</a></p>' }).catch(() => ({ success: false }));
        mailed = !!r?.success;
        await recordEvent(env, booking.lead_id, tenant.id, mailed ? 'invoice_link_sent' : 'notify_failed', { channel: 'email', kind: 'invoice' });
      }
    }
    return { issued: true, invoiceId: inv.id, hostedInvoiceUrl: inv.hosted_invoice_url ?? null, mailed };
  } catch (e) {
    await recordEvent(env, booking.lead_id, tenant.id, 'invoice_failed', { code: String(e?.code ?? 'error').slice(0, 40) }).catch(() => {});
    console.error('booking invoice failed', e?.code ?? e?.message);
    return { failed: true };
  }
}
