// One opt-in transactional acknowledgement, independent of contractor
// notification and the later booking invitation. No provider retries.
import { sendEmail } from '../../../apps/greenput-platform/workspace/libs/shared/notifications/src/email.ts';
import { CONSENT_VERSION, renderedConsent } from '../../../libs/greenput/src/consent.js';
import { checkConsentState, subjectIdFor } from './consent-ledger.js';
import { doiConfig } from './doi.js';
import { hashEmail } from './ledger.js';
import { signUnsub } from './links.js';
import { checkInternalDnc, normalizeEmail } from './opt-out.js';
import { recordEvent } from './routing.js';
import { sendRequestSms, smsSenderReady } from './request-sms.js';
import { isSyntheticEmail } from './synthetic.js';

const host = 'private.hipowerinc.com';
const page = 'https://' + host + '/lead-form';
const source = 'hipowerinc';
const statement = renderedConsent({ name: 'HiPowerInc', domain: 'hipowerinc.com' }, 'lead');
const text = 'GreenPut recorded your request for HiPowerInc. No appointment has been booked. If you did not make this request, you can ignore this email.';

export function canAcknowledge(env, b, proof) {
  return env.HIPOWER_RECEIPTS_ENABLED === 'true' && proof.hostname === host && proof.action === 'lead'
    && b.source === source && b.host === host && b.page === page && !b.doi
    && b.consentChecked === true && b.consentVersion === CONSENT_VERSION && b.consentText === statement
    && typeof b.name === 'string' && !!b.name.trim() && !!b.phone && !!b.service && !!b.zip
    && normalizeEmail(b.email) === b.email && !/[,;<>\x00-\x1f\x7f]/.test(b.email) && !isSyntheticEmail(b.email);
}

// A request and its acknowledgement are separate. Only new submissions pass a
// phone: historical email approval never grants a retroactive SMS permission.
export async function acknowledgeRequest(env, id, submitId, email, phone = null) {
  if (!submitId || env.HIPOWER_RECEIPTS_ENABLED !== 'true') return;
  const tasks = [acknowledge(env, id, submitId, email)];
  if (typeof phone === 'string' && /^\+1[2-9]\d{9}$/.test(phone)) {
    tasks.push(acknowledge(env, id, submitId, email, phone));
  }
  await Promise.all(tasks);
}

// Only a matching, short-lived authorization in the private database can select
// a recipient. The queue never supplies contact data, a lead ID or message copy.
// An unclaimed approval expires after ten minutes. A claimed one never retries.
const approval = `SELECT a.id, a.lead_id, a.tenant_id, json_extract(a.meta, '$.submitId') AS submit_id
  FROM lead_events a
  WHERE a.type = 'private_email_authorized' AND json_extract(a.meta, '$.channel') = 'email'
    AND json_extract(a.meta, '$.ticket') = ?
    AND julianday(a.at) BETWEEN julianday('now', '-10 minutes') AND julianday('now')`;

export async function processReceiptApproval(env, body) {
  if (env.HIPOWER_RECEIPTS_ENABLED !== 'true' || body?.kind !== 'hipower.request-receipt.v1'
      || Object.keys(body).length !== 2 || typeof body.ticket !== 'string' || !/^[a-f0-9]{64}$/.test(body.ticket)) return;
  const rows = await env.DB.prepare(`SELECT a.id, a.submit_id, l.id AS lead_id, l.email
    FROM (${approval}) a JOIN leads l ON l.id = a.lead_id AND l.tenant_id = a.tenant_id
    LIMIT 2`).bind(body.ticket).all();
  if (rows.results.length !== 1) return;
  const [row] = rows.results;
  const email = row.email;
  if (!Number.isSafeInteger(row.submit_id) || !email || normalizeEmail(email) !== email
      || /[,;<>\x00-\x1f\x7f]/.test(email) || isSyntheticEmail(email)) return;
  await acknowledge(env, row.lead_id, row.submit_id, email, null, { id: row.id, ticket: body.ticket });
}

