// Pilot lead routing: tenant -> rule -> contractor, an event trail, and the contractor
// notification. Email and SMS reuse GreenPut's shared notifications lib (#109); nothing
// here talks to Cloudflare Email Sending or Twilio directly.
import { sendEmail } from '../../../apps/greenput-platform/workspace/libs/shared/notifications/src/email.ts';
import { sendSms } from '../../../apps/greenput-platform/workspace/libs/shared/notifications/src/sms.ts';

const stripHost = (h) => String(h ?? '').toLowerCase().replace(/^(www|private)\./, '');

export async function resolveTenant(env, { source, host }) {
  return (await env.DB.prepare(
    'SELECT id, name, slug, domain FROM tenants WHERE slug = ? OR (domain IS NOT NULL AND domain = ?) ORDER BY slug = ? DESC LIMIT 1',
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

export function leadEmail(tenant, lead) {
  const link = tenant.domain ? `https://private.${tenant.domain}/leads` : null;
  const rows = [['Name', lead.name], ['Phone', lead.phone], ['Email', lead.email], ['Service', lead.service], ['ZIP', lead.zip]];
  const text = [`New ${tenant.name} lead`, ...rows.map(([k, v]) => `${k}: ${v || '-'}`), lead.smsConsent ? 'Texting: customer opted in to SMS' : 'Texting: no SMS opt-in, call or email only', link ? `All leads: ${link}` : ''].filter(Boolean).join('\n');
  const html = `<p><strong>New ${esc(tenant.name)} lead</strong></p><table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v) || '-'}</td></tr>`).join('')}</table><p>${lead.smsConsent ? 'The customer opted in to text messages.' : 'No SMS opt-in: call or email only.'}</p>${link ? `<p><a href="${esc(link)}">Open the lead in your private area</a></p>` : ''}`;
  return { subject: `New ${tenant.name} lead: ${lead.service || 'request'}${lead.zip ? ` (${lead.zip})` : ''}`, text, html };
}

/** SMS to the contractor. No-op until TWILIO_FROM_NUMBER (plus the account creds) exist. */
export async function smsHook(env, contractor, lead, send = sendSms) {
  if (!env.TWILIO_FROM_NUMBER || !env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !contractor.notify_phone) return { skipped: true };
  return send(env, { to: contractor.notify_phone, body: `New lead: ${lead.name || 'customer'}${lead.service ? `, ${lead.service}` : ''}${lead.zip ? `, ${lead.zip}` : ''}. Check your email for details.` });
}

/** Tag, route, record events and notify. Never throws: a routing failure must not fail the signup. */
export async function routeLead(env, lead, deps = {}) {
  const { email = sendEmail, sms = smsHook } = deps;
  try {
    const tenant = await resolveTenant(env, lead);
    if (!tenant) return { routed: false, reason: 'no-tenant' };
    await env.DB.prepare('UPDATE leads SET tenant_id = ? WHERE id = ?').bind(tenant.id, lead.id).run();
    await recordEvent(env, lead.id, tenant.id, 'created');
    const rule = await matchRule(env, tenant.id, lead);
    if (!rule) { await recordEvent(env, lead.id, tenant.id, 'unrouted'); return { routed: false, reason: 'no-rule', tenantId: tenant.id }; }
    await recordEvent(env, lead.id, tenant.id, 'routed', { contractorId: rule.contractor_id, ruleId: rule.rule_id });
    if (!rule.notify_email) { await recordEvent(env, lead.id, tenant.id, 'notify_failed', { channel: 'email', error: 'no notify_email' }); return { routed: true, notified: false, tenantId: tenant.id, contractorId: rule.contractor_id }; }
    const msg = leadEmail(tenant, lead);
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
