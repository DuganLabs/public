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
     FROM routing_rules r JOIN contractors c ON c.id = r.contractor_id AND c.tenant_id = r.tenant_id
     WHERE r.tenant_id = ? AND c.active = 1 ORDER BY r.priority ASC, r.id ASC`,
  ).bind(tenantId).all();
  return (results ?? []).find((r) => (r.service == null || r.service === service) && zipMatches(r.zip_pattern, zip)) ?? null;
}

export async function recordEvent(env, leadId, tenantId, type, meta = null) {
  const values = [leadId, tenantId ?? null, type, meta ? JSON.stringify(meta) : null];
  if (!['created', 'routed', 'unrouted', 'duplicate'].includes(type)) {
    await env.DB.prepare('INSERT INTO lead_events (lead_id, tenant_id, type, meta) VALUES (?, ?, ?, ?)')
      .bind(...values).run();
    return;
  }
  // A competing worker can observe the same empty history. Choose one routing
  // outcome in the write itself. Other event families may legitimately repeat.
  const guard = type === 'created' ? "type = 'created'" : "type IN ('routed', 'unrouted', 'duplicate')";
  const result = await env.DB.prepare(
    `INSERT INTO lead_events (lead_id, tenant_id, type, meta) SELECT ?1, ?2, ?3, ?4
     WHERE NOT EXISTS (SELECT 1 FROM lead_events WHERE lead_id = ?1 AND ${guard})`,
  ).bind(...values).run();
  return result.meta.changes > 0 ? result.meta.last_row_id : null;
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

// These transport errors can mean the provider accepted the email but the
// acknowledgement was lost. A replay cannot confirm whether it was delivered.
const uncertain = (error) => /^(?:delivery-unknown|Cloudflare email send failed|SendGrid request failed|SendGrid 408|SendGrid 5\d\d)$/.test(error);

function eventMetadata(event) {
  try { return JSON.parse(event.meta ?? '{}'); }
  catch { throw new Error('invalid routing history'); } // Never log a JSON parser excerpt.
}

async function priorOutcome(env, leadId) {
  const { results } = await env.DB.prepare(
    "SELECT id, type, meta FROM lead_events WHERE lead_id = ? AND type IN ('routed', 'unrouted', 'duplicate', 'notified', 'notify_failed') ORDER BY id",
  ).bind(leadId).all();
  const ev = results ?? [];
  const routed = ev.find((e) => e.type === 'routed');
  if (routed) {
    const { contractorId, emailClaim } = eventMetadata(routed);
    // Only new routes explicitly marked unsent can resume after a setup error.
    // A historical route with no record of the outcome is ambiguous.
    let attemptId = emailClaim === 0 ? routed.id : null;
    let emailOk = false;
    for (const event of ev) {
      if (event.type !== 'notified' && event.type !== 'notify_failed') continue;
      const meta = eventMetadata(event);
      if (meta.channel !== 'email' || meta.kind || meta.to) continue;
      if (event.type === 'notified') emailOk = true;
      else if (event.id > routed.id && (meta.contractorId === contractorId || meta.error === 'no notify_email')) {
        attemptId = !uncertain(meta.error) && event.id > (emailClaim ?? 0) ? event.id : null;
      }
    }
    return { kind: 'routed', emailOk, contractorId, routeId: routed.id, attemptId };
  }
  const other = ev.find((e) => e.type === 'unrouted' || e.type === 'duplicate');
  return other ? { kind: other.type } : null;
}

async function sendOperatorEmail(env, tenant, lead, route, to, email, retry = false) {
  const { contractorId, routeId, attemptId } = route;
  await createBooking(env, { leadId: lead.id, tenantId: tenant.id, contractorId });
  const links = { confirm: await bookingLink(env, tenant, lead.id, 'confirm_contractor'), spam: await bookingLink(env, tenant, lead.id, 'spam') };
  const msg = { to, ...leadEmail(tenant, lead, links) };
  // Claim only after preparation. Each attempt consumes the route id or the
  // id of a later explicit failure. Never expire a claim on a lost reply.
  const claim = await env.DB.prepare(
    `UPDATE lead_events SET meta = json_set(meta, '$.emailClaim', ?1)
     WHERE id = ?2 AND lead_id = ?3 AND tenant_id = ?4 AND type = 'routed'
       AND COALESCE(json_extract(meta, '$.emailClaim'), 0) < ?1`,
  ).bind(attemptId, routeId, lead.id, tenant.id).run();
  if (claim.meta.changes !== 1) return null;
  const meta = { channel: 'email', contractorId, ...(retry ? { retry: true } : {}) };
  let r;
  try { r = await email(env, msg); } catch { /* ambiguous delivery */ }
  if (typeof r?.success !== 'boolean') {
    await recordEvent(env, lead.id, tenant.id, 'notify_failed', { ...meta, error: 'delivery-unknown' });
    throw new Error('operator email outcome unknown');
  }
  await recordEvent(env, lead.id, tenant.id, r.success ? 'notified' : 'notify_failed', { ...meta, ...(r.success ? {} : { error: String(r.error).slice(0, 200) }) });
  return r;
}

async function retryFailedEmail(env, tenant, lead, prior, email) {
  const base = { routed: prior.kind === 'routed', tenantId: tenant.id, retry: true };
  if (prior.kind !== 'routed' || prior.emailOk || !prior.attemptId) return { ...base, notified: prior.kind === 'routed' && prior.emailOk, reason: 'already-routed' };
  const c = prior.contractorId == null ? null : await env.DB.prepare('SELECT id, notify_email FROM contractors WHERE id = ? AND tenant_id = ? AND active = 1').bind(prior.contractorId, tenant.id).first();
  if (!c?.notify_email) return { ...base, notified: false, reason: 'already-routed' };
  const retryTerms = await checkContractorTermsGate(env, c.id);
  if (!retryTerms.allowed) return { ...base, notified: false, reason: retryTerms.reason, contractorId: c.id, requiredTermsVersion: retryTerms.requiredVersion };
  const r = await sendOperatorEmail(env, tenant, lead, prior, c.notify_email, email, true);
  return { ...base, notified: !!r?.success, contractorId: c.id };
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
    // Bind the lead once. A replay cannot change the tenant that owns its outcome.
    const tagged = await env.DB.prepare(
      'UPDATE leads SET tenant_id = ?1 WHERE id = ?2 AND (tenant_id IS NULL OR tenant_id = ?1)',
    ).bind(tenant.id, lead.id).run();
    if (tagged.meta.changes !== 1) return { routed: false, reason: 'tenant-mismatch' };
    // Only an unsent or explicitly failed operator email can be claimed again.
    const prior = await priorOutcome(env, lead.id);
    if (prior) return await retryFailedEmail(env, tenant, lead, prior, email);
    await recordEvent(env, lead.id, tenant.id, 'created');
    const dup = await findDuplicate(env, tenant, lead);
    if (dup) {
      // Same phone or email inside the tenant's dedup window: link to the original, no booking, no fee.
      await env.DB.prepare('UPDATE leads SET duplicate_of = ? WHERE id = ?').bind(dup, lead.id).run();
      const won = await recordEvent(env, lead.id, tenant.id, 'duplicate', { of: dup });
      if (!won) return { routed: false, retry: true, reason: 'already-routed', tenantId: tenant.id };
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
    const routeId = await recordEvent(env, lead.id, tenant.id, 'routed', { contractorId: rule.contractor_id, ruleId: rule.rule_id, emailClaim: rule.notify_email ? 0 : null });
    if (!routeId) return { routed: false, retry: true, reason: 'already-routed', tenantId: tenant.id };
    await recordLeadSharedAudit(env, { subjectId: leadSubjectId, leadId: lead.id, contractorId: rule.contractor_id, tenantId: tenant.id, ruleId: rule.rule_id, consentRecordId: lead.consent_record_id ?? null, source: lead.source ?? tenant.slug ?? null, channel: 'email', deliveryStatus: 'routed' });
    if (!rule.notify_email) { await recordEvent(env, lead.id, tenant.id, 'notify_failed', { channel: 'email', error: 'no notify_email' }); return { routed: true, notified: false, tenantId: tenant.id, contractorId: rule.contractor_id }; }
    const r = await sendOperatorEmail(env, tenant, lead, { contractorId: rule.contractor_id, routeId, attemptId: routeId }, rule.notify_email, email);
    if (!r) return { routed: true, notified: false, retry: true, reason: 'already-routed', tenantId: tenant.id };
    const s = await sms(env, rule, lead).catch(() => ({ success: false }));
    if (s && !s.skipped) await recordEvent(env, lead.id, tenant.id, s.success ? 'notified' : 'notify_failed', { channel: 'sms', contractorId: rule.contractor_id });
    return { routed: true, notified: !!r.success, tenantId: tenant.id, contractorId: rule.contractor_id };
  } catch (e) {
    console.error('route lead failed', e?.message);
    return { routed: false, reason: 'error' };
  }
}
