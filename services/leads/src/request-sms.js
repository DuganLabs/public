// The caller claims this request once and records the outcome. This module
// only reads eligibility and hands one fixed SMS to the reviewed service.
import { checkConsentState, subjectIdFor } from './consent-ledger.js';
import { checkInternalDnc, normalizeEmail } from './opt-out.js';
import { isSyntheticEmail } from './synthetic.js';

const source = 'hipowerinc';
const purpose = 'request_receipt';
const text = 'HiPowerInc received your request via GreenPut. No appointment has been booked. Reply STOP to opt out or HELP for help.';

// Server-only record of a verified tenant sender and working opt-out path.
// Ordinary account credentials, a From number or a pending registration are
// insufficient. Match the provider-connections evidence freshness window.
function sender(env) {
  if (env?.HIPOWER_RECEIPTS_ENABLED !== 'true' || typeof env.HIPOWER_SMS_SENDER !== 'string'
      || typeof env.TWILIO_ACCOUNT_SID !== 'string' || !/^AC[0-9a-fA-F]{32}$/.test(env.TWILIO_ACCOUNT_SID)
      || typeof env.TWILIO_AUTH_TOKEN !== 'string' || !/^[0-9a-f]{32}$/i.test(env.TWILIO_AUTH_TOKEN)) return null;
  try {
    const record = JSON.parse(env.HIPOWER_SMS_SENDER);
    const when = Date.parse(record.verifiedAt);
    const age = Date.now() - when;
    if (Object.keys(record).length !== 8 || record.source !== source || record.purpose !== purpose
        || record.accountSid !== env.TWILIO_ACCOUNT_SID
        || typeof record.messagingServiceSid !== 'string' || !/^MG[0-9a-fA-F]{32}$/.test(record.messagingServiceSid)
        || !['a2p-10dlc', 'toll-free'].includes(record.registration)
        || record.verified !== true || record.optOutReady !== true
        || !Number.isFinite(age) || age < 0 || age > 86400000
        || new Date(when).toISOString() !== record.verifiedAt) return null;
    return record.messagingServiceSid;
  } catch { return null; }
}

export const smsSenderReady = env => sender(env) !== null;

async function permitted(env, { id, submitId, email, phone }) {
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(submitId) || submitId < 1
      || typeof phone !== 'string' || !/^\+1[2-9]\d{9}$/.test(phone)
      || typeof email !== 'string' || normalizeEmail(email) !== email || isSyntheticEmail(email)) return false;
  // The opt-in is separate from the email checkbox. The immutable original
  // submit and the current stored choice must still match this recipient.
  const grant = await env.DB.prepare(`
    SELECT 1 AS ok FROM leads l
    JOIN consent_events e ON e.lead_id=l.id AND e.source=l.source AND e.domain=l.host
    WHERE l.id=? AND l.email=? AND l.phone=? AND l.source=? AND l.host='private.hipowerinc.com'
      AND l.status='confirmed' AND l.duplicate_of IS NULL AND l.sms_consent=1
      AND l.sms_consent_version='sms-v1' AND datetime(l.sms_consent_at) IS NOT NULL
      AND e.id=? AND e.event='submit' AND e.turnstile='pass' AND e.checkbox=1
      AND e.page_url='https://private.hipowerinc.com/lead-form'
      AND e.id=(SELECT min(id) FROM consent_events WHERE lead_id=l.id AND event='submit')
  `).bind(id, email, phone, source, submitId).first();
  if (grant?.ok !== 1) return false;
  // The request supplied the affirmative grant above. The separate ledger
  // can veto it, including a STOP recorded against the phone alone.
  for (const contact of [email, phone]) {
    const subjectId = await subjectIdFor(env, contact);
    const consent = await checkConsentState(env, { channel: 'sms', subjectId, purpose, sellerId: source });
    if (consent.status !== 200 || (consent.body.allowed !== true && consent.body.reason !== 'no_consent')) return false;
    const dnc = await checkInternalDnc(env, { channel: 'sms', subjectId, ...(contact === email ? { email } : { phone }) });
    if (dnc.status !== 200 || dnc.body.blocked !== false) return false;
  }
  return true;
}

export async function sendRequestSms(env, request, recheck = null) {
  const service = sender(env);
  if (!service) return 'unavailable';
  let outcome = 'failed';
  try {
    const { id, submitId, email, phone } = request;
    if (!await permitted(env, { id, submitId, email, phone })) return 'suppressed';
    if (recheck && !await recheck()) return 'suppressed';
    if (sender(env) !== service) return 'unavailable';
    // Never follow redirects, echo provider errors or retry an ambiguous POST.
    const account = env.TWILIO_ACCOUNT_SID;
    const body = new URLSearchParams({ MessagingServiceSid: service, To: phone, Body: text });
    const authorization = 'Basic ' + btoa(account + ':' + env.TWILIO_AUTH_TOKEN);
    outcome = 'unknown';
    const response = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + account + '/Messages.json', {
      method: 'POST', headers: { authorization }, body, redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    if (response.status >= 400 && response.status < 500 && response.status !== 408) {
      const rejection = await response.json().catch(() => null);
      return rejection?.code === 21610 ? 'suppressed' : 'failed';
    }
    if (response.status !== 201) return 'unknown';
    const result = await response.json();
    if (result.account_sid !== account || result.messaging_service_sid !== service || result.to !== phone
        || typeof result.sid !== 'string' || !/^SM[0-9a-fA-F]{32}$/.test(result.sid)) return 'unknown';
    if (['failed', 'undelivered', 'canceled'].includes(result.status)) return 'failed';
    return ['accepted', 'queued', 'sending', 'sent', 'delivered'].includes(result.status) ? 'accepted' : 'unknown';
  } catch { return outcome; }
}
