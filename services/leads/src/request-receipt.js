// One opt-in transactional acknowledgement, independent of contractor
// notification and the later booking invitation. No provider retries.
import { sendEmail } from '../../../apps/greenput-platform/workspace/libs/shared/notifications/src/email.ts';
import { CONSENT_VERSION, renderedConsent } from '../../../libs/greenput/src/consent.js';
import { checkConsentState, subjectIdFor } from './consent-ledger.js';
import { doiConfig } from './doi.js';
import { hashEmail, sha256 } from './ledger.js';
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

// A new submission may request both channels. A historical approval always
// goes through the single-channel path below.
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
const emailApproval = `SELECT a.id, a.lead_id, a.tenant_id, json_extract(a.meta, '$.submitId') AS submit_id
  FROM lead_events a
  WHERE a.type = 'private_email_authorized' AND json_extract(a.meta, '$.channel') = 'email'
    AND json_extract(a.meta, '$.ticket') = ?
    AND julianday(a.at) BETWEEN julianday('now', '-10 minutes') AND julianday('now')`;

// Only the private approver sees the enrollment at authorization time.
// Persist the digest of a fresh random 256-bit ticket and a separate digest
// binding it to that exact enrollment. Neither contact nor ticket is logged.
const smsKind = 'hipower.request-sms.v1';
const smsApproval = `SELECT a.id, a.lead_id, a.tenant_id, json_extract(a.meta, '$.submitId') AS submit_id,
    json_extract(a.meta, '$.recipientProof') AS recipient_proof
  FROM lead_events a
  WHERE a.type = 'private_sms_authorized' AND json_extract(a.meta, '$.channel') = 'sms'
    AND json_type(a.meta, '$.submitId') = 'integer' AND json_extract(a.meta, '$.ticketHash') = ?
    AND julianday(a.at) BETWEEN julianday('now', '-10 minutes') AND julianday('now')
    AND NOT EXISTS (SELECT 1 FROM lead_events other WHERE other.type = a.type AND other.id <> a.id
      AND json_extract(other.meta, '$.ticketHash') = json_extract(a.meta, '$.ticketHash'))`;

export async function processReceiptApproval(env, body) {
  const sms = body?.kind === smsKind;
  if (env.HIPOWER_RECEIPTS_ENABLED !== 'true' || (!sms && body?.kind !== 'hipower.request-receipt.v1')
      || Object.keys(body).length !== 2 || typeof body.ticket !== 'string' || !/^[a-f0-9]{64}$/.test(body.ticket)) return;
  if (sms && !smsSenderReady(env)) return;
  const approval = sms ? smsApproval : emailApproval;
  const ticket = sms ? await sha256(body.ticket) : body.ticket;
  const rows = await env.DB.prepare(`SELECT a.id, a.submit_id, l.id AS lead_id, l.email
    ${sms ? ', a.tenant_id, a.recipient_proof, l.phone, l.sms_consent_at' : ''}
    FROM (${approval}) a JOIN leads l ON l.id = a.lead_id AND l.tenant_id = a.tenant_id
    LIMIT 2`).bind(ticket).all();
  if (rows.results.length !== 1) return;
  const [row] = rows.results;
  const email = row.email;
  if (!Number.isSafeInteger(row.submit_id) || !email || normalizeEmail(email) !== email
      || /[,;<>\x00-\x1f\x7f]/.test(email) || isSyntheticEmail(email)) return;
  const approved = { id: row.id, ticket };
  if (!sms) return acknowledge(env, row.lead_id, row.submit_id, email, null, approved);
  if (typeof row.phone !== 'string' || !/^\+1[2-9]\d{9}$/.test(row.phone) || !row.sms_consent_at) return;
  const proof = await sha256(JSON.stringify([smsKind, body.ticket, row.tenant_id, row.lead_id,
    row.submit_id, row.sms_consent_at, row.phone]));
  if (row.recipient_proof !== proof) return;
  await acknowledge(env, row.lead_id, row.submit_id, email, row.phone,
    { ...approved, proof, consentAt: row.sms_consent_at, tenantId: row.tenant_id });
}

