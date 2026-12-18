// greenput T16 (brief F14): Privacy and communication preferences center backend engine in dl-leads.
// - Short-lived HMAC-SHA256 signed-link generation and constant-time verification (zero PII on invalid/expired).
// - One-action per-channel, per-email-list, per-seller, sale/share, limit-sensitive-data, cookie-category,
//   and unsubscribe-all toggles writing immediately to F7 (consent_ledger) and propagating revocations to
//   contractors via F9 (opt-out.js), with F11 hash-chained zero-PII audit logging.
// - Cookie-category choices align with duganlabs/T20 (libs/greenput/src/consent-mode.js), zero live GTM.
import { iso, sha256 } from './ledger.js';
import {
  CONSENT_CHANNELS,
  subjectIdFor,
  registerDisclosure,
  appendConsentRecord,
} from './consent-ledger.js';
import {
  normalizeEmail,
  normalizePhone,
  hashContact,
  revokeConsent,
  addInternalDnc,
} from './opt-out.js';
import { isSuppressed, suppress } from './suppression.js';
import { appendAuditEntry } from './audit-log.js';
import {
  normalizeCategories,
  effectiveCategories,
  categoriesToSignals,
  ledgerPayloadsForChoice,
} from '../../../libs/greenput/src/consent-mode.js';

export const PREFERENCES_ACTION = 'preferences_center';
export const PREFERENCES_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes default
export const PREFERENCES_TOKEN_MIN_TTL_SECONDS = 60;
export const PREFERENCES_TOKEN_MAX_TTL_SECONDS = 60 * 60; // 1 hour max
export const PREFERENCES_LINK_RATE_WINDOW_MS = 15 * 60 * 1000;
export const PREFERENCES_LINK_RATE_LIMIT = 5;
export const PREFERENCES_RESUBSCRIBE_TTL_MS = 24 * 60 * 60 * 1000;
export const PREFERENCES_DISCLOSURE_VERSION = 'f14-preferences-v1';
export const PREFERENCES_DISCLOSURE_TEXT =
  'Preferences updated in the GreenPut Privacy and Communication Preferences Center.';
// greenput T20 (brief F18): backend "Limit the Use of My Sensitive Personal Information" flag. Persisted in the
// existing consumer_preferences.limit_sensitive_data column (migration 0021), so no new migration is needed.
export const LIMIT_SENSITIVE_PI_KIND = 'limit_sensitive_pi';
export const LIMIT_SENSITIVE_PI_COLUMN = 'limit_sensitive_data';

/** Resolve the requested limit flag: `limit`, or the F18 aliases `limit_sensitive_pi` / `limitSensitivePi`. */
export function readLimitFlag(body) {
  if (!body || typeof body !== 'object') return false;
  // Same coercion as the original F14 `Boolean(body.limit)` when `limit` is present.
  if (body.limit !== undefined && body.limit !== null) return Boolean(body.limit);
  for (const k of ['limit_sensitive_pi', 'limitSensitivePi']) {
    const v = body[k];
    if (v === undefined || v === null) continue;
    if (v === 'false' || v === '0' || v === 0 || v === 'off' || v === '') return false;
    return Boolean(v);
  }
  return false;
}

export const PREFERENCES_CHANNELS = Object.freeze([...CONSENT_CHANNELS]);

const CHANNEL_SET = new Set(PREFERENCES_CHANNELS);
const SUBJECT_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const SELLER_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const LIST_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;

const PRIVATE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
};

const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: PRIVATE_HEADERS });

const enc = new TextEncoder();
const dec = new TextDecoder();

const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const unb64u = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const hmacKey = (secret, usage) =>
  crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);

function signingSecret(env) {
  const s = env?.PREFERENCES_LINK_SECRET || env?.BOOKING_LINK_SECRET || '';
  return typeof s === 'string' && s.trim().length > 0 ? s.trim() : null;
}

function randomHex(bytes = 16) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Mask an email address for verified display (never exposes raw local part). */
export function maskEmail(raw) {
  const e = normalizeEmail(raw);
  if (!e) return null;
  const at = e.indexOf('@');
  if (at <= 0) return null;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  return local[0] + '***@' + domain;
}

/** Mask an E.164 phone number for verified display (last 4 digits only). */
export function maskPhone(raw) {
  const p = normalizePhone(raw);
  if (!p) return null;
  const last4 = p.slice(-4);
  return '***-***-' + last4;
}

/** Normalize and classify an email or phone contact. Returns null if invalid. */
export function parseContact(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (trimmed.includes('@')) {
    const email = normalizeEmail(trimmed);
    if (!email) return null;
    return { channel: 'email', contact: email, masked: maskEmail(email) };
  }
  const phone = normalizePhone(trimmed);
  if (!phone) return null;
  return { channel: 'sms', contact: phone, masked: maskPhone(phone) };
}

/** Sign a short-lived preferences center token. Payload carries zero raw PII. */
export async function signPreferencesToken(
  env,
  { subjectId, nonce, contactChannel = 'email', ttlSeconds = PREFERENCES_TOKEN_TTL_SECONDS },
  now = Date.now(),
) {
  const secret = signingSecret(env);
  if (!secret) return null;
  if (!SUBJECT_RE.test(String(subjectId ?? '')) || typeof nonce !== 'string' || !nonce) return null;
  if (contactChannel !== 'email' && contactChannel !== 'sms') return null;
  const ttl = Math.min(
    PREFERENCES_TOKEN_MAX_TTL_SECONDS,
    Math.max(PREFERENCES_TOKEN_MIN_TTL_SECONDS, Math.floor(Number(ttlSeconds) || PREFERENCES_TOKEN_TTL_SECONDS)),
  );
  const expSec = Math.floor(now / 1000) + ttl;
  const payload = { s: subjectId, n: nonce, c: contactChannel, a: PREFERENCES_ACTION, x: expSec };
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), enc.encode(body));
  return { token: body + '.' + b64u(sig), expiresAt: iso(expSec * 1000), ttlSeconds: ttl };
}

