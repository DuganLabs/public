import { listUnsubscribeHeaders, UNSUB_TTL_DAYS_DEFAULT } from './unsubscribe.js';
import { greenPutVerificationMessage } from './email-template.js';

// GreenPut double opt-in (T21 / brief F19). Pure logic, no imports: tenant-config driven.
// States: submitted -> pending -> confirmed -> unsubscribed | suppressed. Only 'confirmed' counts as a lead.

export const STATES = Object.freeze(['submitted', 'pending', 'confirmed', 'unsubscribed', 'suppressed']);

export const TRANSITIONS = Object.freeze({
  submitted: Object.freeze(['pending']),
  pending: Object.freeze(['pending', 'confirmed']),
  confirmed: Object.freeze(['unsubscribed', 'suppressed']),
  unsubscribed: Object.freeze(['pending', 'suppressed']),
  suppressed: Object.freeze([])
});

export function canTransition(from, to) {
  const allowed = Object.hasOwn(TRANSITIONS, from) ? TRANSITIONS[from] : undefined;
  return allowed ? allowed.includes(to) : false;
}

export function countsAsLead(state) {
  return state === 'confirmed';
}

export const DOI_DEFAULTS = Object.freeze({
  enabled: false,
  ttlDays: 7,
  resendMinSeconds: 60,
  maxSendsPerAddress: 5,
  unsubscribeTtlDays: UNSUB_TTL_DAYS_DEFAULT
});

const RANGES = Object.freeze({ ttlDays: [1, 30], resendMinSeconds: [30, 3600], maxSendsPerAddress: [1, 10], unsubscribeTtlDays: [30, 365] });

export function validateDoubleOptIn(signup) {
  const doi = signup?.doubleOptIn;
  if (doi === undefined) return [];
  if (doi === null || typeof doi !== 'object' || Array.isArray(doi)) return ['signup.doubleOptIn: must be a plain object'];
  const errors = [];
  for (const key of Object.keys(doi)) {
    if (!Object.hasOwn(DOI_DEFAULTS, key)) errors.push('signup.doubleOptIn.' + key + ': unknown key');
  }
  if (doi.enabled !== undefined && typeof doi.enabled !== 'boolean') errors.push('signup.doubleOptIn.enabled: must be a boolean');
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    const v = doi[key];
    if (v !== undefined && !(Number.isInteger(v) && v >= min && v <= max)) {
      errors.push('signup.doubleOptIn.' + key + ': must be integer ' + min + '..' + max);
    }
  }
  return errors;
}

export function resolveDoubleOptIn(signup) {
  const doi = signup?.doubleOptIn || {};
  const config = { ...DOI_DEFAULTS };
  for (const key of Object.keys(DOI_DEFAULTS)) if (doi[key] !== undefined) config[key] = doi[key];
  config.enabled = doi.enabled === true;
  return Object.freeze(config);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The verification email (Warren, Dec 14): a plain code email. Consent was given at the signup checkbox, so it carries no
 * consent or marketing copy. The signed link stays as a fallback; unsubscribeUrl adds only the RFC 8058 List-Unsubscribe
 * headers (no body line).
 */
export function verificationCodeEmail({ siteName, domain, code, ttlMinutes, link, unsubscribeUrl }) {
  if (!/^\d{6}$/.test(String(code))) throw new Error('verificationCodeEmail: code must be exactly 6 digits');
  const name = String(siteName).replace(/[\r\n]+/g, ' ');
  const mins = Number(ttlMinutes);
  const fallback = typeof link === 'string' && link.startsWith('https://') ? link : null;
  const subject = 'Your ' + name + ' verification code';
  if (domain === 'greenput.com') {
    return greenPutVerificationMessage({ subject, code, ttlMinutes: mins, link: fallback, unsubscribeUrl });
  }
  const text = [
    'Your ' + name + ' verification code is:',
    String(code),
    'Enter it on ' + domain + '. It expires in ' + mins + ' minutes.',
    ...(fallback ? ['Or open this link: ' + fallback] : []),
    "If this wasn't you, ignore this email.",
  ].join('\n\n');
  const html =
    '<p>Your ' + escapeHtml(name) + ' verification code is:</p>' +
    '<p style="font-size:28px;font-weight:700;letter-spacing:6px;font-family:ui-monospace,Menlo,Consolas,monospace">' + escapeHtml(code) + '</p>' +
    '<p>Enter it on ' + escapeHtml(domain) + '. It expires in ' + mins + ' minutes.</p>' +
    (fallback ? '<p>Or open this link: <a href="' + escapeHtml(fallback) + '">' + escapeHtml(fallback) + '</a></p>' : '') +
    "<p>If this wasn't you, ignore this email.</p>";
  return unsubscribeUrl ? { subject, text, html, headers: listUnsubscribeHeaders(unsubscribeUrl) } : { subject, text, html };
}

// Mailer interface: async send({to, subject, text, html, headers?}) -> { success, error?, messageId? }.
// No sender exists until T22; noopMailer fails closed and memoryMailer is the test adapter.
export const noopMailer = Object.freeze({
  async send() {
    return { success: false, error: 'no-sender-configured' };
  }
});

export function memoryMailer() {
  return {
    sent: [],
    async send(message) {
      this.sent.push(message);
      return { success: true, messageId: 'mem-' + this.sent.length };
    }
  };
}

export function assertMailer(mailer) {
  if (mailer && typeof mailer.send === 'function') return mailer;
  throw new Error('mailer: needs an async send({to, subject, text, html})');
}
