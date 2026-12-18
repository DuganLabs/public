// T11 (greenput F9): Opt-out, STOP handling, internal DNC list, review queue, and contractor propagation.
// - Verified Twilio inbound webhook (HMAC-SHA1 X-Twilio-Signature, Doppler TWILIO_AUTH_TOKEN, fail-closed).
//   Fixture-tested with zero live outbound SMS sends; returns at most one non-marketing confirmation payload.
// - Exact STOP/opt-out keywords + free-text revocation classifier; free-text items are queued for 24h owner
//   review and treated as IMMEDIATELY revoked in F7 consent_ledger and internal_dnc (fail-closed).
// - Internal DNC list checkable by F10 before every outbound contact (no raw PII stored or returned).
// - Contractor propagation + acknowledgement log with 10-business-day legal deadline (TCPA 47 CFR 64.1200(a)(10)).
// - Authenticated manual/API revoke endpoint; svc-test-owner and reader/member roles remain strictly read-only.
import { isSuppressed, iso, seal, sha256 } from './ledger.js';
import { CONSENT_CHANNELS, appendConsentRecord, subjectIdFor } from './consent-ledger.js';
import { recordAdminActionAudit } from './audit-log.js';

export const STOP_KEYWORDS = Object.freeze([
  'STOP',
  'STOPALL',
  'UNSUBSCRIBE',
  'CANCEL',
  'END',
  'QUIT',
  'REVOKE',
  'OPTOUT',
  'OPT OUT',
  'OPT-OUT',
]);

export const OPT_OUT_CONFIRMATION_TEXT =
  'You have been unsubscribed and will no longer receive messages from GreenPut. No further action is needed.';

export const REVOCATION_DEADLINE_BUSINESS_DAYS = 10;
export const REVIEW_QUEUE_SLA_HOURS = 24;

const STOP_KEYWORD_SET = new Set(STOP_KEYWORDS);
const CHANNEL_SET = new Set(CONSENT_CHANNELS);
const DNC_CHANNEL_SET = new Set(['all', ...CONSENT_CHANNELS]);
const MANUAL_CAPTURE_METHODS = new Set(['api', 'admin', 'web_form', 'voice_manual', 'one_click_unsubscribe']);
const READ_ONLY_ROLES = new Set(['reader', 'member', 'readonly', 'read-only']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const REASON_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;
const SUBJECT_RE = /^[A-Za-z0-9._:-]{1,128}$/;

// Conservative free-text revocation patterns (FCC 2024 revocation by any reasonable means).
const FREE_TEXT_PATTERNS = [
  /\bstop\b/i,
  /\bunsubscribe\b/i,
  /\bopt[\s-]*out\b/i,
  /\bopt\s+me\s+out\b/i,
  /\brevoke\b/i,
  /\bdo\s+not\s+(contact|text|call|message|email)\b/i,
  /\bdon'?t\s+(contact|text|call|message|email)\b/i,
  /\bnever\s+(contact|text|call|message|email)\b/i,
  /\btake\s+me\s+off\b/i,
  /\bremove\s+(me|my\s+number|my\s+email|this\s+number)\b/i,
  /\bno\s+more\s+(texts?|messages?|calls?|emails?)\b/i,
  /\bleave\s+me\s+alone\b/i,
  /\bwrong\s+number\b/i,
  /\bcease\b/i,
  /\bcancel\s+(my\s+)?(texts?|messages?|subscription|consent)\b/i,
];

const PRIVATE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

const TWIML_HEADERS = {
  'content-type': 'application/xml; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

const enc = new TextEncoder();

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: PRIVATE_HEADERS });