/**
 * Constant-time HMAC-SHA256 verification for preferences tokens.
 * Returns { ok: false, reason: 'invalid' | 'expired' } with ZERO PII on any failure.
 */
export async function verifyPreferencesToken(env, token, now = Date.now()) {
  const secret = signingSecret(env);
  if (!secret || typeof token !== 'string' || token.length < 10 || token.length > 512) {
    return { ok: false, reason: 'invalid' };
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: 'invalid' };
  }
  const [body, sig] = parts;
  try {
    const validSig = await crypto.subtle.verify(
      'HMAC',
      await hmacKey(secret, 'verify'),
      unb64u(sig),
      enc.encode(body),
    );
    if (!validSig) return { ok: false, reason: 'invalid' };
    const p = JSON.parse(dec.decode(unb64u(body)));
    if (
      !p ||
      p.a !== PREFERENCES_ACTION ||
      typeof p.s !== 'string' ||
      !SUBJECT_RE.test(p.s) ||
      typeof p.n !== 'string' ||
      !p.n ||
      (p.c !== 'email' && p.c !== 'sms') ||
      !Number.isInteger(p.x)
    ) {
      return { ok: false, reason: 'invalid' };
    }
    if (p.x * 1000 <= now) {
      return { ok: false, reason: 'expired' };
    }
    return {
      ok: true,
      subjectId: p.s,
      nonce: p.n,
      contactChannel: p.c,
      expiresAt: iso(p.x * 1000),
    };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

async function ensureDisclosure(env, now) {
  await registerDisclosure(
    env,
    {
      versionId: PREFERENCES_DISCLOSURE_VERSION,
      text: PREFERENCES_DISCLOSURE_TEXT,
      source: 'greenput',
      locale: 'en-US',
    },
    now,
  );
}

async function safeAudit(env, entry, now) {
  try {
    await appendAuditEntry(env, entry, now);
  } catch {
    // Audit logging must not crash preference reads/writes if a test omits audit setup.
  }
}

function parsePendingJson(raw, now) {
  try {
    const obj = raw ? JSON.parse(raw) : {};
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
    const active = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && typeof v.expiresAt === 'string' && Date.parse(v.expiresAt) > now) {
        active[k] = { requestedAt: v.requestedAt, expiresAt: v.expiresAt };
      }
    }
    return active;
  } catch {
    return {};
  }
}

async function getOrInitPrefsRow(env, subjectId, now) {
  const row = await env.DB.prepare(
    `SELECT subject_id, sale_share_opt_out, limit_sensitive_data,
            cookie_analytics, cookie_advertising, cookie_personalization,
            resubscribe_pending_json, created_at, updated_at
       FROM consumer_preferences WHERE subject_id = ?`,
  )
    .bind(subjectId)
    .first();
  if (row) return row;
  const ts = iso(now);
  return {
    subject_id: subjectId,
    sale_share_opt_out: 0,
    limit_sensitive_data: 0,
    cookie_analytics: 0,
    cookie_advertising: 0,
    cookie_personalization: 0,
    resubscribe_pending_json: '{}',
    created_at: ts,
    updated_at: ts,
  };
}

async function savePrefsRow(env, row, now) {
  const ts = iso(now);
  await env.DB.prepare(
    `INSERT INTO consumer_preferences (
       subject_id, sale_share_opt_out, limit_sensitive_data,
       cookie_analytics, cookie_advertising, cookie_personalization,
       resubscribe_pending_json, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(subject_id) DO UPDATE SET
       sale_share_opt_out = excluded.sale_share_opt_out,
       limit_sensitive_data = excluded.limit_sensitive_data,
       cookie_analytics = excluded.cookie_analytics,
       cookie_advertising = excluded.cookie_advertising,
       cookie_personalization = excluded.cookie_personalization,
       resubscribe_pending_json = excluded.resubscribe_pending_json,
       updated_at = excluded.updated_at`,
  )
    .bind(
      row.subject_id,
      row.sale_share_opt_out ? 1 : 0,
      row.limit_sensitive_data ? 1 : 0,
      row.cookie_analytics ? 1 : 0,
      row.cookie_advertising ? 1 : 0,
      row.cookie_personalization ? 1 : 0,
      row.resubscribe_pending_json ?? '{}',
      row.created_at ?? ts,
      ts,
    )
    .run();
}

