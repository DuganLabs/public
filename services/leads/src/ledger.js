// Shared helpers for double opt-in, suppression and the consent ledger (consent_events, migrations 0006 and 0008).
// consent_events and consent_texts are append-only (triggers reject UPDATE and DELETE): every step is a new row.
export const iso = (ms) => new Date(ms).toISOString();
export const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export { sha256 };

/** Salted hash of an address for the suppression list (SUPPRESSION_SALT is optional; the default keeps the list stable). */
export const hashEmail = (env, email) => sha256((env.SUPPRESSION_SALT ?? 'dl-suppress-v1') + ':' + String(email).trim().toLowerCase());

export async function isSuppressed(env, email) {
  const row = await env.DB.prepare('SELECT 1 AS x FROM suppressions WHERE email_hash = ?').bind(await hashEmail(env, email)).first();
  return !!row;
}

const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
let keyCache = null;
async function encKey(env) {
  const raw = env.CONSENT_ENC_KEY; // base64 of 32 random bytes, Doppler duganlabs only; never logged
  if (typeof raw !== 'string' || !raw) return null;
  if (keyCache?.raw === raw) return keyCache.key;
  let bytes;
  try { bytes = unb64(raw.trim()); } catch { return null; }
  if (bytes.length !== 32) return null;
  const key = await crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  keyCache = { raw, key };
  return key;
}

/** AES-256-GCM 'g1.<iv+ciphertext base64>' of value, or null when there is no value or no CONSENT_ENC_KEY (never throws). */
export async function seal(env, value) {
  if (value == null || value === '') return null;
  try {
    const key = await encKey(env);
    if (!key) return null;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(String(value))));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv); out.set(ct, 12);
    return 'g1.' + b64(out);
  } catch { return null; }
}

/** Inverse of seal (owner tooling and tests). */
export async function unseal(env, sealed) {
  const key = await encKey(env);
  if (!key || typeof sealed !== 'string' || !sealed.startsWith('g1.')) return null;
  const all = unb64(sealed.slice(3));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12));
  return new TextDecoder().decode(pt);
}

/** Store the exact consent statement once (keyed by its SHA-256). Returns the hash, or null when no text was sent. */
export async function recordConsentText(env, version, text, now) {
  if (typeof text !== 'string' || !text || text.length > 2000) return null;
  const h = await sha256(text);
  await env.DB.prepare('INSERT OR IGNORE INTO consent_texts (text_hash, version, text, created_at) VALUES (?, ?, ?, ?)').bind(h, String(version ?? 'unknown').slice(0, 20), text, iso(now)).run();
  return h;
}

// Follow the issuance that produced the code/link. A throttled duplicate also
// records a submit but must never change the evidence for an existing grant.
// Older issuances lack ref_event_id so retain the pre-migration fallback.
export async function lastSubmitId(env, leadId, nonce = null) {
  if (!leadId) return null;
  const r = await env.DB.prepare(`
    SELECT COALESCE(
      (SELECT ref_event_id FROM consent_events WHERE lead_id = ?
        AND event IN ('request', 'resend', 'confirm') AND (? IS NULL OR nonce = ?)
        ORDER BY id DESC LIMIT 1),
      (SELECT id FROM consent_events WHERE lead_id = ? AND event = 'submit'
        AND checkbox = 1 AND turnstile = 'pass' ORDER BY id DESC LIMIT 1)
    ) AS id
  `).bind(leadId, nonce, nonce, leadId).first();
  return r?.id ?? null;
}

/**
 * Append one ledger row and return its id (null when a (lead, event, nonce) row already exists).
 * row: the lead row (or { id: null, email, source, host }). ctx: { ipHash, ip, ua, page, consentVersion, textHash,
 * checkbox, turnstile, method, refEventId }.
 */
export async function ledger(env, row, event, nonce, ctx, now) {
  const email = row?.email ?? ctx.email ?? null;
  const res = await env.DB.prepare(
    'INSERT OR IGNORE INTO consent_events (lead_id, event, nonce, source, consent_version, page_url, ip_hash, user_agent, created_at, email_hash, email_enc, ip_enc, domain, text_hash, checkbox, turnstile, method, ref_event_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(
    row?.id ?? null, event, nonce, row?.source ?? ctx.source, ctx.consentVersion ?? row?.consent_version ?? null, ctx.page ?? null, ctx.ipHash ?? null, ctx.ua ?? null, iso(now),
    email ? await hashEmail(env, email) : null, await seal(env, email), await seal(env, ctx.ip), row?.host ?? ctx.host ?? null,
    'textHash' in ctx ? ctx.textHash ?? null : row?.consent_text_hash ?? null, ctx.checkbox == null ? null : ctx.checkbox ? 1 : 0, ctx.turnstile ?? null, ctx.method ?? null, ctx.refEventId ?? null,
  ).run();
  return res?.meta?.changes > 0 ? res.meta.last_row_id : null;
}