function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildTwiml(messageText) {
  if (!messageText) return '<?xml version="1.0" encoding="UTF-8"?><Response/>';
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(messageText)}</Message></Response>`;
}

/** Normalize phone to E.164 (+1XXXXXXXXXX for 10/11-digit US numbers, or +<7-15 digits>). Returns null if invalid. */
export function normalizePhone(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!hasPlus) {
    if (digits.length === 10) return '+1' + digits;
    if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
    return null;
  }
  if (digits.length < 7 || digits.length > 15) return null;
  return '+' + digits;
}

/** Normalize email address (trimmed lowercase). Returns null if invalid. */
export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  if (!norm || norm.length > 254 || !EMAIL_RE.test(norm)) return null;
  return norm;
}

/** Salted SHA-256 hash of a normalized contact identifier for internal_dnc (never logs input). */
export async function hashContact(env, normalizedContact) {
  const norm = String(normalizedContact ?? '').trim().toLowerCase();
  if (!norm) throw new TypeError('hashContact: contact is required');
  const salt = env.DNC_SALT ?? env.SUPPRESSION_SALT ?? env.CONSENT_SUBJECT_SALT ?? 'dl-dnc-v1';
  return await sha256(salt + ':' + norm);
}

/** Constant-time string comparison over UTF-8 bytes. */
export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

/** Compute official Twilio X-Twilio-Signature (HMAC-SHA1 base64 over url + sorted param key/value pairs). */
export async function computeTwilioSignature(authToken, url, params = {}) {
  const keys = Object.keys(params).sort();
  let data = String(url);
  for (const k of keys) {
    data += k + String(params[k] ?? '');
  }
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(authToken)),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  const bytes = new Uint8Array(sigBuf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** Fail-closed Twilio webhook HMAC-SHA1 verification. Secret comes only from env.TWILIO_AUTH_TOKEN (Doppler). */
export async function verifyTwilioSignature(env, url, params, signatureHeader) {
  const token = typeof env?.TWILIO_AUTH_TOKEN === 'string' ? env.TWILIO_AUTH_TOKEN.trim() : '';
  if (!token) return { ok: false, status: 503, error: 'twilio-unconfigured' };
  const sig = typeof signatureHeader === 'string' ? signatureHeader.trim() : '';
  if (!sig) return { ok: false, status: 401, error: 'missing-signature' };
  const expected = await computeTwilioSignature(token, url, params);
  if (!timingSafeEqualStr(expected, sig)) return { ok: false, status: 401, error: 'invalid-signature' };
  return { ok: true };
}

/** Classify inbound SMS text into keyword_opt_out, free_text_opt_out, or not_opt_out. */
export function classifyInboundSms(body) {
  if (typeof body !== 'string') return { classification: 'not_opt_out', matchedKeyword: null };
  const cleaned = body.trim().replace(/\s+/g, ' ');
  if (!cleaned) return { classification: 'not_opt_out', matchedKeyword: null };

  // Strip surrounding/trailing punctuation for exact keyword detection (e.g. "STOP.", "Opt out!").
  const stripped = cleaned.replace(/^[\s"'.,!?;:()\-]+|[\s"'.,!?;:()\-]+$/g, '').toUpperCase();
  if (STOP_KEYWORD_SET.has(stripped)) {
    return { classification: 'keyword_opt_out', matchedKeyword: stripped };
  }

  for (const re of FREE_TEXT_PATTERNS) {
    if (re.test(cleaned)) {
      return { classification: 'free_text_opt_out', matchedKeyword: null };
    }
  }

  return { classification: 'not_opt_out', matchedKeyword: null };
}

/** Add N business days (skipping Saturday and Sunday in UTC) and return UTC ISO-8601 timestamp. */
export function addBusinessDays(nowMs, businessDays = REVOCATION_DEADLINE_BUSINESS_DAYS) {
  const d = new Date(nowMs);
  let remaining = Math.max(0, Math.floor(businessDays));
  while (remaining > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) remaining--;
  }
  return d.toISOString();
}

/** Check read-only actor guard (svc-test-owner / reader / member) and OPT_OUT_API_SECRET bearer auth. */
async function authorizeMutation(request, env, body) {
  const roleHeader = (
    request.headers.get('x-owner-role') ??
    request.headers.get('x-actor-role') ??
    (typeof body?.actorRole === 'string' ? body.actorRole : '')
  ).trim().toLowerCase();

  const actorRaw = (
    request.headers.get('x-owner-email') ??
    request.headers.get('x-actor') ??
    (typeof body?.actor === 'string' ? body.actor : '')
  ).trim().toLowerCase();

  if (READ_ONLY_ROLES.has(roleHeader)) {
    return { ok: false, status: 403, error: 'read-only-actor' };
  }
  if (actorRaw && (actorRaw === 'svc-test-owner' || actorRaw.startsWith('svc-test-'))) {
    return { ok: false, status: 403, error: 'read-only-actor' };
  }

  const secret = typeof env?.OPT_OUT_API_SECRET === 'string' ? env.OPT_OUT_API_SECRET.trim() : '';
  if (!secret) {
    return { ok: false, status: 503, error: 'opt-out-api-unconfigured' };
  }

  const authHeader = request.headers.get('authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const altHeader = (request.headers.get('x-opt-out-secret') ?? '').trim();
  const provided = bearer || altHeader;
  if (!provided) return { ok: false, status: 401, error: 'unauthorized' };

  const wantHash = await sha256('opt-out-api:' + secret);
  const gotHash = await sha256('opt-out-api:' + provided);
  if (!timingSafeEqualStr(wantHash, gotHash)) {
    return { ok: false, status: 401, error: 'unauthorized' };
  }

  return { ok: true, actor: actorRaw || 'owner-api' };
}

/** Upsert normalized phone and/or email into internal_dnc for specified channels (or 'all'). */
export async function addInternalDnc(
  env,
  { phone = null, email = null, subjectId, channels = ['all'], reason = 'opt_out', source = null, ledgerEventId = null },
  now = Date.now(),
) {
  const ts = iso(now);
  const normPhone = phone ? normalizePhone(phone) : null;
  const normEmail = email ? normalizeEmail(email) : null;
  const dncChannels =
    Array.isArray(channels) && channels.length >= CONSENT_CHANNELS.length
      ? ['all']
      : (Array.isArray(channels) ? channels : [channels]).filter((c) => DNC_CHANNEL_SET.has(c));
  const targetChannels = dncChannels.length > 0 ? [...new Set(dncChannels)] : ['all'];

  const entries = [];
  if (normPhone) entries.push({ type: 'phone', value: normPhone });
  if (normEmail) entries.push({ type: 'email', value: normEmail });

  let recorded = 0;
  for (const entry of entries) {
    const contactHash = await hashContact(env, entry.value);
    const sub = subjectId || (await subjectIdFor(env, entry.value));
    for (const ch of targetChannels) {
      await env.DB.prepare(
        `INSERT INTO internal_dnc (
          contact_hash, contact_type, subject_id, channel, reason, source, ledger_event_id, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(contact_hash, contact_type, channel) DO UPDATE SET
          active = 1,
          reason = excluded.reason,
          source = COALESCE(excluded.source, internal_dnc.source),
          ledger_event_id = COALESCE(excluded.ledger_event_id, internal_dnc.ledger_event_id),
          updated_at = excluded.updated_at`,
      ).bind(contactHash, entry.type, sub, ch, reason, source, ledgerEventId, ts, ts).run();
      recorded++;
    }
  }
  return recorded;
}

/**
 * F10 pre-contact DNC gate check. Returns { ok: true, blocked, channel, matches } with zero raw PII.
 * Checks internal_dnc by normalized phone, normalized email, and/or subjectId, plus legacy email suppressions.
 */
export async function checkInternalDnc(env, query) {
  if (!query || typeof query !== 'object') return { status: 400, body: { error: 'invalid-query' } };
  const rawPhone = typeof query.phone === 'string' && query.phone.trim() ? query.phone.trim() : null;
  const rawEmail = typeof query.email === 'string' && query.email.trim() ? query.email.trim() : null;
  const subjectId = typeof query.subjectId === 'string' && query.subjectId.trim() ? query.subjectId.trim() : null;

  if (!rawPhone && !rawEmail && !subjectId) {
    return { status: 400, body: { error: 'contact-required' } };
  }

  const normPhone = rawPhone ? normalizePhone(rawPhone) : null;
  if (rawPhone && !normPhone) return { status: 400, body: { error: 'invalid-phone' } };

  const normEmail = rawEmail ? normalizeEmail(rawEmail) : null;
  if (rawEmail && !normEmail) return { status: 400, body: { error: 'invalid-email' } };

  if (subjectId && !SUBJECT_RE.test(subjectId)) {
    return { status: 400, body: { error: 'invalid-subject-id' } };
  }

  const channel = query.channel == null || query.channel === '' ? 'all' : String(query.channel).trim().toLowerCase();
  if (!DNC_CHANNEL_SET.has(channel)) return { status: 400, body: { error: 'invalid-channel' } };

  const matches = [];
  const seenKeys = new Set();

  const pushMatch = (m) => {
    const k = `${m.contactType}:${m.channel}:${m.reason}`;
    if (seenKeys.has(k)) return;
    seenKeys.add(k);
    matches.push(m);
  };

  const queryByContact = async (contactType, normalizedValue) => {
    const h = await hashContact(env, normalizedValue);
    const sql =
      channel === 'all'
        ? 'SELECT contact_type, channel, reason, ledger_event_id, created_at FROM internal_dnc WHERE contact_hash = ? AND contact_type = ? AND active = 1'
        : "SELECT contact_type, channel, reason, ledger_event_id, created_at FROM internal_dnc WHERE contact_hash = ? AND contact_type = ? AND active = 1 AND channel IN ('all', ?)";
    const args = channel === 'all' ? [h, contactType] : [h, contactType, channel];
    const { results } = await env.DB.prepare(sql).bind(...args).all();
    for (const r of results ?? []) {
      pushMatch({
        contactType: r.contact_type,
        channel: r.channel,
        reason: r.reason,
        ledgerEventId: r.ledger_event_id ?? null,
        createdAt: r.created_at,
      });
    }
  };

  if (normPhone) await queryByContact('phone', normPhone);
  if (normEmail) {
    await queryByContact('email', normEmail);
    if ((channel === 'all' || channel === 'email') && (await isSuppressed(env, normEmail))) {
      pushMatch({
        contactType: 'email',
        channel: 'email',
        reason: 'email_suppression',
        ledgerEventId: null,
        createdAt: null,
      });
    }
  }
  if (subjectId) {
    const sql =
      channel === 'all'
        ? 'SELECT contact_type, channel, reason, ledger_event_id, created_at FROM internal_dnc WHERE subject_id = ? AND active = 1'
        : "SELECT contact_type, channel, reason, ledger_event_id, created_at FROM internal_dnc WHERE subject_id = ? AND active = 1 AND channel IN ('all', ?)";
    const args = channel === 'all' ? [subjectId] : [subjectId, channel];
    const { results } = await env.DB.prepare(sql).bind(...args).all();
    for (const r of results ?? []) {
      pushMatch({
        contactType: r.contact_type,
        channel: r.channel,
        reason: r.reason,
        ledgerEventId: r.ledger_event_id ?? null,
        createdAt: r.created_at,
      });
    }
  }

  return {
    status: 200,
    body: {
      ok: true,
      blocked: matches.length > 0,
      channel,
      matches,
    },
  };
}

/** Find matching leads (by normalized phone or email) and every contractor that received them. */
async function findLeadContractors(env, { phone = null, email = null, leadIds = [], contractorIds = [] }) {
  const matchedLeads = new Map(); // leadId -> { id, tenant_id, email, phone }

  if (phone) {
    const { results } = await env.DB.prepare('SELECT id, tenant_id, email, phone FROM leads WHERE phone = ?').bind(phone).all();
    for (const r of results ?? []) matchedLeads.set(r.id, r);
  }
  if (email) {
    const { results } = await env.DB.prepare('SELECT id, tenant_id, email, phone FROM leads WHERE lower(email) = ?').bind(email).all();
    for (const r of results ?? []) matchedLeads.set(r.id, r);
  }
  for (const lid of leadIds) {
    if (Number.isInteger(lid) && lid > 0 && !matchedLeads.has(lid)) {
      const r = await env.DB.prepare('SELECT id, tenant_id, email, phone FROM leads WHERE id = ?').bind(lid).first();
      if (r) matchedLeads.set(r.id, r);
    }
  }

  const pairs = new Map(); // `${contractorId}:${leadId ?? 0}` -> { contractorId, leadId, tenantId }
  const leadIdList = [...matchedLeads.keys()];

  for (const leadId of leadIdList) {
    const lead = matchedLeads.get(leadId);
    const { results: bookings } = await env.DB.prepare(
      'SELECT contractor_id, tenant_id FROM bookings WHERE lead_id = ? AND contractor_id IS NOT NULL',
    ).bind(leadId).all();
    for (const b of bookings ?? []) {
      const key = `${b.contractor_id}:${leadId}`;
      pairs.set(key, { contractorId: b.contractor_id, leadId, tenantId: b.tenant_id ?? lead.tenant_id ?? null });
    }

    const { results: events } = await env.DB.prepare(
      "SELECT tenant_id, meta FROM lead_events WHERE lead_id = ? AND type IN ('routed', 'notified') AND meta IS NOT NULL",
    ).bind(leadId).all();
    for (const ev of events ?? []) {
      try {
        if (typeof ev.meta !== 'string' || ev.meta.length > 4096) continue;
        const meta = JSON.parse(ev.meta);
        const cid = Number(meta?.contractorId);
        if (Number.isInteger(cid) && cid > 0) {
          const key = `${cid}:${leadId}`;
          if (!pairs.has(key)) {
            pairs.set(key, { contractorId: cid, leadId, tenantId: ev.tenant_id ?? lead.tenant_id ?? null });
          }
        }
      } catch {
        // ignore malformed meta
      }
    }
  }

  for (const rawCid of contractorIds) {
    const cid = Number(rawCid);
    if (!Number.isInteger(cid) || cid <= 0) continue;
    const contractor = await env.DB.prepare('SELECT id, tenant_id FROM contractors WHERE id = ?').bind(cid).first();
    if (!contractor) continue;
    const key = `${cid}:0`;
    if (!pairs.has(key)) {
      pairs.set(key, { contractorId: cid, leadId: null, tenantId: contractor.tenant_id ?? null });
    }
  }

  return {
    leads: [...matchedLeads.values()],
    targets: [...pairs.values()],
  };
}

/** Propagate revocation to every contractor that received a matching lead, recording 10-business-day deadline. */
export async function propagateRevocationToContractors(
  env,
  { revocationId, subjectId, phone = null, email = null, channels = CONSENT_CHANNELS, ledgerEventId = null, leadIds = [], contractorIds = [] },
  now = Date.now(),
) {
  const createdAt = iso(now);
  const deadlineAt = addBusinessDays(now, REVOCATION_DEADLINE_BUSINESS_DAYS);
  const channelLabel = Array.isArray(channels) && channels.length >= CONSENT_CHANNELS.length ? 'all' : (channels[0] ?? 'all');

  const { leads, targets } = await findLeadContractors(env, { phone, email, leadIds, contractorIds });
  const propagations = [];

  for (const t of targets) {
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO revocation_propagations (
        revocation_id, subject_id, lead_id, tenant_id, contractor_id,
        channel, delivery_method, status, deadline_at, notified_at, ledger_event_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'portal_flag', 'notified', ?, ?, ?, ?)`,
    ).bind(
      revocationId,
      subjectId,
      t.leadId,
      t.tenantId,
      t.contractorId,
      channelLabel,
      deadlineAt,
      createdAt,
      ledgerEventId,
      createdAt,
    ).run();

    const id = res?.meta?.last_row_id ?? null;
    if (res?.meta?.changes > 0 && t.leadId) {
      await env.DB.prepare(
        "INSERT INTO lead_events (lead_id, tenant_id, type, at, meta) VALUES (?, ?, 'revocation_propagated', ?, ?)",
      ).bind(
        t.leadId,
        t.tenantId,
        createdAt,
        JSON.stringify({ contractorId: t.contractorId, revocationId, channel: channelLabel }),
      ).run();
    }

    propagations.push({
      id,
      revocationId,
      contractorId: t.contractorId,
      leadId: t.leadId,
      tenantId: t.tenantId,
      channel: channelLabel,
      deliveryMethod: 'portal_flag',
      status: 'notified',
      deadlineAt,
      notifiedAt: createdAt,
    });
  }

  return { leadCount: leads.length, propagations, deadlineAt };
}

