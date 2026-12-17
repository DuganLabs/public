// Bilateral booking: the contractor confirms, the homeowner confirms, and only then is the booking
// 'committed' (fee recorded once). Every step is idempotent and leaves a lead_events row.
// Cancel before commit = no fee. Cancel after commit = one reversal row (billing.js). Spam = pre-commit only.
import { sendEmail } from '../../../apps/greenput-platform/workspace/libs/shared/notifications/src/email.ts';
import { recordEvent } from './routing.js';
import { signLink, verifyLink } from './links.js';
import { recordFee, recordReversal, syncLedger, issueBookingInvoice, loadStripe } from './billing.js';

const linkUrl = (tenant, token) => (tenant.domain && token ? `https://${tenant.domain}/b/${token}` : null);
export const bookingLink = async (env, tenant, leadId, action) => linkUrl(tenant, await signLink(env, leadId, action));

export async function createBooking(env, { leadId, tenantId, contractorId }) {
  await env.DB.prepare('INSERT OR IGNORE INTO bookings (lead_id, tenant_id, contractor_id) VALUES (?, ?, ?)').bind(leadId, tenantId, contractorId ?? null).run();
}

const load = (env, leadId) => env.DB.prepare(
  `SELECT b.id, b.lead_id, b.status, b.contractor_confirmed_at, b.homeowner_confirmed_at,
          l.email, l.service, l.zip, l.name,
          t.id AS tenant_id, t.name AS tenant_name, t.slug, t.domain, t.stripe_customer_id, t.lead_fee_cents, t.infra_lines, t.stripe_live_allowed
   FROM bookings b JOIN leads l ON l.id = b.lead_id JOIN tenants t ON t.id = b.tenant_id WHERE b.lead_id = ?`,
).bind(leadId).first();

const asTenant = (r) => ({ id: r.tenant_id, name: r.tenant_name, slug: r.slug, domain: r.domain, stripe_customer_id: r.stripe_customer_id, lead_fee_cents: r.lead_fee_cents, infra_lines: r.infra_lines, stripe_live_allowed: r.stripe_live_allowed });
const asBooking = (r) => ({ id: r.id, lead_id: r.lead_id });

async function inviteHomeowner(env, r, email) {
  const tenant = asTenant(r);
  const [yes, no] = await Promise.all([bookingLink(env, tenant, r.lead_id, 'confirm_homeowner'), bookingLink(env, tenant, r.lead_id, 'cancel_homeowner')]);
  if (!yes || !r.email) return;
  const what = r.service ? `your ${r.service} request` : 'your request';
  const text = `${r.tenant_name} has accepted ${what}.\n\nConfirm to lock it in: ${yes}\n${no ? `\nNo longer needed? Cancel here: ${no}\n` : ''}`;
  const res = await email(env, { to: r.email, subject: `${r.tenant_name}: please confirm your booking`, text, html: `<p>${r.tenant_name} has accepted ${what}.</p><p><a href="${yes}">Confirm your booking</a></p>${no ? `<p><a href="${no}">No longer needed? Cancel</a></p>` : ''}` });
  await recordEvent(env, r.lead_id, r.tenant_id, res.success ? 'homeowner_invited' : 'notify_failed', res.success ? { channel: 'email' } : { channel: 'email', to: 'homeowner', error: String(res.error).slice(0, 120) });
}

async function commitIfReady(env, leadId, deps) {
  const r = await load(env, leadId);
  if (!r || r.status !== 'open' || !r.contractor_confirmed_at || !r.homeowner_confirmed_at) return;
  const won = await env.DB.prepare(`UPDATE bookings SET status = 'committed', committed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND status = 'open'`).bind(r.id).run();
  if (!(won?.meta?.changes > 0)) return; // another request committed it first
  await recordEvent(env, leadId, r.tenant_id, 'committed');
  await recordFee(env, asBooking(r), asTenant(r));
  await syncLedger(env, asTenant(r), deps.stripe).catch(() => {});
  await issueBookingInvoice(env, asBooking(r), asTenant(r), { stripe: deps.stripe, email: deps.email ?? sendEmail }).catch(() => {});
}

const stamp = (env, id, col) => env.DB.prepare(`UPDATE bookings SET ${col} = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND status = 'open' AND ${col} IS NULL`).bind(id).run();

