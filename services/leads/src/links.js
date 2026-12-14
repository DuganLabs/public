// Signed, expiring, single-purpose links (contractor confirm, homeowner confirm, cancel, spam).
// HMAC-SHA256 over the payload with BOOKING_LINK_SECRET (Doppler duganlabs/prd_leads). Verification uses
// crypto.subtle.verify, which compares in constant time. The token is a capability: it names a lead and ONE action.
export const ACTIONS = ['confirm_contractor', 'confirm_homeowner', 'cancel_contractor', 'cancel_homeowner', 'spam'];
export const LINK_TTL_S = 14 * 24 * 3600;

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hmacKey = (secret, usage) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);

export async function signLink(env, leadId, action, now = Date.now()) {
  if (!env.BOOKING_LINK_SECRET || !ACTIONS.includes(action)) return null;
  const body = b64u(enc.encode(JSON.stringify({ l: leadId, a: action, x: Math.floor(now / 1000) + LINK_TTL_S })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env.BOOKING_LINK_SECRET, 'sign'), enc.encode(body));
  return `${body}.${b64u(sig)}`;
}

/** { leadId, action } for a valid, unexpired token; null otherwise. */
export async function verifyLink(env, token, now = Date.now()) {
  if (!env.BOOKING_LINK_SECRET || typeof token !== 'string' || token.length > 400) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.BOOKING_LINK_SECRET, 'verify'), unb64u(sig), enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
    if (!Number.isInteger(p.l) || !ACTIONS.includes(p.a) || !(p.x * 1000 > now)) return null;
    return { leadId: p.l, action: p.a };
  } catch { return null; }
}
// Double opt-in confirmation links (T21). Same HMAC key and envelope, but a separate action that is NOT in ACTIONS,
// so a confirmation token can never be replayed as a booking link and the reverse. The nonce makes it single-use:
// dl-leads keeps the live nonce on the lead row and clears it on use or when a resend replaces it.
export const DOI_ACTION = 'confirm_email';

export async function signDoi(env, leadId, nonce, ttlDays, now = Date.now()) {
  if (!env.BOOKING_LINK_SECRET || !Number.isInteger(leadId) || typeof nonce !== 'string' || !nonce) return null;
  const body = b64u(enc.encode(JSON.stringify({ l: leadId, a: DOI_ACTION, n: nonce, x: Math.floor(now / 1000) + ttlDays * 24 * 3600 })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env.BOOKING_LINK_SECRET, 'sign'), enc.encode(body));
  return body + '.' + b64u(sig);
}

/** { leadId, nonce, expired } for a correctly signed confirmation token (expired ones still verify, so they can offer a resend); null otherwise. */
export async function verifyDoi(env, token, now = Date.now()) {
  if (!env.BOOKING_LINK_SECRET || typeof token !== 'string' || token.length > 400) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.BOOKING_LINK_SECRET, 'verify'), unb64u(sig), enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
    if (!Number.isInteger(p.l) || p.a !== DOI_ACTION || typeof p.n !== 'string' || !Number.isInteger(p.x)) return null;
    return { leadId: p.l, nonce: p.n, expired: !(p.x * 1000 > now) };
  } catch { return null; }
}
// One-click unsubscribe links (T23, RFC 8058). Named to one lead, not single-use (a repeat is harmless), and valid for
// the tenant's unsubscribeTtlDays (>= 30, CAN-SPAM) after each send. Separate action: it cannot be replayed as a booking
// or confirmation token.
export const UNSUB_ACTION = 'unsubscribe';

export async function signUnsub(env, leadId, ttlDays, now = Date.now()) {
  if (!env.BOOKING_LINK_SECRET || !Number.isInteger(leadId)) return null;
  const body = b64u(enc.encode(JSON.stringify({ l: leadId, a: UNSUB_ACTION, x: Math.floor(now / 1000) + ttlDays * 24 * 3600 })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env.BOOKING_LINK_SECRET, 'sign'), enc.encode(body));
  return body + '.' + b64u(sig);
}

/** { leadId } for a valid, unexpired unsubscribe token; null otherwise. */
export async function verifyUnsub(env, token, now = Date.now()) {
  if (!env.BOOKING_LINK_SECRET || typeof token !== 'string' || token.length > 400) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.BOOKING_LINK_SECRET, 'verify'), unb64u(sig), enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
    if (!Number.isInteger(p.l) || p.a !== UNSUB_ACTION || !(p.x * 1000 > now)) return null;
    return { leadId: p.l };
  } catch { return null; }
}