/**
 * Core revocation orchestrator for manual (voice/owner), web form, email, or API revocation.
 * Immediately writes F7 consent_ledger revoke event(s), updates internal_dnc, and propagates to contractors.
 */
export async function revokeConsent(env, body, now = Date.now()) {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };

  const rawPhone = typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim() : null;
  const rawEmail = typeof body.email === 'string' && body.email.trim() ? body.email.trim() : null;
  const rawSubject = typeof body.subjectId === 'string' && body.subjectId.trim() ? body.subjectId.trim() : null;

  if (!rawPhone && !rawEmail && !rawSubject) {
    return { status: 400, body: { error: 'contact-or-subject-required' } };
  }

  const normPhone = rawPhone ? normalizePhone(rawPhone) : null;
  if (rawPhone && !normPhone) return { status: 400, body: { error: 'invalid-phone' } };

  const normEmail = rawEmail ? normalizeEmail(rawEmail) : null;
  if (rawEmail && !normEmail) return { status: 400, body: { error: 'invalid-email' } };

  if (rawSubject && !SUBJECT_RE.test(rawSubject)) {
    return { status: 400, body: { error: 'invalid-subject-id' } };
  }

  const rawChannels = Array.isArray(body.channels)
    ? body.channels
    : body.channel !== undefined
      ? [body.channel]
      : [...CONSENT_CHANNELS];
  const channels = [];
  for (const ch of rawChannels) {
    const c = typeof ch === 'string' ? ch.trim().toLowerCase() : '';
    if (!CHANNEL_SET.has(c)) return { status: 400, body: { error: 'invalid-channel' } };
    if (!channels.includes(c)) channels.push(c);
  }
  if (channels.length === 0) return { status: 400, body: { error: 'invalid-channel' } };

  const captureMethod =
    body.captureMethod == null || body.captureMethod === ''
      ? 'api'
      : String(body.captureMethod).trim().toLowerCase();
  if (!MANUAL_CAPTURE_METHODS.has(captureMethod)) {
    return { status: 400, body: { error: 'invalid-capture-method' } };
  }

  const source = body.source == null || body.source === '' ? null : String(body.source).trim().toLowerCase();
  if (source !== null && !SOURCE_RE.test(source)) return { status: 400, body: { error: 'invalid-source' } };

  const reason =
    body.reason == null || body.reason === '' ? 'manual_revoke' : String(body.reason).trim().toLowerCase();
  if (!REASON_RE.test(reason)) return { status: 400, body: { error: 'invalid-reason' } };

  const sellerId = body.sellerId == null || body.sellerId === '' ? '' : String(body.sellerId).trim();
  const purpose = body.purpose == null || body.purpose === '' ? '*' : String(body.purpose).trim().toLowerCase();

  const primaryContact = normPhone ?? normEmail;
  const subjectId = rawSubject ?? (await subjectIdFor(env, primaryContact));

  const ledgerRes = await appendConsentRecord(
    env,
    {
      subjectId,
      channels,
      purpose,
      sellerId,
      eventType: 'revoke',
      captureMethod,
      reason,
      source,
      contact: primaryContact ?? undefined,
      ip: typeof body.ip === 'string' ? body.ip : undefined,
      userAgent: typeof body.userAgent === 'string' ? body.userAgent : undefined,
      pageUrl: typeof body.pageUrl === 'string' ? body.pageUrl : undefined,
    },
    now,
  );
  if (ledgerRes.status !== 201) return ledgerRes;

  const ledgerEventIds = ledgerRes.body.recordIds ?? [ledgerRes.body.id];
  const primaryLedgerId = ledgerEventIds[0] ?? null;

  // If both phone and email were supplied (or linked via leads), ensure both are on internal_dnc.
  const leadIds = Array.isArray(body.leadIds) ? body.leadIds.map(Number).filter(Number.isInteger) : [];
  const contractorIds = Array.isArray(body.contractorIds) ? body.contractorIds.map(Number).filter(Number.isInteger) : [];
  const revocationId = 'rev_' + (await sha256(`${subjectId}:${now}:${primaryLedgerId ?? 0}`)).slice(0, 24);

  const { leads } = await findLeadContractors(env, { phone: normPhone, email: normEmail, leadIds, contractorIds });
  const { propagations, deadlineAt } = await propagateRevocationToContractors(
    env,
    { revocationId, subjectId, phone: normPhone, email: normEmail, channels, ledgerEventId: primaryLedgerId, leadIds, contractorIds },
    now,
  );

  // Also add any linked lead email/phone to internal_dnc so all channels for the consumer are blocked.
  const linkedEmails = new Set(normEmail ? [normEmail] : []);
  const linkedPhones = new Set(normPhone ? [normPhone] : []);
  for (const l of leads) {
    const le = normalizeEmail(l.email);
    if (le) linkedEmails.add(le);
    const lp = normalizePhone(l.phone);
    if (lp) linkedPhones.add(lp);
  }

  let dncRecorded = 0;
  for (const p of linkedPhones) {
    dncRecorded += await addInternalDnc(env, { phone: p, subjectId, channels, reason, source, ledgerEventId: primaryLedgerId }, now);
  }
  for (const e of linkedEmails) {
    dncRecorded += await addInternalDnc(env, { email: e, subjectId, channels, reason, source, ledgerEventId: primaryLedgerId }, now);
  }

  return {
    status: 201,
    body: {
      ok: true,
      revocationId,
      subjectId,
      channels,
      ledgerEventIds,
      dncRecorded,
      propagations,
      deadlineAt,
      recordedAt: iso(now),
    },
  };
}