const MSG = {
  confirm_contractor: ['Booking accepted', 'Thanks. The customer has been asked to confirm, and the booking is final once they do.'],
  confirm_homeowner: ['Booking confirmed', 'Thanks. Your booking is confirmed once the contractor has accepted too.'],
  cancel_contractor: ['Booking cancelled', 'This booking has been cancelled.'],
  cancel_homeowner: ['Booking cancelled', 'This booking has been cancelled.'],
  spam: ['Marked as spam', 'This lead was flagged as spam and will not be billed.'],
};
const REFUSED = { cancelled: 'This booking was cancelled.', spam: 'This lead was flagged as spam.', committed: 'This booking is already confirmed by both sides.' };

/** What a link would do, without doing it (the GET page; mail scanners that prefetch links change nothing). */
export async function viewLink(env, token) {
  const v = await verifyLink(env, token);
  if (!v) return { ok: false, code: 'invalid' };
  const r = await load(env, v.leadId);
  if (!r) return { ok: false, code: 'not-found' };
  return { ok: true, action: v.action, status: r.status, service: r.service, zip: r.zip, tenant: r.tenant_name };
}

/** Perform the link's action (the POST). Returns { ok, status, title, text, next? } where next offers a signed cancel link. */
export async function applyLink(env, token, deps = {}) {
  const { email = sendEmail, stripe = loadStripe } = deps;
  const v = await verifyLink(env, token);
  if (!v) return { ok: false, code: 'invalid', title: 'Link not valid', text: 'This link is invalid or has expired.' };
  const r = await load(env, v.leadId);
  if (!r) return { ok: false, code: 'not-found', title: 'Not found', text: 'This booking no longer exists.' };
  const { action } = v;
  const refuse = (status) => ({ ok: false, code: status, status, title: 'No change', text: REFUSED[status] });
  const done = async (status = r.status, nextAction = null) => {
    const [title, text] = MSG[action];
    return { ok: true, status, title, text, ...(nextAction ? { next: { action: nextAction, token: await signLink(env, v.leadId, nextAction) } } : {}) };
  };

  if (action === 'spam') {
    if (r.status === 'spam') return done('spam');
    if (r.status !== 'open') return refuse(r.status);
    const w = await env.DB.prepare(`UPDATE bookings SET status = 'spam' WHERE id = ? AND status = 'open'`).bind(r.id).run();
    if (w?.meta?.changes > 0) await recordEvent(env, v.leadId, r.tenant_id, 'spam_flagged');
    return done('spam');
  }

  if (action === 'cancel_contractor' || action === 'cancel_homeowner') {
    if (r.status === 'cancelled') return done('cancelled');
    if (r.status === 'spam') return refuse('spam');
    const by = action === 'cancel_contractor' ? 'contractor' : 'homeowner';
    const wasCommitted = r.status === 'committed';
    const w = await env.DB.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), cancelled_by = ? WHERE id = ? AND status IN ('open', 'committed')`).bind(by, r.id).run();
    if (w?.meta?.changes > 0) {
      await recordEvent(env, v.leadId, r.tenant_id, 'cancelled', { by, afterCommit: wasCommitted });
      if (wasCommitted) {
        await recordReversal(env, asBooking(r), asTenant(r));
        await syncLedger(env, asTenant(r), stripe).catch(() => {});
      }
    }
    return done('cancelled');
  }

  // confirmations
  if (r.status !== 'open') return r.status === 'committed' ? done('committed') : refuse(r.status);
  if (action === 'confirm_contractor') {
    const w = await stamp(env, r.id, 'contractor_confirmed_at');
    if (w?.meta?.changes > 0) {
      await recordEvent(env, v.leadId, r.tenant_id, 'contractor_confirmed');
      await inviteHomeowner(env, r, email).catch((e) => console.error('invite failed', e?.message));
    }
  } else {
    const w = await stamp(env, r.id, 'homeowner_confirmed_at');
    if (w?.meta?.changes > 0) await recordEvent(env, v.leadId, r.tenant_id, 'homeowner_confirmed');
  }
  await commitIfReady(env, v.leadId, { stripe, email });
  const after = await load(env, v.leadId);
  return done(after.status, action === 'confirm_contractor' ? 'cancel_contractor' : 'cancel_homeowner');
}
