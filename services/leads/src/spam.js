// T29 (greenput F27): automated spam flags at intake. A submit that failed server-side Turnstile, or that carries a
// spam signal (a filled honeypot field, a disposable-mail address, link spam in the free-text fields), is classified
// as spam. It is never routed to a contractor and never billed. Failed Turnstile keeps today's contract: 400
// { error: 'verify' } and no lead row (the append-only consent ledger keeps the submit with turnstile = 'fail').
// A spam-signal submit that passed Turnstile is stored with leads.status = 'spam' (existing column, no migration)
// and answered { ok: true } so bots learn nothing. Spam rows are never listed (the list shows status = 'confirmed').

export const SPAM_STATUS = 'spam';

// Hidden fields a human never fills. Today's public forms send none of these, so normal submits are unaffected.
export const HONEYPOT_FIELDS = Object.freeze(['honeypot', 'website', 'company_url', '_gotcha', 'hp_field']);

export const DISPOSABLE_EMAIL_DOMAINS = Object.freeze([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', '10minutemail.com', 'tempmail.com',
  'temp-mail.org', 'yopmail.com', 'trashmail.com', 'getnada.com', 'dispostable.com', 'maildrop.cc', 'fakeinbox.com',
  'throwawaymail.com', 'mintemail.com',
]);

const filled = (v) => (typeof v === 'string' ? v.trim() !== '' : v != null && v !== false);

/**
 * Classify a /lead body. turnstile is the server-side siteverify result ('pass' | 'fail').
 * Returns { spam: boolean, reasons: string[] }. Reasons are fixed codes, never payload text.
 */
export function detectSpamSignals(body, { turnstile } = {}) {
  const reasons = [];
  const b = body && typeof body === 'object' ? body : {};
  if (turnstile === 'fail' || turnstile === false) reasons.push('turnstile_failed');
  if (HONEYPOT_FIELDS.some((f) => filled(b[f]))) reasons.push('honeypot');
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const domain = email.includes('@') ? email.slice(email.lastIndexOf('@') + 1) : '';
  if (domain && DISPOSABLE_EMAIL_DOMAINS.includes(domain)) reasons.push('disposable_email');
  const text = [b.name, b.interest, b.message].filter((x) => typeof x === 'string').join(' ');
  const links = text.match(/https?:\/\/|www\./gi) ?? [];
  if (links.length >= 3 || /\[url=|<a\s+href=/i.test(text)) reasons.push('link_spam');
  return { spam: reasons.length > 0, reasons };
}

/**
 * Record a spam submit that passed Turnstile as a leads row with status = 'spam'. Never routes, never notifies,
 * never books, never bills. An existing row for (email, source) is left exactly as it is: a spam submit can never
 * overwrite or downgrade a real lead. Returns { flagged, stored, leadId }.
 */
export async function flagSpamLead(env, b, { ipHash = null, textHash = null, reasons = [], turnstileFailed = false } = {}) {
  // A failed Turnstile never creates a lead row (existing contract); its flag is the consent-ledger submit row
  // (lead_id NULL, turnstile = 'fail').
  if (turnstileFailed || !env?.DB) return { flagged: true, stored: false, leadId: null, reasons };
  const service = typeof b.service === 'string' ? b.service.slice(0, 60) : null;
  try {
    const res = await env.DB.prepare(
      "INSERT INTO leads (email, name, interest, source, host, consent_version, ip_hash, user_agent, phone, service, zip, consent_at, consent_text_hash, turnstile, turnstile_verified_at, status)" +
      " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?, 'pass', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'spam')" +
      ' ON CONFLICT (email, source) DO NOTHING',
    ).bind(b.email, b.name ?? null, b.interest ?? null, b.source, b.host ?? null, b.consentVersion || 'unknown', ipHash, b.ua ?? null,
      b.phone ?? null, service, b.zip ?? null, textHash).run();
    const stored = res?.meta?.changes > 0;
    return { flagged: true, stored, leadId: stored ? res.meta.last_row_id : null, reasons };
  } catch (e) {
    // Classification still stands (the caller does not route or bill); only the record failed.
    console.error('spam flag not stored', e?.name ?? 'error');
    return { flagged: true, stored: false, leadId: null, reasons };
  }
}

/**
 * A later genuine submit for an address whose (email, source) row is an automated spam flag must not be swallowed by
 * ON CONFLICT DO NOTHING. Turns only that spam row back into a fresh genuine lead (same id, so its consent-ledger
 * history stays linked) with the new submit's details, and returns its id; null when there was no spam row.
 */
export async function reclaimSpamRow(env, b, { ipHash = null, textHash = null, status = 'confirmed' } = {}) {
  if (!env?.DB) return null;
  const row = await env.DB.prepare("SELECT id FROM leads WHERE email = ? AND source = ? AND status = 'spam'").bind(b.email, b.source).first();
  if (!row || !Number.isInteger(row.id)) return null;
  const service = typeof b.service === 'string' ? b.service.slice(0, 60) : null;
  const smsConsent = b.smsConsent === true && !!b.phone && typeof b.smsConsentVersion === 'string' && b.smsConsentVersion.length > 0;
  const r = await env.DB.prepare(
    "UPDATE leads SET name = ?, interest = ?, host = ?, consent_version = ?, ip_hash = ?, user_agent = ?, phone = ?, service = ?, zip = ?," +
    " consent_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sms_consent = ?," +
    " sms_consent_version = ?, sms_consent_at = CASE WHEN ? = 1 THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') END, consent_text_hash = ?," +
    " turnstile = 'pass', turnstile_verified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), duplicate_of = NULL, status = ?" +
    " WHERE id = ? AND status = 'spam'",
  ).bind(b.name ?? null, b.interest ?? null, b.host ?? null, b.consentVersion || 'unknown', ipHash, b.ua ?? null, b.phone ?? null, service, b.zip ?? null,
    smsConsent ? 1 : 0, smsConsent ? b.smsConsentVersion.slice(0, 20) : null, smsConsent ? 1 : 0, textHash, status, row.id).run();
  return r?.meta?.changes > 0 ? row.id : null;
}