/**
 * Verified Twilio inbound SMS webhook handler (POST /opt-out/twilio/inbound).
 * - Validates X-Twilio-Signature (HMAC-SHA1) using env.TWILIO_AUTH_TOKEN from Doppler; fails closed.
 * - Never sends live outbound SMS; returns at most one non-marketing confirmation payload (JSON or TwiML).
 * - Deduplicates by MessageSid so retries never double-write or issue a second confirmation.
 */
export async function handleTwilioInboundWebhook(request, env, now = Date.now()) {
  const rawBody = await request.text();
  const form = new URLSearchParams(rawBody);
  const params = {};
  for (const [k, v] of form.entries()) params[k] = v;

  const verifyUrl =
    typeof env?.TWILIO_WEBHOOK_URL === 'string' && env.TWILIO_WEBHOOK_URL.trim()
      ? env.TWILIO_WEBHOOK_URL.trim()
      : request.url;

  const sigCheck = await verifyTwilioSignature(env, verifyUrl, params, request.headers.get('x-twilio-signature') ?? '');
  if (!sigCheck.ok) {
    return reply({ error: sigCheck.error }, sigCheck.status);
  }

  const fromPhone = normalizePhone(params.From ?? '');
  if (!fromPhone) return reply({ error: 'invalid-from-phone' }, 400);

  const smsBody = typeof params.Body === 'string' ? params.Body : '';
  const messageSid =
    typeof params.MessageSid === 'string' && params.MessageSid.trim()
      ? params.MessageSid.trim().slice(0, 64)
      : 'sid_' + (await sha256(`${fromPhone}:${smsBody}:${now}`)).slice(0, 28);

  const url = new URL(request.url);
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  const wantsTwiml =
    url.searchParams.get('format') === 'twiml' ||
    (accept.includes('application/xml') || accept.includes('text/xml')) && !accept.includes('application/json');

  // Idempotency check: duplicate MessageSid never creates a second ledger entry or sends a second confirmation.
  const existing = await env.DB.prepare(
    'SELECT message_sid, subject_id, classification, confirmation_sent, ledger_event_id, received_at FROM twilio_inbound_events WHERE message_sid = ?',
  ).bind(messageSid).first();

  if (existing) {
    if (wantsTwiml) return new Response(buildTwiml(null), { status: 200, headers: TWIML_HEADERS });
    return reply({
      ok: true,
      duplicate: true,
      messageSid: existing.message_sid,
      subjectId: existing.subject_id,
      classification: existing.classification,
      revoked: existing.classification !== 'not_opt_out',
      confirmationSent: false,
      confirmationText: null,
      twiml: buildTwiml(null),
      ledgerEventId: existing.ledger_event_id ?? null,
    });
  }

  const subjectId = await subjectIdFor(env, fromPhone);
  const { classification, matchedKeyword } = classifyInboundSms(smsBody);
  const receivedAt = iso(now);

  if (classification === 'not_opt_out') {
    await env.DB.prepare(
      'INSERT INTO twilio_inbound_events (message_sid, subject_id, classification, confirmation_sent, ledger_event_id, received_at) VALUES (?, ?, ?, 0, NULL, ?)',
    ).bind(messageSid, subjectId, classification, receivedAt).run();

    if (wantsTwiml) return new Response(buildTwiml(null), { status: 200, headers: TWIML_HEADERS });
    return reply({
      ok: true,
      duplicate: false,
      messageSid,
      subjectId,
      classification,
      revoked: false,
      queuedForReview: false,
      confirmationSent: false,
      confirmationText: null,
      twiml: buildTwiml(null),
    });
  }

  // Both keyword_opt_out and free_text_opt_out are IMMEDIATELY revoked (fail-closed).
  const reason = classification === 'keyword_opt_out' ? 'sms_stop_keyword' : 'sms_free_text_pending_review';
  const ledgerRes = await appendConsentRecord(
    env,
    {
      subjectId,
      channels: CONSENT_CHANNELS,
      purpose: '*',
      sellerId: '',
      eventType: 'revoke',
      captureMethod: 'sms_inbound',
      reason,
      contact: fromPhone,
    },
    now,
  );
  if (ledgerRes.status !== 201) return reply(ledgerRes.body, ledgerRes.status);

  const ledgerEventIds = ledgerRes.body.recordIds ?? [ledgerRes.body.id];
  const primaryLedgerId = ledgerEventIds[0] ?? null;
  const revocationId = 'rev_' + (await sha256(`twilio:${messageSid}`)).slice(0, 24);

  const { leads } = await findLeadContractors(env, { phone: fromPhone });
  const { propagations, deadlineAt } = await propagateRevocationToContractors(
    env,
    { revocationId, subjectId, phone: fromPhone, channels: CONSENT_CHANNELS, ledgerEventId: primaryLedgerId },
    now,
  );

  // Add phone + any linked lead emails to internal_dnc immediately.
  await addInternalDnc(env, { phone: fromPhone, subjectId, channels: CONSENT_CHANNELS, reason, ledgerEventId: primaryLedgerId }, now);
  for (const l of leads) {
    const le = normalizeEmail(l.email);
    if (le) {
      await addInternalDnc(env, { email: le, subjectId, channels: CONSENT_CHANNELS, reason, ledgerEventId: primaryLedgerId }, now);
    }
  }

  let reviewQueueId = null;
  let reviewDueAt = null;
  if (classification === 'free_text_opt_out') {
    reviewDueAt = iso(now + REVIEW_QUEUE_SLA_HOURS * 3600 * 1000);
    const contactHash = await hashContact(env, fromPhone);
    const excerptEnc = await seal(env, smsBody.slice(0, 500));
    const qRes = await env.DB.prepare(
      `INSERT INTO opt_out_review_queue (
        subject_id, contact_hash, contact_type, channel, message_sid,
        message_excerpt_enc, classification, status, due_at, ledger_event_id, created_at
      ) VALUES (?, ?, 'phone', 'sms', ?, ?, ?, 'pending', ?, ?, ?)`,
    ).bind(
      subjectId,
      contactHash,
      messageSid,
      excerptEnc,
      classification,
      reviewDueAt,
      primaryLedgerId,
      receivedAt,
    ).run();
    reviewQueueId = qRes?.meta?.last_row_id ?? null;
  }

  await env.DB.prepare(
    'INSERT INTO twilio_inbound_events (message_sid, subject_id, classification, confirmation_sent, ledger_event_id, received_at) VALUES (?, ?, ?, 1, ?, ?)',
  ).bind(messageSid, subjectId, classification, primaryLedgerId, receivedAt).run();

  const twiml = buildTwiml(OPT_OUT_CONFIRMATION_TEXT);
  if (wantsTwiml) {
    return new Response(twiml, { status: 200, headers: TWIML_HEADERS });
  }

  return reply({
    ok: true,
    duplicate: false,
    messageSid,
    revocationId,
    subjectId,
    classification,
    matchedKeyword,
    revoked: true,
    queuedForReview: classification === 'free_text_opt_out',
    reviewQueueId,
    reviewDueAt,
    ledgerEventIds,
    propagations,
    deadlineAt,
    confirmationSent: true,
    confirmationText: OPT_OUT_CONFIRMATION_TEXT,
    twiml,
  });
}