async function acknowledge(env, id, submitId, email, phone = null, approved = null) {
  const channel = phone ? 'sms' : 'email';
  const prefix = phone ? 'sms_receipt_' : 'receipt_';
  if (!submitId || env.HIPOWER_RECEIPTS_ENABLED !== 'true') return;
  const historicalSms = Boolean(approved && phone);
  const emailHash = await hashEmail(env, email);
  // A standalone SMS approval cannot replay an email or initiate a campaign.
  // Restrict this exception to one prior acknowledged enrollment, once per
  // tenant. Recheck approval, snapshot and prior attempts in the same write.
  const historical = approved ? `
    AND EXISTS (SELECT 1 FROM (${phone ? smsApproval : emailApproval}) a WHERE a.id = ? AND a.lead_id = l.id
      AND a.tenant_id = l.tenant_id AND a.submit_id = e.id ${phone ? 'AND a.recipient_proof = ?' : ''})
    AND (SELECT count(*) FROM consent_events WHERE lead_id = l.id AND event = 'submit') = 1
    AND NOT EXISTS (SELECT 1 FROM bookings WHERE lead_id = l.id)` : '';
  const priorSms = historicalSms ? `
    AND l.tenant_id = ? AND l.sms_consent_at = ? AND l.sms_consent_at = l.created_at
    AND EXISTS (SELECT 1 FROM lead_events prior WHERE prior.lead_id=l.id AND prior.tenant_id=l.tenant_id
      AND prior.id < ? AND prior.type='receipt_accepted' AND json_extract(prior.meta,'$.channel')='email'
      AND json_extract(prior.meta,'$.submitId')=e.id)
    AND NOT EXISTS (SELECT 1 FROM consent_events WHERE lead_id=l.id AND event IN ('unsubscribe','suppress'))
    AND NOT EXISTS (SELECT 1 FROM suppressions WHERE email_hash=e.email_hash)` : '';
  // The receipt describes storage, including when no contractor matched.
  // A duplicate or incomplete routing decision cannot trigger a send.
  const eligible = `
    FROM leads l JOIN tenants t ON t.id = l.tenant_id AND t.slug = l.source
    JOIN consent_events e ON e.lead_id = l.id AND e.source = l.source AND e.domain = l.host
    JOIN consent_texts c ON c.text_hash = e.text_hash AND c.version = e.consent_version
    WHERE l.id = ? AND l.email = ? AND l.source = ? AND l.host = ? AND l.status = 'confirmed'
      AND l.turnstile = 'pass' AND l.duplicate_of IS NULL
      AND e.id = ? AND e.id = (SELECT min(id) FROM consent_events WHERE lead_id = l.id AND event = 'submit')
      AND e.page_url = ? AND e.email_hash = ? AND e.checkbox = 1 AND e.turnstile = 'pass'
      AND e.text_hash = l.consent_text_hash AND e.consent_version = l.consent_version AND c.version = ? AND c.text = ?
      AND EXISTS (SELECT 1 FROM lead_events WHERE lead_id = l.id AND tenant_id = l.tenant_id AND type IN ('routed', 'unrouted'))
      AND NOT EXISTS (SELECT 1 FROM lead_events WHERE lead_id = l.id AND type = 'duplicate')
      AND length(trim(l.name)) > 0 AND length(trim(l.zip)) > 0 AND length(trim(l.service)) > 0 AND length(l.phone) > 0
      AND (? IS NULL OR (l.phone = ? AND l.sms_consent = 1 AND l.sms_consent_version = 'sms-v1'
        AND l.sms_consent_at = l.consent_at AND l.turnstile_verified_at = l.consent_at))
      ${historical}
      ${priorSms}`;
  const params = [id, email, source, host, submitId, page, emailHash, CONSENT_VERSION, statement, phone, phone,
    ...(approved ? [approved.ticket, approved.id] : []),
    ...(historicalSms ? [approved.proof, approved.tenantId, approved.consentAt, approved.id] : [])];
  if (historicalSms && !smsSenderReady(env)) return;
  const claim = await env.DB.prepare(`
    INSERT INTO lead_events (lead_id, tenant_id, type, meta)
    SELECT l.id, l.tenant_id, ?, json_object('submitId', e.id, 'channel', ?${historicalSms ? ", 'approvalId', ?" : ''})
    ${eligible}
      AND NOT EXISTS (SELECT 1 FROM lead_events WHERE lead_id=l.id AND type GLOB ?)
      ${historicalSms ? `AND NOT EXISTS (SELECT 1 FROM lead_events prior WHERE prior.tenant_id=l.tenant_id
        AND prior.type='sms_receipt_claimed' AND json_extract(prior.meta,'$.approvalId') IS NOT NULL)` : ''}
    RETURNING tenant_id
  `).bind(prefix + 'claimed', channel, ...(historicalSms ? [approved.id] : []), ...params, prefix + '*').first();
  if (!claim) return;
  const outcome = type => recordEvent(env, id, claim.tenant_id, type, { submitId, channel });
  if (phone) {
    let result = 'unavailable';
    if (smsSenderReady(env)) {
      // Recheck the one-off approval and contact after consent/DNC reads.
      const recheck = historicalSms
        ? async () => (await env.DB.prepare('SELECT 1 AS ok ' + eligible).bind(...params).first())?.ok === 1 : null;
      result = await sendRequestSms(env, { id, submitId, email, phone }, recheck).catch(() => 'unknown');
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
