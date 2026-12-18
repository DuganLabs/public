// Pilot lead routing: tenant -> rule -> contractor, an event trail, and the contractor
// notification. Email and SMS reuse GreenPut's shared notifications lib (#109); nothing
// here talks to Cloudflare Email Sending or Twilio directly.
import { sendEmail } from '../../../apps/greenput-platform/workspace/libs/shared/notifications/src/email.ts';
import { sendSms } from '../../../apps/greenput-platform/workspace/libs/shared/notifications/src/sms.ts';

import { createBooking, bookingLink } from './booking.js';
import { isSyntheticEmail } from './synthetic.js';
import { subjectIdFor } from './consent-ledger.js';
import { recordLeadSharedAudit, recordGateDecisionAudit } from './audit-log.js';
import { checkContractorTermsGate } from './compliance-terms.js';

const stripHost = (h) => String(h ?? '').toLowerCase().replace(/^(www|private)\./, '');

export async function resolveTenant(env, { source, host }) {
  return (await env.DB.prepare(
    'SELECT id, name, slug, domain, stripe_customer_id, lead_fee_cents, infra_lines, dedup_days FROM tenants WHERE slug = ? OR (domain IS NOT NULL AND domain = ?) ORDER BY slug = ? DESC LIMIT 1',
  ).bind(source, stripHost(host), source).first()) ?? null;
}

/** '*' = anywhere, 'NNNNN' = exact ZIP, 'NNN*' = ZIP prefix. */
export function zipMatches(pattern, zip) {
  if (!pattern || pattern === '*') return true;
  if (!zip) return false;
  return pattern.endsWith('*') ? zip.startsWith(pattern.slice(0, -1)) : pattern === zip;
}

/** Lowest-priority-number active rule that matches service and ZIP; null when none. */
export async function matchRule(env, tenantId, { service, zip }) {
  const { results } = await env.DB.prepare(
    `SELECT r.id AS rule_id, r.service, r.zip_pattern, r.priority, c.id AS contractor_id, c.name, c.notify_email, c.notify_phone
     FROM routing_rules r JOIN contractors c ON c.id = r.contractor_id
     WHERE r.tenant_id = ? AND c.active = 1 ORDER BY r.priority ASC, r.id ASC`,
  ).bind(tenantId).all();
  return (results ?? []).find((r) => (r.service == null || r.service === service) && zipMatches(r.zip_pattern, zip)) ?? null;
}