/** List free-text opt-out review queue items (never returns raw PII or plaintext messages). */
export async function listReviewQueue(env, query = {}, now = Date.now()) {
  const status = query.status ? String(query.status).trim().toLowerCase() : 'pending';
  if (!['pending', 'confirmed_opt_out', 'false_positive', 'all'].includes(status)) {
    return { status: 400, body: { error: 'invalid-status' } };
  }
  const rawLimit = Number(query.limit ?? 50);
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50;

  const sql =
    status === 'all'
      ? 'SELECT id, subject_id, contact_type, channel, message_sid, classification, status, due_at, ledger_event_id, reviewed_at, reviewed_by, review_note, created_at FROM opt_out_review_queue ORDER BY id ASC LIMIT ?'
      : 'SELECT id, subject_id, contact_type, channel, message_sid, classification, status, due_at, ledger_event_id, reviewed_at, reviewed_by, review_note, created_at FROM opt_out_review_queue WHERE status = ? ORDER BY due_at ASC, id ASC LIMIT ?';
  const args = status === 'all' ? [limit] : [status, limit];
  const { results } = await env.DB.prepare(sql).bind(...args).all();

  const items = (results ?? []).map((r) => ({
    id: r.id,
    subjectId: r.subject_id,
    contactType: r.contact_type,
    channel: r.channel,
    messageSid: r.message_sid,
    classification: r.classification,
    status: r.status,
    dueAt: r.due_at,
    overdue: r.status === 'pending' && Date.parse(r.due_at) < now,
    ledgerEventId: r.ledger_event_id,
    reviewedAt: r.reviewed_at,
    reviewedBy: r.reviewed_by,
    reviewNote: r.review_note,
    createdAt: r.created_at,
  }));

  return { status: 200, body: { ok: true, items } };
}