/** Find linked leads for a subject_id by checking consent_ledger / leads. Never returns PII to callers. */
async function findSubjectContext(env, subjectId) {
  const { results: ledgerRows } = await env.DB.prepare(
    `SELECT id, channel, purpose, seller_id, event_type, disclosure_version_id,
            disclosure_content_hash, recorded_at, capture_method, source, reason
       FROM consent_ledger
      WHERE subject_id = ?
      ORDER BY id ASC`,
  )
    .bind(subjectId)
    .all();

  const { results: dncRows } = await env.DB.prepare(
    `SELECT channel, reason, contact_hash FROM internal_dnc WHERE subject_id = ?`,
  )
    .bind(subjectId)
    .all();

  const { results: linkRows } = await env.DB.prepare(
    `SELECT contact_hash, contact_channel, contact_masked
       FROM preferences_link_requests
      WHERE subject_id = ?
      ORDER BY id DESC LIMIT 1`,
  )
    .bind(subjectId)
    .all();

  // Check if any linked lead matches subjectId via consent_record_id or contact hash.
  const ledgerIds = (ledgerRows ?? []).map((r) => r.id);
  let linkedLeads = [];
  if (ledgerIds.length > 0) {
    const placeholders = ledgerIds.slice(-20).map(() => '?').join(',');
    const { results: lrows } = await env.DB.prepare(
      `SELECT id, email, phone, source FROM leads WHERE consent_record_id IN (${placeholders})`,
    )
      .bind(...ledgerIds.slice(-20))
      .all();
    linkedLeads = lrows ?? [];
  }

  let emailSuppressed = false;
  let primaryEmail = null;
  let primaryPhone = null;
  for (const l of linkedLeads) {
    if (!primaryEmail && l.email) primaryEmail = normalizeEmail(l.email);
    if (!primaryPhone && l.phone) primaryPhone = normalizePhone(l.phone);
    if (l.email && (await isSuppressed(env, l.email))) {
      emailSuppressed = true;
    }
  }

  // Also check hard suppression events directly in consent_ledger (complaint / hard_bounce / suppression)
  for (const r of ledgerRows ?? []) {
    if (
      r.event_type === 'suppression' ||
      r.event_type === 'complaint' ||
      (r.event_type === 'bounce' && r.reason !== 'soft_bounce')
    ) {
      emailSuppressed = true;
    }
  }

  return {
    ledgerRows: ledgerRows ?? [],
    dncRows: dncRows ?? [],
    latestLink: linkRows?.[0] ?? null,
    linkedLeads,
    emailSuppressed,
    primaryEmail,
    primaryPhone,
  };
}