async function acknowledge(env, id, submitId, email, phone = null, approved = null) {
  const channel = phone ? 'sms' : 'email';
  const prefix = phone ? 'sms_receipt_' : 'receipt_';
  if (!submitId || env.HIPOWER_RECEIPTS_ENABLED !== 'true') return;
  // The receipt describes storage, including when no contractor matched.
  // A duplicate or incomplete routing decision cannot trigger a send.
  const claim = await env.DB.prepare(`
    INSERT INTO lead_events (lead_id, tenant_id, type, meta)
    SELECT l.id, l.tenant_id, ?, json_object('submitId', e.id, 'channel', ?)
    FROM leads l JOIN tenants t ON t.id = l.tenant_id AND t.slug = l.source
    JOIN consent_events e ON e.lead_id = l.id AND e.source = l.source AND e.domain = l.host
    JOIN consent_texts c ON c.text_hash = e.text_hash AND c.version = e.consent_version
    WHERE l.id = ? AND l.email = ? AND l.source = ? AND l.host = ? AND l.status = 'confirmed'
      AND l.turnstile = 'pass' AND l.duplicate_of IS NULL
      AND e.id = ? AND e.id = (SELECT min(id) FROM consent_events WHERE lead_id = l.id AND event = 'submit')
      AND e.page_url = ? AND e.email_hash = ? AND e.checkbox = 1 AND e.turnstile = 'pass'
      AND e.text_hash = l.consent_text_hash AND e.consent_version = l.consent_version AND c.version = ? AND c.text = ?
      AND EXISTS (SELECT 1 FROM lead_events WHERE lead_id = l.id AND tenant_id = l.tenant_id AND type IN ('routed', 'unrouted'))
      AND NOT EXISTS (SELECT 1 FROM lead_events WHERE lead_id = l.id AND (type = 'duplicate'
        OR type GLOB ?))
      AND length(trim(l.name)) > 0 AND length(trim(l.zip)) > 0 AND length(trim(l.service)) > 0 AND length(l.phone) > 0
      AND (? IS NULL OR (l.phone = ? AND l.sms_consent = 1 AND l.sms_consent_version = 'sms-v1'
        AND l.sms_consent_at = l.consent_at AND l.turnstile_verified_at = l.consent_at))
      AND (? IS NULL OR (
        EXISTS (SELECT 1 FROM (${approval}) a WHERE a.id = ? AND a.lead_id = l.id
          AND a.tenant_id = l.tenant_id AND a.submit_id = e.id)
        AND (SELECT count(*) FROM consent_events WHERE lead_id = l.id AND event = 'submit') = 1
        AND NOT EXISTS (SELECT 1 FROM bookings WHERE lead_id = l.id)
      ))
    RETURNING tenant_id
  `).bind(prefix + 'claimed', channel, id, email, source, host, submitId, page,
    await hashEmail(env, email), CONSENT_VERSION, statement, prefix + '*', phone, phone,
    approved?.id ?? null, approved?.ticket ?? null, approved?.id ?? null).first();
  if (!claim) return;
  const outcome = type => recordEvent(env, id, claim.tenant_id, type, { submitId, channel });
  if (phone) {
    let result = 'unavailable';
    if (smsSenderReady(env)) {
      result = await sendRequestSms(env, { id, submitId, email, phone }).catch(() => 'unknown');
    }
    return outcome(prefix + result);
  }
  let status = 'receipt_failed';
  try {
    // A signed link belongs to this lead alone. Only the public apex serves
    // the unsubscribe handler, even when the owner submitted the request.
    const token = await signUnsub(env, id, doiConfig().unsubTtlDays);
    if (!token) return outcome('receipt_failed');
    const unsubscribe = 'https://hipowerinc.com/unsubscribe/' + token;
    const subjectId = await subjectIdFor(env, email);
    // The immutable checked request above authorizes only this acknowledgement.
    // The separate consent ledger may have no grant (no_consent). An actual
    // withdrawal, suppression, other denial or failed lookup always blocks.
    const consent = await checkConsentState(env, { subjectId, channel: 'email', purpose: 'request_receipt', sellerId: source });
    // Includes global email suppression and subject/contact do-not-contact entries.
    const dnc = await checkInternalDnc(env, { channel: 'email', email, subjectId });
    if (consent.status !== 200 || (!consent.body.allowed && consent.body.reason !== 'no_consent')
        || dnc.status !== 200 || dnc.body.blocked !== false) return outcome('receipt_suppressed');
    if (!env.EMAIL?.send || !env.EMAIL_FROM) return outcome('receipt_failed');
    status = 'receipt_unknown';
    const result = await sendEmail(env, {
      to: email, subject: 'HiPowerInc request received',
      text: text + '\n\nUnsubscribe: ' + unsubscribe,
      html: '<p>' + text + '</p><p><a href="' + unsubscribe + '">Unsubscribe</a></p>',
    });
    if (result.success && result.messageId) status = 'receipt_accepted'; // Provider acceptance only.
    else if (result.error === 'Cloudflare E_SENDER_DOMAIN_NOT_AVAILABLE') status = 'receipt_failed';
  } catch { /* Fail closed. Never include provider details or contact data. */ }
  await outcome(status);
}