/** Resolve a pending review queue item (confirmed_opt_out or false_positive). */
export async function resolveReviewQueueItem(env, id, body, actor = 'owner-api', now = Date.now()) {
  const itemId = Number(id);
  if (!Number.isInteger(itemId) || itemId <= 0) return { status: 400, body: { error: 'invalid-id' } };
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };
  const decision = typeof body.decision === 'string' ? body.decision.trim().toLowerCase() : '';
  if (decision !== 'confirmed_opt_out' && decision !== 'false_positive') {
    return { status: 400, body: { error: 'invalid-decision' } };
  }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : null;

  const existing = await env.DB.prepare(
    'SELECT id, subject_id, status, due_at, ledger_event_id FROM opt_out_review_queue WHERE id = ?',
  ).bind(itemId).first();
  if (!existing) return { status: 404, body: { error: 'not-found' } };

  const reviewedAt = iso(now);
  await env.DB.prepare(
    'UPDATE opt_out_review_queue SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE id = ?',
  ).bind(decision, reviewedAt, String(actor).slice(0, 128), note, itemId).run();
  await recordAdminActionAudit(env, {
    eventAction: 'review_queue_resolved',
    subjectId: existing.subject_id,
    actorType: 'admin',
    actorId: String(actor).slice(0, 128),
    channel: 'sms',
    consentRecordId: existing.ledger_event_id ?? null,
    details: { reviewQueueId: itemId, decision },
  }, now);

  return {
    status: 200,
    body: {
      ok: true,
      id: itemId,
      subjectId: existing.subject_id,
      status: decision,
      reviewedAt,
      reviewedBy: actor,
      reviewNote: note,
    },
  };
}