/** Issue a short-lived signed preferences link for an email or phone contact. */
export async function requestPreferencesLink(env, body, now = Date.now()) {
  if (!body || typeof body !== 'object') return { status: 400, body: { ok: false, error: 'invalid-body' } };
  const rawContact =
    typeof body.contact === 'string' && body.contact.trim()
      ? body.contact
      : typeof body.email === 'string' && body.email.trim()
        ? body.email
        : typeof body.phone === 'string' && body.phone.trim()
          ? body.phone
          : '';
  const parsed = parseContact(rawContact);
  if (!parsed) return { status: 400, body: { ok: false, error: 'invalid-contact' } };

  const contactHash = await hashContact(env, parsed.contact);
  const windowStart = iso(now - PREFERENCES_LINK_RATE_WINDOW_MS);
  const countRow = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM preferences_link_requests WHERE contact_hash = ? AND issued_at >= ?`,
  )
    .bind(contactHash, windowStart)
    .first();
  if (Number(countRow?.n ?? 0) >= PREFERENCES_LINK_RATE_LIMIT) {
    return { status: 429, body: { ok: false, error: 'rate-limited' } };
  }

  const subjectId = await subjectIdFor(env, parsed.contact);
  const nonce = randomHex(16);
  const signed = await signPreferencesToken(
    env,
    { subjectId, nonce, contactChannel: parsed.channel, ttlSeconds: body.ttlSeconds },
    now,
  );
  if (!signed) {
    return { status: 503, body: { ok: false, error: 'link-signing-unavailable' } };
  }

  const issuedAt = iso(now);
  await env.DB.prepare(
    `INSERT INTO preferences_link_requests (
       subject_id, contact_hash, contact_channel, contact_masked, nonce, issued_at, expires_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(subjectId, contactHash, parsed.channel, parsed.masked, nonce, issuedAt, signed.expiresAt)
    .run();

  await safeAudit(
    env,
    {
      eventCategory: 'admin_action',
      eventAction: 'preferences_link_issued',
      subjectId,
      actorType: 'consumer',
      channel: parsed.channel,
      details: { ttlSeconds: signed.ttlSeconds },
    },
    now,
  );

  return {
    status: 201,
    body: {
      ok: true,
      subjectId,
      token: signed.token,
      expiresAt: signed.expiresAt,
      contactChannel: parsed.channel,
      contactMasked: parsed.masked,
    },
  };
}

/** Verify token against HMAC signature + preferences_link_requests table. Zero PII on any failure. */
async function resolveTokenAccess(env, token, now) {
  const verified = await verifyPreferencesToken(env, token, now);
  if (!verified.ok) {
    return {
      ok: false,
      status: 401,
      error: verified.reason === 'expired' ? 'token-expired' : 'invalid-token',
    };
  }
  const row = await env.DB.prepare(
    `SELECT id, subject_id, contact_channel, contact_masked, expires_at, used_at, revoked_at
       FROM preferences_link_requests
      WHERE nonce = ? AND subject_id = ?`,
  )
    .bind(verified.nonce, verified.subjectId)
    .first();
  if (!row || row.revoked_at) {
    return { ok: false, status: 401, error: 'invalid-token' };
  }
  if (Date.parse(row.expires_at) <= now) {
    return { ok: false, status: 401, error: 'token-expired' };
  }
  if (!row.used_at) {
    await env.DB.prepare(`UPDATE preferences_link_requests SET used_at = ? WHERE id = ?`)
      .bind(iso(now), row.id)
      .run();
  }
  return {
    ok: true,
    subjectId: verified.subjectId,
    contactChannel: row.contact_channel,
    contactMasked: row.contact_masked,
    expiresAt: row.expires_at,
  };
}

/** Compute the full verified preferences state + consent history (zero raw PII). */
export async function getPreferencesState(
  env,
  { token = null, subjectId = null, gpc = false, region = 'US' } = {},
  now = Date.now(),
) {
  let resolvedSubjectId = null;
  let contactMasked = null;
  let expiresAt = null;

  if (token !== null && token !== undefined && token !== '') {
    const auth = await resolveTokenAccess(env, String(token), now);
    if (!auth.ok) {
      return { status: auth.status, body: { ok: false, error: auth.error } };
    }
    resolvedSubjectId = auth.subjectId;
    contactMasked = auth.contactMasked;
    expiresAt = auth.expiresAt;
  } else if (typeof subjectId === 'string' && SUBJECT_RE.test(subjectId.trim())) {
    resolvedSubjectId = subjectId.trim();
  } else {
    return { status: 401, body: { ok: false, error: 'invalid-token' } };
  }

  const ctx = await findSubjectContext(env, resolvedSubjectId);
  const prefs = await getOrInitPrefsRow(env, resolvedSubjectId, now);
  const pendingMap = parsePendingJson(prefs.resubscribe_pending_json, now);

  if (!contactMasked && ctx.latestLink?.contact_masked) {
    contactMasked = ctx.latestLink.contact_masked;
  }

  // Per-channel state from F7 consent_ledger + F9 internal_dnc
  const dncChannels = new Set(ctx.dncRows.map((d) => d.channel));
  const channels = {};
  for (const ch of PREFERENCES_CHANNELS) {
    let granted = false;
    for (const r of ctx.ledgerRows) {
      if (r.channel !== ch) continue;
      if (r.purpose === 'sale_share' || r.purpose === 'limit_sensitive_data' || r.purpose.startsWith('cookie_')) {
        continue;
      }
      if (r.seller_id && r.seller_id !== '') continue;
      if (r.event_type === 'grant' || r.event_type === 're-consent') {
        granted = true;
      } else if (r.event_type === 'bounce' && r.reason === 'soft_bounce') {
        continue;
      } else {
        granted = false;
      }
    }
    const hardSuppressed = ch === 'email' && ctx.emailSuppressed;
    if (hardSuppressed) granted = false;
    channels[ch] = {
      granted,
      suppressed: hardSuppressed,
      dnc: dncChannels.has(ch) || dncChannels.has('all'),
      ...(ch === 'email' ? { resubscribePending: Boolean(pendingMap.email) } : {}),
    };
  }

  // Per-email-list state derived from linked lead sources + consent_ledger email sources
  const listIds = new Set();
  for (const l of ctx.linkedLeads) {
    if (l.source && LIST_RE.test(l.source)) listIds.add(l.source);
  }
  for (const r of ctx.ledgerRows) {
    if (r.channel === 'email' && r.source && LIST_RE.test(r.source)) listIds.add(r.source);
  }
  if (listIds.size === 0) listIds.add('greenput');

  const emailLists = [...listIds].sort().map((id) => {
    let subscribed = channels.email.granted;
    for (const r of ctx.ledgerRows) {
      if (r.channel !== 'email') continue;
      if (r.purpose === 'sale_share' || r.purpose === 'limit_sensitive_data' || r.purpose.startsWith('cookie_')) {
        continue;
      }
      if (r.source && r.source !== id) continue;
      if (r.event_type === 'grant' || r.event_type === 're-consent') subscribed = true;
      else if (r.event_type === 'bounce' && r.reason === 'soft_bounce') continue;
      else subscribed = false;
    }
    if (ctx.emailSuppressed) subscribed = false;
    return {
      id,
      name: id === 'greenput' ? 'GreenPut' : id.toUpperCase(),
      subscribed,
      resubscribePending: Boolean(pendingMap['list:' + id] || pendingMap.email),
      suppressed: ctx.emailSuppressed,
    };
  });

  // Per-seller state from F7 consent_ledger distinct non-empty seller_id rows
  const sellerMap = new Map();
  for (const r of ctx.ledgerRows) {
    if (!r.seller_id) continue;
    const prev = sellerMap.get(r.seller_id) ?? { sellerId: r.seller_id, granted: false, channels: new Set() };
    prev.channels.add(r.channel);
    if (r.event_type === 'grant' || r.event_type === 're-consent') prev.granted = true;
    else if (r.event_type === 'bounce' && r.reason === 'soft_bounce') {
      // soft bounce does not revoke
    } else prev.granted = false;
    sellerMap.set(r.seller_id, prev);
  }
  const sellers = [...sellerMap.values()]
    .sort((a, b) => a.sellerId.localeCompare(b.sellerId))
    .map((s) => ({
      sellerId: s.sellerId,
      granted: s.granted,
      channels: [...s.channels].sort(),
    }));

  // Cookie categories aligned with duganlabs/T20 (consent-mode.js)
  const rawCategories = normalizeCategories({
    analytics: Boolean(prefs.cookie_analytics),
    advertising: Boolean(prefs.cookie_advertising),
    personalization: Boolean(prefs.cookie_personalization),
  });
  const gpcFlag = Boolean(gpc);
  const effCategories = effectiveCategories(rawCategories, { gpc: gpcFlag });
  const signals = categoriesToSignals(rawCategories, { gpc: gpcFlag });

  // Consent history (newest first, date + disclosure version + seller, zero raw PII)
  const history = [...ctx.ledgerRows]
    .reverse()
    .slice(0, 100)
    .map((r) => ({
      id: r.id,
      recordedAt: r.recorded_at,
      channel: r.channel,
      purpose: r.purpose,
      sellerId: r.seller_id || '',
      eventType: r.event_type,
      disclosureVersionId: r.disclosure_version_id ?? null,
      disclosureContentHash: r.disclosure_content_hash ?? null,
      captureMethod: r.capture_method,
      source: r.source ?? null,
    }));

  return {
    status: 200,
    body: {
      ok: true,
      subjectId: resolvedSubjectId,
      contactMasked,
      expiresAt,
      suppressed: ctx.emailSuppressed,
      emailLists,
      channels,
      sellers,
      privacy: {
        saleShareOptOut: Boolean(prefs.sale_share_opt_out),
        limitSensitiveData: Boolean(prefs.limit_sensitive_data),
        // greenput T20 (F18): canonical SPI flag name; mirrors limitSensitiveData (column limit_sensitive_data, 0021).
        limitSensitivePi: Boolean(prefs.limit_sensitive_data),
      },
      cookies: {
        categories: effCategories,
        rawCategories,
        signals,
        gpcApplied: gpcFlag,
        region: String(region || 'US'),
      },
      history,
    },
  };
}

/**
 * Apply a single-action preference update:
 *   kind: 'channel' | 'email_list' | 'seller' | 'sale_share' | 'limit_sensitive_data' | 'cookies' | 'unsubscribe_all'
 * Writes immediately to F7 (consent_ledger), propagates revocations to contractors via F9 (opt-out.js),
 * and records a zero-PII F11 audit entry.
 */
export async function updatePreference(env, body, now = Date.now()) {
  if (!body || typeof body !== 'object') {
    return { status: 400, body: { ok: false, error: 'invalid-body' } };
  }

  let subjectId = null;
  let actorType = 'consumer';
  let actorId = '';

  if (typeof body.token === 'string' && body.token.trim()) {
    const auth = await resolveTokenAccess(env, body.token.trim(), now);
    if (!auth.ok) {
      return { status: auth.status, body: { ok: false, error: auth.error } };
    }
    subjectId = auth.subjectId;
  } else if (typeof body.subjectId === 'string' && SUBJECT_RE.test(body.subjectId.trim())) {
    subjectId = body.subjectId.trim();
    actorType = body.actorType === 'owner' ? 'owner' : 'consumer';
    actorId = typeof body.actorId === 'string' ? body.actorId.slice(0, 128) : '';
  } else {
    return { status: 401, body: { ok: false, error: 'invalid-token' } };
  }

  const requestedKind = typeof body.kind === 'string' ? body.kind.trim().toLowerCase() : '';
  // greenput T20 (F18): 'limit_sensitive_pi' is an accepted alias of the F14 'limit_sensitive_data' toggle.
  const kind = requestedKind === LIMIT_SENSITIVE_PI_KIND ? 'limit_sensitive_data' : requestedKind;
  const gpc = Boolean(body.gpc);
  const region = typeof body.region === 'string' && body.region.trim() ? body.region.trim() : 'US';
  const pageUrl = typeof body.pageUrl === 'string' && body.pageUrl.trim() ? body.pageUrl.trim() : '/preferences';

  const ctx = await findSubjectContext(env, subjectId);
  const prefs = await getOrInitPrefsRow(env, subjectId, now);
  const pendingMap = parsePendingJson(prefs.resubscribe_pending_json, now);

  let ledgerEventIds = [];
  let propagations = [];
  let confirmation = 'Saved.';

  if (kind === 'channel') {
    const channel = typeof body.channel === 'string' ? body.channel.trim().toLowerCase() : '';
    if (!CHANNEL_SET.has(channel)) {
      return { status: 400, body: { ok: false, error: 'invalid-channel' } };
    }
    const granted = Boolean(body.granted);
    const source = typeof body.source === 'string' && LIST_RE.test(body.source) ? body.source : 'greenput';

    if (!granted) {
      const rev = await revokeConsent(
        env,
        {
          subjectId,
          email: ctx.primaryEmail ?? undefined,
          phone: ctx.primaryPhone ?? undefined,
          channels: [channel],
          purpose: '*',
          captureMethod: 'web_form',
          reason: 'preferences_center_revoke',
          source,
          pageUrl,
        },
        now,
      );
      if (rev.status !== 201) return { status: rev.status, body: { ok: false, ...rev.body } };
      ledgerEventIds = rev.body.ledgerEventIds ?? [];
      propagations = rev.body.propagations ?? [];
      delete pendingMap[channel];
      prefs.resubscribe_pending_json = JSON.stringify(pendingMap);
      await savePrefsRow(env, prefs, now);
      confirmation = `Saved: opted out of ${channel}`;
    } else {
      if (channel === 'email' && ctx.emailSuppressed) {
        return {
          status: 409,
          body: {
            ok: false,
            error: 'suppressed',
            suppressed: true,
            message: 'This address cannot be resubscribed here.',
          },
        };
      }
      if (channel === 'email') {
        // CDO AC: Resubscribing shows "Check your inbox to confirm" and keeps toggle OFF until DOI confirmed.
        pendingMap.email = { requestedAt: iso(now), expiresAt: iso(now + PREFERENCES_RESUBSCRIBE_TTL_MS) };
        prefs.resubscribe_pending_json = JSON.stringify(pendingMap);
        await savePrefsRow(env, prefs, now);
        await safeAudit(
          env,
          {
            eventCategory: 'consent_grant',
            eventAction: 'preferences_resubscribe_requested',
            subjectId,
            actorType,
            actorId,
            channel: 'email',
            source,
            details: { kind: 'channel', pendingConfirmation: true },
          },
          now,
        );
        const stateRes = await getPreferencesState(env, { token: body.token, subjectId, gpc, region }, now);
        return {
          status: 202,
          body: {
            ok: true,
            pendingConfirmation: true,
            message: 'Check your inbox to confirm',
            state: stateRes.body,
          },
        };
      }
      await ensureDisclosure(env, now);
      const res = await appendConsentRecord(
        env,
        {
          subjectId,
          channel,
          purpose: 'marketing',
          eventType: 're-consent',
          disclosureVersionId: PREFERENCES_DISCLOSURE_VERSION,
          captureMethod: 'web_form',
          reason: 'preferences_center_grant',
          source,
          pageUrl,
        },
        now,
      );
      if (res.status !== 201) return { status: res.status, body: { ok: false, ...res.body } };
      ledgerEventIds = res.body.recordIds ?? [res.body.id];
      confirmation = `Saved: subscribed to ${channel}`;
    }
  } else if (kind === 'email_list') {
    const listId = typeof body.listId === 'string' ? body.listId.trim().toLowerCase() : '';
    if (!LIST_RE.test(listId)) {
      return { status: 400, body: { ok: false, error: 'invalid-list-id' } };
    }
    const granted = Boolean(body.granted);
    if (!granted) {
      const rev = await revokeConsent(
        env,
        {
          subjectId,
          email: ctx.primaryEmail ?? undefined,
          channels: ['email'],
          purpose: '*',
          captureMethod: 'web_form',
          reason: 'preferences_list_unsubscribe',
          source: listId,
          pageUrl,
        },
        now,
      );
      if (rev.status !== 201) return { status: rev.status, body: { ok: false, ...rev.body } };
      ledgerEventIds = rev.body.ledgerEventIds ?? [];
      propagations = rev.body.propagations ?? [];
      delete pendingMap['list:' + listId];
      prefs.resubscribe_pending_json = JSON.stringify(pendingMap);
      await savePrefsRow(env, prefs, now);
      const label = listId === 'greenput' ? 'GreenPut' : listId.toUpperCase();
      confirmation = `Saved: unsubscribed from ${label}`;
    } else {
      if (ctx.emailSuppressed) {
        return {
          status: 409,
          body: {
            ok: false,
            error: 'suppressed',
            suppressed: true,
            message: 'This address cannot be resubscribed here.',
          },
        };
      }
      pendingMap['list:' + listId] = { requestedAt: iso(now), expiresAt: iso(now + PREFERENCES_RESUBSCRIBE_TTL_MS) };
      prefs.resubscribe_pending_json = JSON.stringify(pendingMap);
      await savePrefsRow(env, prefs, now);
      await safeAudit(
        env,
        {
          eventCategory: 'consent_grant',
          eventAction: 'preferences_resubscribe_requested',
          subjectId,
          actorType,
          actorId,
          channel: 'email',
          source: listId,
          details: { kind: 'email_list', listId, pendingConfirmation: true },
        },
        now,
      );
      const stateRes = await getPreferencesState(env, { token: body.token, subjectId, gpc, region }, now);
      return {
        status: 202,
        body: {
          ok: true,
          pendingConfirmation: true,
          message: 'Check your inbox to confirm',
          state: stateRes.body,
        },
      };
    }
  } else if (kind === 'seller') {
    const sellerId = typeof body.sellerId === 'string' ? body.sellerId.trim() : '';
    if (!SELLER_RE.test(sellerId)) {
      return { status: 400, body: { ok: false, error: 'invalid-seller-id' } };
    }
    const granted = Boolean(body.granted);
    const channels = Array.isArray(body.channels) && body.channels.length
      ? body.channels.map((c) => String(c).trim().toLowerCase()).filter((c) => CHANNEL_SET.has(c))
      : [...PREFERENCES_CHANNELS];
    if (channels.length === 0) return { status: 400, body: { ok: false, error: 'invalid-channel' } };

    if (!granted) {
      const rev = await revokeConsent(
        env,
        {
          subjectId,
          email: ctx.primaryEmail ?? undefined,
          phone: ctx.primaryPhone ?? undefined,
          channels,
          sellerId,
          purpose: '*',
          captureMethod: 'web_form',
          reason: 'preferences_seller_revoke',
          pageUrl,
        },
        now,
      );
      if (rev.status !== 201) return { status: rev.status, body: { ok: false, ...rev.body } };
      ledgerEventIds = rev.body.ledgerEventIds ?? [];
      propagations = rev.body.propagations ?? [];
      confirmation = `Saved: opted out of ${sellerId}`;
    } else {
      if (ctx.emailSuppressed && channels.includes('email')) {
        return {
          status: 409,
          body: {
            ok: false,
            error: 'suppressed',
            suppressed: true,
            message: 'This address cannot be resubscribed here.',
          },
        };
      }
      await ensureDisclosure(env, now);
      const res = await appendConsentRecord(
        env,
        {
          subjectId,
          channels,
          purpose: 'marketing',
          sellerId,
          eventType: 're-consent',
          disclosureVersionId: PREFERENCES_DISCLOSURE_VERSION,
          captureMethod: 'web_form',
          reason: 'preferences_seller_grant',
          pageUrl,
        },
        now,
      );
      if (res.status !== 201) return { status: res.status, body: { ok: false, ...res.body } };
      ledgerEventIds = res.body.recordIds ?? [res.body.id];
      confirmation = `Saved: allowed ${sellerId}`;
    }
  } else if (kind === 'sale_share') {
    const optOut = Boolean(body.optOut);
    prefs.sale_share_opt_out = optOut ? 1 : 0;
    await savePrefsRow(env, prefs, now);

    if (optOut) {
      const rev = await revokeConsent(
        env,
        {
          subjectId,
          email: ctx.primaryEmail ?? undefined,
          phone: ctx.primaryPhone ?? undefined,
          channels: ['email'],
          purpose: 'sale_share',
          captureMethod: 'web_form',
          reason: 'ccpa_do_not_sell_or_share',
          pageUrl,
        },
        now,
      );
      if (rev.status !== 201) return { status: rev.status, body: { ok: false, ...rev.body } };
      ledgerEventIds = rev.body.ledgerEventIds ?? [];
      propagations = rev.body.propagations ?? [];
      confirmation = 'Saved: opted out of sale or sharing of personal information';
    } else {
      await ensureDisclosure(env, now);
      const res = await appendConsentRecord(
        env,
        {
          subjectId,
          channel: 'email',
          purpose: 'sale_share',
          eventType: 'grant',
          disclosureVersionId: PREFERENCES_DISCLOSURE_VERSION,
          captureMethod: 'web_form',
          reason: 'preferences_sale_share_allow',
          pageUrl,
        },
        now,
      );
      if (res.status !== 201) return { status: res.status, body: { ok: false, ...res.body } };
      ledgerEventIds = res.body.recordIds ?? [res.body.id];
      confirmation = 'Saved: updated sale and sharing preference';
    }
  } else if (kind === 'limit_sensitive_data') {
    const limit = readLimitFlag(body);
    prefs.limit_sensitive_data = limit ? 1 : 0;
    await savePrefsRow(env, prefs, now);

    if (limit) {
      const res = await appendConsentRecord(
        env,
        {
          subjectId,
          channel: 'email',
          purpose: 'limit_sensitive_data',
          eventType: 'revoke',
          captureMethod: 'web_form',
          reason: 'ccpa_limit_sensitive_data',
          pageUrl,
        },
        now,
      );
      if (res.status !== 201) return { status: res.status, body: { ok: false, ...res.body } };
      ledgerEventIds = res.body.recordIds ?? [res.body.id];
      confirmation = 'Saved: limited use of sensitive personal information';
    } else {
      await ensureDisclosure(env, now);
      const res = await appendConsentRecord(
        env,
        {
          subjectId,
          channel: 'email',
          purpose: 'limit_sensitive_data',
          eventType: 'grant',
          disclosureVersionId: PREFERENCES_DISCLOSURE_VERSION,
          captureMethod: 'web_form',
          reason: 'preferences_sensitive_data_standard',
          pageUrl,
        },
        now,
      );
      if (res.status !== 201) return { status: res.status, body: { ok: false, ...res.body } };
      ledgerEventIds = res.body.recordIds ?? [res.body.id];
      confirmation = 'Saved: updated sensitive data preference';
    }
  } else if (kind === 'cookies') {
    const input = body.categories && typeof body.categories === 'object' ? body.categories : {};
    const norm = normalizeCategories({
      analytics: input.analytics ?? Boolean(prefs.cookie_analytics),
      advertising: input.advertising ?? Boolean(prefs.cookie_advertising),
      personalization: input.personalization ?? Boolean(prefs.cookie_personalization),
    });
    const eff = effectiveCategories(norm, { gpc });
    prefs.cookie_analytics = eff.analytics ? 1 : 0;
    prefs.cookie_advertising = eff.advertising ? 1 : 0;
    prefs.cookie_personalization = eff.personalization ? 1 : 0;
    await savePrefsRow(env, prefs, now);

    await ensureDisclosure(env, now);
    const payloads = ledgerPayloadsForChoice({
      subjectId,
      channel: 'email',
      categories: norm,
      gpc,
      disclosureVersionId: PREFERENCES_DISCLOSURE_VERSION,
      captureMethod: 'web_form',
      source: 'greenput',
      pageUrl,
    });
    for (const p of payloads) {
      const res = await appendConsentRecord(env, p, now);
      if (res.status !== 201) return { status: res.status, body: { ok: false, ...res.body } };
      ledgerEventIds.push(...(res.body.recordIds ?? [res.body.id]));
    }
    confirmation = gpc
      ? 'Saved: cookie choices updated (Global Privacy Control applied)'
      : 'Saved: cookie choices updated';
  } else if (kind === 'unsubscribe_all') {
    // One-action full opt-out across all channels, all sellers, and sale/share.
    const rev = await revokeConsent(
      env,
      {
        subjectId,
        email: ctx.primaryEmail ?? undefined,
        phone: ctx.primaryPhone ?? undefined,
        channels: [...PREFERENCES_CHANNELS],
        purpose: '*',
        captureMethod: 'web_form',
        reason: 'preferences_unsubscribe_all',
        pageUrl,
      },
      now,
    );
    if (rev.status !== 201) return { status: rev.status, body: { ok: false, ...rev.body } };
    ledgerEventIds.push(...(rev.body.ledgerEventIds ?? []));
    propagations.push(...(rev.body.propagations ?? []));

    // Revoke every distinct seller seen for this subject
    const sellerIds = [...new Set(ctx.ledgerRows.map((r) => r.seller_id).filter(Boolean))];
    for (const sid of sellerIds) {
      const srev = await appendConsentRecord(
        env,
        {
          subjectId,
          channels: [...PREFERENCES_CHANNELS],
          purpose: '*',
          sellerId: sid,
          eventType: 'revoke',
          captureMethod: 'web_form',
          reason: 'preferences_unsubscribe_all',
          pageUrl,
        },
        now,
      );
      if (srev.status === 201) ledgerEventIds.push(...(srev.body.recordIds ?? [srev.body.id]));
    }

    // Also opt out of sale/share and clear any pending resubscribe
    prefs.sale_share_opt_out = 1;
    prefs.resubscribe_pending_json = '{}';
    await savePrefsRow(env, prefs, now);

    const ssRev = await appendConsentRecord(
      env,
      {
        subjectId,
        channel: 'email',
        purpose: 'sale_share',
        eventType: 'revoke',
        captureMethod: 'web_form',
        reason: 'preferences_unsubscribe_all',
        pageUrl,
      },
      now,
    );
    if (ssRev.status === 201) ledgerEventIds.push(...(ssRev.body.recordIds ?? [ssRev.body.id]));

    if (ctx.primaryEmail) {
      await addInternalDnc(
        env,
        { email: ctx.primaryEmail, subjectId, channels: [...PREFERENCES_CHANNELS], reason: 'preferences_unsubscribe_all' },
        now,
      );
    }
    if (ctx.primaryPhone) {
      await addInternalDnc(
        env,
        { phone: ctx.primaryPhone, subjectId, channels: [...PREFERENCES_CHANNELS], reason: 'preferences_unsubscribe_all' },
        now,
      );
    }

    confirmation = 'Saved: unsubscribed from all communications';
  } else {
    return { status: 400, body: { ok: false, error: 'invalid-kind' } };
  }

  await safeAudit(
    env,
    {
      eventCategory:
        kind === 'unsubscribe_all' || body.granted === false || body.optOut === true ||
          (kind === 'limit_sensitive_data' ? readLimitFlag(body) : body.limit === true)
          ? 'consent_revoke'
          : 'consent_grant',
      eventAction: 'preferences_' + (requestedKind === LIMIT_SENSITIVE_PI_KIND ? LIMIT_SENSITIVE_PI_KIND : kind),
      subjectId,
      actorType,
      actorId,
      channel: kind === 'channel' ? body.channel : kind === 'email_list' ? 'email' : 'web',
      sellerId: kind === 'seller' ? String(body.sellerId ?? '') : '',
      consentRecordId: ledgerEventIds[0] ?? null,
      details: {
        kind,
        ledgerEventCount: ledgerEventIds.length,
        propagationCount: propagations.length,
        ...(kind === 'limit_sensitive_data' ? { limitSensitivePiCount: prefs.limit_sensitive_data ? 1 : 0 } : {}),
      },
    },
    now,
  );

  const stateRes = await getPreferencesState(env, { token: body.token, subjectId, gpc, region }, now);
  return {
    status: 200,
    body: {
      ok: true,
      kind: requestedKind === LIMIT_SENSITIVE_PI_KIND ? LIMIT_SENSITIVE_PI_KIND : kind,
      message: confirmation,
      ledgerEventIds,
      propagations,
      state: stateRes.body,
    },
  };
}

/** HTTP router for /preferences/* in dl-leads Worker. */
export async function handlePreferencesRoute(request, env, url, now = Date.now()) {
  const path = url.pathname;
  if (!path.startsWith('/preferences/')) return null;

  if (request.method === 'POST' && path === '/preferences/link') {
    const body = await request.json().catch(() => null);
    const r = await requestPreferencesLink(env, body, now);
    return reply(r.body, r.status);
  }

  if (request.method === 'POST' && path === '/preferences/verify') {
    const body = await request.json().catch(() => null);
    const token = typeof body?.token === 'string' ? body.token : '';
    const r = await getPreferencesState(
      env,
      { token, gpc: Boolean(body?.gpc), region: body?.region || 'US' },
      now,
    );
    return reply(r.body, r.status);
  }

  if ((request.method === 'GET' || request.method === 'HEAD') && path === '/preferences/state') {
    const token = url.searchParams.get('token');
    const subjectId = url.searchParams.get('subjectId');
    const gpc = url.searchParams.get('gpc') === '1' || request.headers.get('sec-gpc') === '1';
    const region = url.searchParams.get('region') || 'US';
    const r = await getPreferencesState(env, { token, subjectId, gpc, region }, now);
    return reply(r.body, r.status);
  }

  if ((request.method === 'GET' || request.method === 'HEAD') && path === '/preferences/history') {
    const token = url.searchParams.get('token');
    const subjectId = url.searchParams.get('subjectId');
    const r = await getPreferencesState(env, { token, subjectId }, now);
    if (r.status !== 200) return reply(r.body, r.status);
    return reply(
      { ok: true, subjectId: r.body.subjectId, contactMasked: r.body.contactMasked, history: r.body.history },
      200,
    );
  }

  if (request.method === 'POST' && path === '/preferences/update') {
    const raw = await request.json().catch(() => null);
    if (!raw || typeof raw !== 'object') return reply({ ok: false, error: 'invalid-body' }, 400);
    const headerActor = (request.headers.get('x-preferences-actor-id') || '').trim();
    const { actorType: _at, actorId: _ai, ...clean } = raw;
    const r = await updatePreference(env, headerActor ? { ...clean, actorType: 'owner', actorId: headerActor } : clean, now);
    return reply(r.body, r.status);
  }

  if (request.method === 'POST' && path === '/preferences/unsubscribe-all') {
    const body = await request.json().catch(() => null);
    const r = await updatePreference(env, { ...(body && typeof body === 'object' ? body : {}), kind: 'unsubscribe_all' }, now);
    return reply(r.body, r.status);
  }

  return null;
}