export async function recordEvent(env, leadId, tenantId, type, meta = null) {
  await env.DB.prepare('INSERT INTO lead_events (lead_id, tenant_id, type, meta) VALUES (?, ?, ?, ?)')
    .bind(leadId, tenantId ?? null, type, meta ? JSON.stringify(meta) : null).run();
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

export function leadEmail(tenant, lead, links = {}) {
  const link = tenant.domain ? `https://private.${tenant.domain}/leads` : null;
  const rows = [['Name', lead.name], ['Phone', lead.phone], ['Email', lead.email], ['Service', lead.service], ['ZIP', lead.zip]];
  const text = [`New ${tenant.name} lead`, ...rows.map(([k, v]) => `${k}: ${v || '-'}`), lead.smsConsent ? 'Texting: customer opted in to SMS' : 'Texting: no SMS opt-in, call or email only', links.confirm ? `Confirm this booking: ${links.confirm}` : '', links.spam ? `Not a real lead? Flag as spam (no fee): ${links.spam}` : '', link ? `All leads: ${link}` : ''].filter(Boolean).join('\n');
  const html = `<p><strong>New ${esc(tenant.name)} lead</strong></p><table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v) || '-'}</td></tr>`).join('')}</table><p>${lead.smsConsent ? 'The customer opted in to text messages.' : 'No SMS opt-in: call or email only.'}</p>${links.confirm ? `<p><a href="${esc(links.confirm)}">Confirm this booking</a></p>` : ''}${links.spam ? `<p><a href="${esc(links.spam)}">Not a real lead? Flag as spam (no fee)</a></p>` : ''}${link ? `<p><a href="${esc(link)}">Open the lead in your private area</a></p>` : ''}`;
  return { subject: `New ${tenant.name} lead: ${lead.service || 'request'}${lead.zip ? ` (${lead.zip})` : ''}`, text, html };
}

/** Earlier non-duplicate lead of this tenant with the same phone or email inside tenant.dedup_days; its id or null. */
export async function findDuplicate(env, tenant, lead) {
  const days = Number.isInteger(tenant.dedup_days) && tenant.dedup_days > 0 ? tenant.dedup_days : 30;
  const row = await env.DB.prepare(
    `SELECT id FROM leads WHERE tenant_id = ? AND id < ? AND duplicate_of IS NULL
       AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?) AND status <> 'spam' AND ((phone IS NOT NULL AND phone = ?) OR email = ?)
     ORDER BY id LIMIT 1`,
  ).bind(tenant.id, lead.id, `-${days} days`, lead.phone ?? null, lead.email).first();
  return row?.id ?? null;
}

// T26 (greenput F24): notification is email-only until Twilio is approved (A2P 10DLC or toll-free registration
// recorded in brief F24). Flip to true only then; until that, no SMS is sent whatever Twilio vars are set.
export const SMS_NOTIFY_ENABLED = false;

/** SMS to the contractor. Skipped while SMS_NOTIFY_ENABLED is false, and until TWILIO_FROM_NUMBER (plus the account creds) exist. */
export async function smsHook(env, contractor, lead, send = sendSms) {
  if (!SMS_NOTIFY_ENABLED) return { skipped: true };
  if (!env.TWILIO_FROM_NUMBER || !env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !contractor.notify_phone) return { skipped: true };
  return send(env, { to: contractor.notify_phone, body: `New lead: ${lead.name || 'customer'}${lead.service ? `, ${lead.service}` : ''}${lead.zip ? `, ${lead.zip}` : ''}. Check your email for details.` });
}

async function priorOutcome(env, leadId) {
  const { results } = await env.DB.prepare(
    "SELECT type, meta FROM lead_events WHERE lead_id = ? AND type IN ('routed', 'unrouted', 'duplicate', 'notified', 'notify_failed') ORDER BY id",
  ).bind(leadId).all();
  const ev = results ?? [];
  const routed = ev.find((e) => e.type === 'routed');
  if (routed) {
    const emailOk = ev.some((e) => e.type === 'notified' && /"channel":"email"/.test(e.meta ?? '') && !/"kind":"duplicate"/.test(e.meta ?? ''));
    let contractorId = null;
    try { contractorId = JSON.parse(routed.meta ?? '{}').contractorId ?? null; } catch { /* keep null */ }
    return { kind: 'routed', emailOk, contractorId };
  }
  const other = ev.find((e) => e.type === 'unrouted' || e.type === 'duplicate');
  return other ? { kind: other.type } : null;
}

async function retryFailedEmail(env, tenant, lead, prior, email) {
  const base = { routed: prior.kind === 'routed', tenantId: tenant.id, retry: true };
  if (prior.kind !== 'routed' || prior.emailOk) return { ...base, notified: prior.kind === 'routed' && prior.emailOk, reason: 'already-routed' };
  const c = prior.contractorId == null ? null : await env.DB.prepare('SELECT id, notify_email FROM contractors WHERE id = ? AND active = 1').bind(prior.contractorId).first();
  if (!c?.notify_email) return { ...base, notified: false, reason: 'already-routed' };
  const retryTerms = await checkContractorTermsGate(env, c.id);
  if (!retryTerms.allowed) return { ...base, notified: false, reason: retryTerms.reason, contractorId: c.id, requiredTermsVersion: retryTerms.requiredVersion };
  await createBooking(env, { leadId: lead.id, tenantId: tenant.id, contractorId: c.id });
  const links = { confirm: await bookingLink(env, tenant, lead.id, 'confirm_contractor'), spam: await bookingLink(env, tenant, lead.id, 'spam') };
  const r = await email(env, { to: c.notify_email, ...leadEmail(tenant, lead, links) });
  await recordEvent(env, lead.id, tenant.id, r.success ? 'notified' : 'notify_failed', { channel: 'email', contractorId: c.id, retry: true, ...(r.success ? {} : { error: String(r.error).slice(0, 200) }) });
  return { ...base, notified: !!r.success, contractorId: c.id };
}

/** Tag, route, record events and notify. Never throws: a routing failure must not fail the signup. */
export async function routeLead(env, lead, deps = {}) {
  const { email = sendEmail, sms = smsHook } = deps;
  if (isSyntheticEmail(lead?.email)) return { routed: false, reason: 'synthetic' }; // never tagged, booked, notified or billed
  // T29 (F27): a lead flagged spam at intake (status = 'spam') is never routed, notified, booked or billed.
  if (lead?.id != null && env?.DB) {
    try {
      const st = await env.DB.prepare('SELECT status FROM leads WHERE id = ?').bind(lead.id).first();
      if (st?.status === 'spam') return { routed: false, reason: 'spam' };
    } catch { return { routed: false, reason: 'spam-check-failed' }; } // fail closed
  }
  try {
    const tenant = await resolveTenant(env, lead);
    if (!tenant) return { routed: false, reason: 'no-tenant' };
    await env.DB.prepare('UPDATE leads SET tenant_id = ? WHERE id = ?').bind(tenant.id, lead.id).run();
    // Retry guard (T26): a lead that already has a routing outcome is never routed or notified twice, so a retry
    // sends no duplicate email. The one exception: a routed lead whose email failed gets one more email attempt.
    const prior = await priorOutcome(env, lead.id);
    if (prior) return await retryFailedEmail(env, tenant, lead, prior, email);
    await recordEvent(env, lead.id, tenant.id, 'created');
    const dup = await findDuplicate(env, tenant, lead);
    if (dup) {
      // Same phone or email inside the tenant's dedup window: link to the original, no booking, no fee.
      await env.DB.prepare('UPDATE leads SET duplicate_of = ? WHERE id = ?').bind(dup, lead.id).run();
      await recordEvent(env, lead.id, tenant.id, 'duplicate', { of: dup });
      const d = await matchRule(env, tenant.id, lead);
      const dupTerms = d ? await checkContractorTermsGate(env, d.contractor_id) : { allowed: false };
      if (d && !dupTerms.allowed) {
        const dupSub = lead.email ? await subjectIdFor(env, lead.email) : (lead.phone ? await subjectIdFor(env, lead.phone) : 'sub_lead_' + lead.id);
        await recordGateDecisionAudit(env, { allowed: false, subjectId: dupSub, channel: 'email', reason: 'contractor_terms_not_accepted', leadId: lead.id, details: { contractorId: d.contractor_id, tenantId: tenant.id, requiredTermsVersion: dupTerms.requiredVersion, gateReason: dupTerms.reason, duplicateOf: dup } });
      }
      if (d?.notify_email && dupTerms.allowed) {
        const link = tenant.domain ? `https://private.${tenant.domain}/leads` : '';
        const r = await email(env, { to: d.notify_email, subject: `Repeat ${tenant.name} request (not billed again)`, text: `A customer who already contacted you in the last ${tenant.dedup_days} days sent another request (${lead.service || 'request'}, ${lead.zip || '-'}). It is linked to the original (lead #${dup}) and will not be billed again.${link ? `\nAll leads: ${link}` : ''}`, html: `<p>A customer who already contacted you in the last ${tenant.dedup_days} days sent another request. It is linked to the original (lead #${dup}) and will not be billed again.</p>${link ? `<p><a href="${esc(link)}">Open your leads</a></p>` : ''}` });
        await recordEvent(env, lead.id, tenant.id, r.success ? 'notified' : 'notify_failed', { channel: 'email', kind: 'duplicate' });
      }
      return { routed: false, duplicate: true, duplicateOf: dup, tenantId: tenant.id };
    }
    const rule = await matchRule(env, tenant.id, lead);
    if (!rule) { await recordEvent(env, lead.id, tenant.id, 'unrouted'); return { routed: false, reason: 'no-rule', tenantId: tenant.id }; }
    // T19 (F17): fail-closed contractor terms-version acceptance gate.
    const termsGate = await checkContractorTermsGate(env, rule.contractor_id);
    const leadSubjectId = lead.email ? await subjectIdFor(env, lead.email) : (lead.phone ? await subjectIdFor(env, lead.phone) : 'sub_lead_' + lead.id);
    if (!termsGate.allowed) {
      await recordEvent(env, lead.id, tenant.id, 'unrouted', { reason: termsGate.reason, contractorId: rule.contractor_id, requiredTermsVersion: termsGate.requiredVersion });
      await recordGateDecisionAudit(env, { allowed: false, subjectId: leadSubjectId, channel: 'email', reason: 'contractor_terms_not_accepted', leadId: lead.id, details: { contractorId: rule.contractor_id, tenantId: tenant.id, requiredTermsVersion: termsGate.requiredVersion, gateReason: termsGate.reason } });
      return { routed: false, reason: termsGate.reason, contractorId: rule.contractor_id, requiredTermsVersion: termsGate.requiredVersion, tenantId: tenant.id };
    }
    await recordEvent(env, lead.id, tenant.id, 'routed', { contractorId: rule.contractor_id, ruleId: rule.rule_id });
    await recordLeadSharedAudit(env, { subjectId: leadSubjectId, leadId: lead.id, contractorId: rule.contractor_id, tenantId: tenant.id, ruleId: rule.rule_id, consentRecordId: lead.consent_record_id ?? null, source: lead.source ?? tenant.slug ?? null, channel: 'email', deliveryStatus: 'routed' });
    if (!rule.notify_email) { await recordEvent(env, lead.id, tenant.id, 'notify_failed', { channel: 'email', error: 'no notify_email' }); return { routed: true, notified: false, tenantId: tenant.id, contractorId: rule.contractor_id }; }
    await createBooking(env, { leadId: lead.id, tenantId: tenant.id, contractorId: rule.contractor_id });
    const links = { confirm: await bookingLink(env, tenant, lead.id, 'confirm_contractor'), spam: await bookingLink(env, tenant, lead.id, 'spam') };
    const msg = leadEmail(tenant, lead, links);
    const r = await email(env, { to: rule.notify_email, ...msg });
    await recordEvent(env, lead.id, tenant.id, r.success ? 'notified' : 'notify_failed', { channel: 'email', contractorId: rule.contractor_id, ...(r.success ? {} : { error: String(r.error).slice(0, 200) }) });
    const s = await sms(env, rule, lead).catch(() => ({ success: false }));
    if (s && !s.skipped) await recordEvent(env, lead.id, tenant.id, s.success ? 'notified' : 'notify_failed', { channel: 'sms', contractorId: rule.contractor_id });
    return { routed: true, notified: !!r.success, tenantId: tenant.id, contractorId: rule.contractor_id };
  } catch (e) {
    console.error('route lead failed', e?.message);
    return { routed: false, reason: 'error' };
  }
}