/** List contractor revocation propagations with optional filters. */
export async function listPropagations(env, query = {}, now = Date.now()) {
  const clauses = [];
  const args = [];
  if (query.contractorId != null && query.contractorId !== '') {
    const cid = Number(query.contractorId);
    if (!Number.isInteger(cid) || cid <= 0) return { status: 400, body: { error: 'invalid-contractor-id' } };
    clauses.push('contractor_id = ?');
    args.push(cid);
  }
  if (query.status != null && query.status !== '' && query.status !== 'all') {
    const st = String(query.status).trim().toLowerCase();
    if (!['pending', 'notified', 'acknowledged', 'failed'].includes(st)) {
      return { status: 400, body: { error: 'invalid-status' } };
    }
    clauses.push('status = ?');
    args.push(st);
  }
  if (query.subjectId != null && query.subjectId !== '') {
    const s = String(query.subjectId).trim();
    if (!SUBJECT_RE.test(s)) return { status: 400, body: { error: 'invalid-subject-id' } };
    clauses.push('subject_id = ?');
    args.push(s);
  }

  const rawLimit = Number(query.limit ?? 100);
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 100;
  args.push(limit);

  const where = clauses.length > 0 ? 'WHERE ' + clauses.join(' AND ') : '';
  const { results } = await env.DB.prepare(
    `SELECT id, revocation_id, subject_id, lead_id, tenant_id, contractor_id,
            channel, delivery_method, status, deadline_at, notified_at,
            acknowledged_at, ack_by, ack_note, ledger_event_id, created_at
     FROM revocation_propagations ${where}
     ORDER BY id ASC LIMIT ?`,
  ).bind(...args).all();

  const propagations = (results ?? []).map((r) => ({
    id: r.id,
    revocationId: r.revocation_id,
    subjectId: r.subject_id,
    leadId: r.lead_id,
    tenantId: r.tenant_id,
    contractorId: r.contractor_id,
    channel: r.channel,
    deliveryMethod: r.delivery_method,
    status: r.status,
    deadlineAt: r.deadline_at,
    overdue: r.status !== 'acknowledged' && Date.parse(r.deadline_at) < now,
    notifiedAt: r.notified_at,
    acknowledgedAt: r.acknowledged_at,
    ackBy: r.ack_by,
    ackNote: r.ack_note,
    ledgerEventId: r.ledger_event_id,
    createdAt: r.created_at,
  }));

  return { status: 200, body: { ok: true, propagations } };
}

