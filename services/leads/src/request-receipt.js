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

export async function acknowledgeRequest(env, id, submitId, email) {
  if (!submitId || env.HIPOWER_RECEIPTS_ENABLED !== 'true') return;
  // The receipt describes storage, including when no contractor matched.
  // A duplicate or incomplete routing decision cannot trigger a send.
  const claim = await env.DB.prepare(`
    INSERT INTO lead_events (lead_id, tenant_id, type, meta)
    SELECT l.id, l.tenant_id, 'receipt_claimed', json_object('submitId', e.id, 'channel', 'email')
    FROM leads l JOIN tenants t ON t.id = l.tenant_id AND t.slug = l.source
    JOIN consent_events e ON e.lead_id = l.id AND e.source = l.source AND e.domain = l.host
    JOIN consent_texts c ON c.text_hash = e.text_hash AND c.version = e.consent_version
    WHERE l.id = ? AND l.email = ? AND l.source = ? AND l.host = ? AND l.status = 'confirmed'
      AND l.turnstile = 'pass' AND l.duplicate_of IS NULL
      AND e.id = ? AND e.id = (SELECT min(id) FROM consent_events WHERE lead_id = l.id AND event = 'submit')
      AND e.page_url = ? AND e.email_hash = ? AND e.checkbox = 1 AND e.turnstile = 'pass'
      AND e.text_hash = l.consent_text_hash AND e.consent_version = l.consent_version AND c.version = ? AND c.text = ?
      AND EXISTS (SELECT 1 FROM lead_events WHERE lead_id = l.id AND tenant_id = l.tenant_id AND type IN ('routed', 'unrouted'))
      AND NOT EXISTS (SELECT 1 FROM lead_events WHERE lead_id = l.id AND type IN ('duplicate', 'receipt_claimed'))
    RETURNING tenant_id
  `).bind(id, email, source, host, submitId, page, await hashEmail(env, email), CONSENT_VERSION, statement).first();
  if (!claim) return;
  const outcome = type => recordEvent(env, id, claim.tenant_id, type, { submitId, channel: 'email' });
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