/** Log a contractor's acknowledgement of a revocation propagation (idempotent). */
export async function acknowledgePropagation(env, id, body = {}, actor = 'contractor', now = Date.now()) {
  const propId = Number(id);
  if (!Number.isInteger(propId) || propId <= 0) return { status: 400, body: { error: 'invalid-id' } };

  const existing = await env.DB.prepare(
    'SELECT id, revocation_id, contractor_id, lead_id, tenant_id, status, acknowledged_at, ack_by, ack_note FROM revocation_propagations WHERE id = ?',
  ).bind(propId).first();
  if (!existing) return { status: 404, body: { error: 'not-found' } };

  if (existing.status === 'acknowledged') {
    return {
      status: 200,
      body: {
        ok: true,
        alreadyAcknowledged: true,
        id: existing.id,
        revocationId: existing.revocation_id,
        contractorId: existing.contractor_id,
        status: 'acknowledged',
        acknowledgedAt: existing.acknowledged_at,
        ackBy: existing.ack_by,
        ackNote: existing.ack_note,
      },
    };
  }

  const ackBy =
    typeof body?.ackBy === 'string' && body.ackBy.trim()
      ? body.ackBy.trim().slice(0, 128)
      : String(actor).slice(0, 128);
  const ackNote = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : null;
  const acknowledgedAt = iso(now);

  await env.DB.prepare(
    "UPDATE revocation_propagations SET status = 'acknowledged', acknowledged_at = ?, ack_by = ?, ack_note = ? WHERE id = ?",
  ).bind(acknowledgedAt, ackBy, ackNote, propId).run();

  if (existing.lead_id) {
    await env.DB.prepare(
      "INSERT INTO lead_events (lead_id, tenant_id, type, at, meta) VALUES (?, ?, 'revocation_acknowledged', ?, ?)",
    ).bind(
      existing.lead_id,
      existing.tenant_id,
      acknowledgedAt,
      JSON.stringify({ contractorId: existing.contractor_id, revocationId: existing.revocation_id, propagationId: propId }),
    ).run();
  }

  return {
    status: 200,
    body: {
      ok: true,
      alreadyAcknowledged: false,
      id: existing.id,
      revocationId: existing.revocation_id,
      contractorId: existing.contractor_id,
      status: 'acknowledged',
      acknowledgedAt,
      ackBy,
      ackNote,
    },
  };
}

/** Service-binding router for /opt-out/* inside dl-leads. */
export async function handleOptOutRoute(request, env, url) {
  const path = url.pathname;
  const method = request.method;

  if (path === '/opt-out/twilio/inbound' && method === 'POST') {
    return await handleTwilioInboundWebhook(request, env);
  }

  if (path === '/opt-out/dnc/check' && method === 'POST') {
    const r = await checkInternalDnc(env, await request.json().catch(() => null));
    return reply(r.body, r.status);
  }

  if (path === '/opt-out/dnc/check' && (method === 'GET' || method === 'HEAD')) {
    const r = await checkInternalDnc(env, {
      phone: url.searchParams.get('phone') ?? '',
      email: url.searchParams.get('email') ?? '',
      subjectId: url.searchParams.get('subjectId') ?? '',
      channel: url.searchParams.get('channel') ?? 'all',
    });
    return method === 'HEAD' ? new Response(null, { status: r.status, headers: PRIVATE_HEADERS }) : reply(r.body, r.status);
  }

  if (path === '/opt-out/revoke' && method === 'POST') {
    const body = await request.json().catch(() => null);
    const auth = await authorizeMutation(request, env, body);
    if (!auth.ok) return reply({ error: auth.error }, auth.status);
    const r = await revokeConsent(env, body);
    return reply(r.body, r.status);
  }

  if (path === '/opt-out/review-queue' && (method === 'GET' || method === 'HEAD')) {
    const r = await listReviewQueue(env, {
      status: url.searchParams.get('status') ?? 'pending',
      limit: url.searchParams.get('limit') ?? undefined,
    });
    return method === 'HEAD' ? new Response(null, { status: r.status, headers: PRIVATE_HEADERS }) : reply(r.body, r.status);
  }

  const rqMatch = path.match(/^\/opt-out\/review-queue\/(\d+)\/resolve$/);
  if (rqMatch && method === 'POST') {
    const body = await request.json().catch(() => null);
    const auth = await authorizeMutation(request, env, body);
    if (!auth.ok) return reply({ error: auth.error }, auth.status);
    const r = await resolveReviewQueueItem(env, Number(rqMatch[1]), body, auth.actor);
    return reply(r.body, r.status);
  }

  if (path === '/opt-out/propagations' && (method === 'GET' || method === 'HEAD')) {
    const r = await listPropagations(env, {
      contractorId: url.searchParams.get('contractorId') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      subjectId: url.searchParams.get('subjectId') ?? undefined,
      limit: url.searchParams.get('limit') ?? undefined,
    });
    return method === 'HEAD' ? new Response(null, { status: r.status, headers: PRIVATE_HEADERS }) : reply(r.body, r.status);
  }

  const ackMatch = path.match(/^\/opt-out\/propagations\/(\d+)\/ack$/);
  if (ackMatch && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const auth = await authorizeMutation(request, env, body);
    if (!auth.ok) return reply({ error: auth.error }, auth.status);
    const r = await acknowledgePropagation(env, Number(ackMatch[1]), body, auth.actor);
    return reply(r.body, r.status);
  }

  return null;
}
