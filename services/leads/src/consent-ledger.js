// T9 (greenput F7): Append-only consent ledger service in dl-leads (migration 0012).
// - Immutable disclosure versions keyed by version_id with SHA-256 content_hash (consent_disclosures).
// - Strictly append-only event log (consent_ledger) with pseudonymous subject_id, per-channel, per-purpose,
//   per-seller rows, and 4-year TCPA retention floor (retention_until, F16).
// - Companion consent_ledger_contacts holds optional AES-256-GCM sealed contact/IP ciphertext so DSAR erasure
//   (F15) can irreversibly purge contact fields while retaining the append-only proof-of-consent stub.
// - No raw PII is ever logged or returned by read endpoints.
import { iso, seal, sha256 } from './ledger.js';
import { recordConsentAudit, recordDsarStepAudit, commitAuditedConsent } from './audit-log.js';

export const CONSENT_CHANNELS = Object.freeze(['call', 'sms', 'email']);
export const CONSENT_EVENT_TYPES = Object.freeze([
  'grant',
  'revoke',
  'expire',
  're-consent',
  'unsubscribe',
  'suppression',
  'bounce',
  'complaint',
  'erasure',
]);
export const CAPTURE_METHODS = Object.freeze([
  'web_form',
  'double_opt_in_code',
  'double_opt_in_link',
  'one_click_unsubscribe',
  'mail_event',
  'api',
  'admin',
  'dsar_erasure',
  'sms_inbound',
  'voice_manual',
]);
export const DEFAULT_RETENTION_DAYS = 1461; // 4 years (TCPA 28 U.S.C. 1658 / F16)

const CHANNEL_SET = new Set(CONSENT_CHANNELS);
const EVENT_SET = new Set(CONSENT_EVENT_TYPES);
const GRANT_EVENTS = new Set(['grant', 're-consent']);
const CAPTURE_SET = new Set(CAPTURE_METHODS);

const SUBJECT_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const VERSION_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const PURPOSE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const SELLER_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const LOCALE_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const REASON_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;

const PRIVATE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: PRIVATE_HEADERS });

function parseIso(v) {
  if (typeof v !== 'string' || !v.trim()) return null;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? null : { ms, iso: new Date(ms).toISOString() };
}

function normalizePageUrl(v) {
  if (v == null || v === '') return { ok: true, value: null };
  if (typeof v !== 'string') return { ok: false };
  const s = v.trim();
  if (s.length > 1000) return { ok: false };
  const low = s.toLowerCase(); if (!low.startsWith('https://') && !low.startsWith('http://') && !s.startsWith('/')) return { ok: false };
  return { ok: true, value: s };
}

/** Deterministic pseudonymous subject ID from a contact identifier (email or E.164 phone). Never logs input. */
export async function subjectIdFor(env, contact) {
  const norm = String(contact ?? '').trim().toLowerCase();
  if (!norm) throw new TypeError('subjectIdFor: contact is required');
  const salt = env.CONSENT_SUBJECT_SALT ?? env.SUPPRESSION_SALT ?? 'dl-subject-v1';
  return 'sub_' + (await sha256(salt + ':' + norm));
}

/** Register an immutable disclosure version. Identical (versionId, text) is idempotent; mismatch returns 409. */
export async function registerDisclosure(env, body, now = Date.now()) {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };
  const versionId = typeof body.versionId === 'string' ? body.versionId.trim() : '';
  if (!VERSION_RE.test(versionId)) return { status: 400, body: { error: 'invalid-version-id' } };
  if (typeof body.text !== 'string' || body.text.trim().length === 0 || body.text.length > 20000) {
    return { status: 400, body: { error: 'invalid-text' } };
  }
  const locale = body.locale == null ? 'en-US' : String(body.locale).trim();
  if (!LOCALE_RE.test(locale)) return { status: 400, body: { error: 'invalid-locale' } };
  const source = body.source == null || body.source === '' ? null : String(body.source).trim();
  if (source !== null && !SOURCE_RE.test(source)) return { status: 400, body: { error: 'invalid-source' } };

  const contentHash = await sha256(body.text);
  const existing = await env.DB.prepare(
    'SELECT version_id, content_hash, text, source, locale, created_at FROM consent_disclosures WHERE version_id = ?',
  ).bind(versionId).first();

  if (existing) {
    if (existing.content_hash !== contentHash) {
      return { status: 409, body: { error: 'disclosure-conflict', versionId } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        created: false,
        disclosure: {
          versionId: existing.version_id,
          contentHash: existing.content_hash,
          text: existing.text,
          source: existing.source,
          locale: existing.locale,
          createdAt: existing.created_at,
        },
      },
    };
  }

  const createdAt = iso(now);
  await env.DB.prepare(
    'INSERT INTO consent_disclosures (version_id, content_hash, text, source, locale, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(versionId, contentHash, body.text, source, locale, createdAt).run();

  return {
    status: 201,
    body: {
      ok: true,
      created: true,
      disclosure: { versionId, contentHash, text: body.text, source, locale, createdAt },
    },
  };
}

/** Fetch an immutable disclosure version by versionId. */
export async function getDisclosure(env, versionId) {
  if (typeof versionId !== 'string' || !VERSION_RE.test(versionId)) {
    return { status: 400, body: { error: 'invalid-version-id' } };
  }
  const row = await env.DB.prepare(
    'SELECT version_id, content_hash, text, source, locale, created_at FROM consent_disclosures WHERE version_id = ?',
  ).bind(versionId).first();
  if (!row) return { status: 404, body: { error: 'not-found' } };
  return {
    status: 200,
    body: {
      ok: true,
      disclosure: {
        versionId: row.version_id,
        contentHash: row.content_hash,
        text: row.text,
        source: row.source,
        locale: row.locale,
        createdAt: row.created_at,
      },
    },
  };
}

/**
 * Append one or more consent ledger records (one row per channel when `channels` is an array).
 * Stores only pseudonymous subject_id and salted ip_hash in consent_ledger; optional contact/IP ciphertext
 * is sealed into consent_ledger_contacts so DSAR erasure can purge contact fields without mutating the ledger.
 */
export async function appendConsentRecord(env, body, now = Date.now()) {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };

  const subjectId = typeof body.subjectId === 'string' ? body.subjectId.trim() : '';
  if (!SUBJECT_RE.test(subjectId)) return { status: 400, body: { error: 'invalid-subject-id' } };

  const rawChannels = Array.isArray(body.channels)
    ? body.channels
    : body.channel !== undefined
      ? [body.channel]
      : [];
  if (rawChannels.length === 0 || rawChannels.length > CONSENT_CHANNELS.length) {
    return { status: 400, body: { error: 'invalid-channel' } };
  }
  const channels = [];
  for (const ch of rawChannels) {
    const c = typeof ch === 'string' ? ch.trim().toLowerCase() : '';
    if (!CHANNEL_SET.has(c)) return { status: 400, body: { error: 'invalid-channel' } };
    if (!channels.includes(c)) channels.push(c);
  }

  const eventType = typeof body.eventType === 'string' ? body.eventType.trim().toLowerCase() : '';
  if (!EVENT_SET.has(eventType)) return { status: 400, body: { error: 'invalid-event-type' } };

  const purpose = typeof body.purpose === 'string' ? body.purpose.trim().toLowerCase() : '';
  const wildcardPurpose = purpose === '*' && !GRANT_EVENTS.has(eventType);
  if (!wildcardPurpose && !PURPOSE_RE.test(purpose)) {
    return { status: 400, body: { error: 'invalid-purpose' } };
  }

  const sellerId = body.sellerId == null || body.sellerId === '' ? '' : String(body.sellerId).trim();
  if (sellerId !== '' && !SELLER_RE.test(sellerId)) {
    return { status: 400, body: { error: 'invalid-seller-id' } };
  }

  const captureMethod = typeof body.captureMethod === 'string' ? body.captureMethod.trim().toLowerCase() : '';
  if (!CAPTURE_SET.has(captureMethod)) return { status: 400, body: { error: 'invalid-capture-method' } };

  const turnstile = body.turnstile == null ? null : String(body.turnstile).trim().toLowerCase();
  if (turnstile !== null && turnstile !== 'pass' && turnstile !== 'fail') {
    return { status: 400, body: { error: 'invalid-turnstile' } };
  }

  const pageCheck = normalizePageUrl(body.pageUrl);
  if (!pageCheck.ok) return { status: 400, body: { error: 'invalid-page-url' } };

  const source = body.source == null || body.source === '' ? null : String(body.source).trim().toLowerCase();
  if (source !== null && !SOURCE_RE.test(source)) return { status: 400, body: { error: 'invalid-source' } };

  const reason = body.reason == null || body.reason === '' ? null : String(body.reason).trim().toLowerCase();
  if (reason !== null && !REASON_RE.test(reason)) return { status: 400, body: { error: 'invalid-reason' } };

  const refEventId = body.refEventId == null ? null : Number(body.refEventId);
  if (refEventId !== null && (!Number.isInteger(refEventId) || refEventId <= 0)) {
    return { status: 400, body: { error: 'invalid-ref-event-id' } };
  }

  let expiresAt = null;
  if (body.expiresAt != null && body.expiresAt !== '') {
    const parsed = parseIso(body.expiresAt);
    if (!parsed) return { status: 400, body: { error: 'invalid-expires-at' } };
    expiresAt = parsed.iso;
  }

  const defaultRetentionMs = now + DEFAULT_RETENTION_DAYS * 86400000;
  let retentionUntil = iso(defaultRetentionMs);
  if (body.retentionUntil != null && body.retentionUntil !== '') {
    const parsed = parseIso(body.retentionUntil);
    if (!parsed || parsed.ms < now) return { status: 400, body: { error: 'invalid-retention-until' } };
    retentionUntil = parsed.iso;
  }

  let disclosureVersionId = null;
  let disclosureContentHash = null;
  if (body.disclosureVersionId != null && body.disclosureVersionId !== '') {
    const vid = String(body.disclosureVersionId).trim();
    if (!VERSION_RE.test(vid)) return { status: 400, body: { error: 'invalid-disclosure-version-id' } };
    const disc = await env.DB.prepare(
      'SELECT version_id, content_hash FROM consent_disclosures WHERE version_id = ?',
    ).bind(vid).first();
    if (!disc) return { status: 422, body: { error: 'unknown-disclosure-version', disclosureVersionId: vid } };
    disclosureVersionId = disc.version_id;
    disclosureContentHash = disc.content_hash;
  } else if (GRANT_EVENTS.has(eventType)) {
    return { status: 400, body: { error: 'disclosure-version-required' } };
  }

  const ipRaw = typeof body.ip === 'string' && body.ip.trim() ? body.ip.trim().slice(0, 64) : null;
  const ipHash = body.ipHash && typeof body.ipHash === 'string'
    ? body.ipHash.slice(0, 128)
    : ipRaw
      ? await sha256((env.IP_SALT ?? 'dl') + ':' + ipRaw)
      : null;
  const userAgent = typeof body.userAgent === 'string' && body.userAgent.trim()
    ? body.userAgent.trim().slice(0, 300)
    : null;
  const contactRaw = typeof body.contact === 'string' && body.contact.trim() ? body.contact.trim().slice(0, 320) : null;

  const recordedAt = iso(now);
  const contactEnc = contactRaw ? await seal(env, contactRaw) : null;
  const ipEnc = ipRaw ? await seal(env, ipRaw) : null;

  const recordIds = [];
  for (const channel of channels) {
    const res = await env.DB.prepare(
      `INSERT INTO consent_ledger (
        subject_id, channel, purpose, seller_id, event_type,
        disclosure_version_id, disclosure_content_hash, page_url,
        recorded_at, expires_at, retention_until, ip_hash, user_agent,
        capture_method, turnstile_result, source, ref_event_id, reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      subjectId, channel, purpose, sellerId, eventType,
      disclosureVersionId, disclosureContentHash, pageCheck.value,
      recordedAt, expiresAt, retentionUntil, ipHash, userAgent,
      captureMethod, turnstile, source, refEventId, reason,
    ).run();
    const id = res?.meta?.last_row_id;
    recordIds.push(id);
    if (id && (contactEnc || ipEnc)) {
      await env.DB.prepare(
        'INSERT INTO consent_ledger_contacts (ledger_id, subject_id, contact_enc, ip_enc, created_at) VALUES (?, ?, ?, ?, ?)',
      ).bind(id, subjectId, contactEnc, ipEnc, recordedAt).run();
    }
    await recordConsentAudit(env, {
      subjectId,
      channel,
      purpose,
      sellerId,
      eventType,
      consentRecordId: id,
      disclosureVersionId,
      captureMethod,
      source,
      reason,
      retentionUntil,
    }, now);
  }

  return {
    status: 201,
    body: {
      ok: true,
      id: recordIds[0],
      recordIds,
      subjectId,
      channels,
      purpose,
      sellerId,
      eventType,
      disclosureVersionId,
      disclosureContentHash,
      recordedAt,
      expiresAt,
      retentionUntil,
    },
  };
}

// The dormant reader-account path appends exactly one seller-scoped email
// withdrawal. The caller supplies the two server-built signup statements;
// all three ledgers and signup are committed together or not at all.
export async function appendReaderWithdrawal(env, subjectId, source, statements, now = Date.now()) {
  if (!/^sub_[a-f0-9]{64}$/.test(subjectId) || !['boxsized','visitnorthwood','warrendugan','warrenmd'].includes(source) ||
      !Array.isArray(statements) || statements.length !== 2 || !Number.isSafeInteger(now)) throw new Error('Invalid reader withdrawal');
  const recordedAt = iso(now), retentionUntil = iso(now + DEFAULT_RETENTION_DAYS * 86400000);
  for (let attempt = 0; attempt < 5; attempt++) {
    const { id } = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS id FROM consent_ledger').first();
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid consent record ID');
    const insert = env.DB.prepare(`INSERT INTO consent_ledger
      (id,subject_id,channel,purpose,seller_id,event_type,recorded_at,retention_until,capture_method,source,reason)
      VALUES (?,?,'email','*',?,'unsubscribe',?,?,'web_form',?,'reader_account_unsubscribe')`)
      .bind(id,subjectId,source,recordedAt,retentionUntil,source);
    try {
      return await commitAuditedConsent(env,{subjectId,channel:'email',purpose:'*',sellerId:source,eventType:'unsubscribe',
        consentRecordId:id,captureMethod:'web_form',source,reason:'reader_account_unsubscribe',retentionUntil},now,[...statements,insert]);
    } catch(error) {
      if (attempt === 4 || !/UNIQUE constraint failed: consent_ledger\.id\b/i.test(error.message)) throw error;
    }
  }
}

/**
 * Derive current consent state for (subjectId, channel, purpose, sellerId) from the append-only ledger.
 * Returns allow/deny plus the justifying record IDs.
 */
export async function checkConsentState(env, query, now = Date.now()) {
  if (!query || typeof query !== 'object') return { status: 400, body: { error: 'invalid-query' } };
  const subjectId = typeof query.subjectId === 'string' ? query.subjectId.trim() : '';
  if (!SUBJECT_RE.test(subjectId)) return { status: 400, body: { error: 'invalid-subject-id' } };
  const channel = typeof query.channel === 'string' ? query.channel.trim().toLowerCase() : '';
  if (!CHANNEL_SET.has(channel)) return { status: 400, body: { error: 'invalid-channel' } };
  const purpose = typeof query.purpose === 'string' ? query.purpose.trim().toLowerCase() : '';
  if (!PURPOSE_RE.test(purpose)) return { status: 400, body: { error: 'invalid-purpose' } };
  const sellerId = query.sellerId == null || query.sellerId === '' ? '' : String(query.sellerId).trim();
  if (sellerId !== '' && !SELLER_RE.test(sellerId)) return { status: 400, body: { error: 'invalid-seller-id' } };

  const { results } = await env.DB.prepare(
    `SELECT id, event_type, purpose, seller_id, disclosure_version_id, disclosure_content_hash,
            recorded_at, expires_at, retention_until, reason
     FROM consent_ledger
     WHERE subject_id = ?
       AND channel = ?
       AND purpose IN (?, '*')
       AND seller_id IN (?, '')
     ORDER BY id ASC`,
  ).bind(subjectId, channel, purpose, sellerId).all();

  let activeGrant = null;
  let denyingEvent = null;

  for (const row of results ?? []) {
    if (GRANT_EVENTS.has(row.event_type)) {
      if (row.purpose === purpose && row.seller_id === sellerId) {
        activeGrant = row;
        denyingEvent = null;
      }
      continue;
    }
    if (row.event_type === 'bounce' && row.reason === 'soft_bounce') {
      continue;
    }
    denyingEvent = row;
  }

  const checkedAt = iso(now);

  if (denyingEvent) {
    const recordIds = activeGrant ? [activeGrant.id, denyingEvent.id] : [denyingEvent.id];
    return {
      status: 200,
      body: {
        allowed: false,
        decision: 'deny',
        reason: denyingEvent.event_type,
        recordIds,
        latestEventId: denyingEvent.id,
        latestEventType: denyingEvent.event_type,
        disclosureVersionId: activeGrant?.disclosure_version_id ?? null,
        disclosureContentHash: activeGrant?.disclosure_content_hash ?? null,
        expiresAt: activeGrant?.expires_at ?? null,
        retentionUntil: denyingEvent.retention_until,
        checkedAt,
      },
    };
  }

  if (!activeGrant) {
    return {
      status: 200,
      body: {
        allowed: false,
        decision: 'deny',
        reason: 'no_consent',
        recordIds: [],
        latestEventId: null,
        latestEventType: null,
        disclosureVersionId: null,
        disclosureContentHash: null,
        expiresAt: null,
        retentionUntil: null,
        checkedAt,
      },
    };
  }

  if (activeGrant.expires_at && Date.parse(activeGrant.expires_at) <= now) {
    return {
      status: 200,
      body: {
        allowed: false,
        decision: 'deny',
        reason: 'expired',
        recordIds: [activeGrant.id],
        latestEventId: activeGrant.id,
        latestEventType: activeGrant.event_type,
        disclosureVersionId: activeGrant.disclosure_version_id,
        disclosureContentHash: activeGrant.disclosure_content_hash,
        expiresAt: activeGrant.expires_at,
        retentionUntil: activeGrant.retention_until,
        checkedAt,
      },
    };
  }

  return {
    status: 200,
    body: {
      allowed: true,
      decision: 'allow',
      reason: activeGrant.event_type,
      recordIds: [activeGrant.id],
      latestEventId: activeGrant.id,
      latestEventType: activeGrant.event_type,
      disclosureVersionId: activeGrant.disclosure_version_id,
      disclosureContentHash: activeGrant.disclosure_content_hash,
      expiresAt: activeGrant.expires_at,
      retentionUntil: activeGrant.retention_until,
      checkedAt,
    },
  };
}

/** Read-only append-only history for a pseudonymous subject (returns zero raw or sealed PII). */
export async function listConsentHistory(env, query) {
  const subjectId = typeof query?.subjectId === 'string' ? query.subjectId.trim() : '';
  if (!SUBJECT_RE.test(subjectId)) return { status: 400, body: { error: 'invalid-subject-id' } };

  const clauses = ['subject_id = ?'];
  const args = [subjectId];

  if (query.channel) {
    const ch = String(query.channel).trim().toLowerCase();
    if (!CHANNEL_SET.has(ch)) return { status: 400, body: { error: 'invalid-channel' } };
    clauses.push('channel = ?');
    args.push(ch);
  }
  if (query.purpose) {
    const p = String(query.purpose).trim().toLowerCase();
    if (p !== '*' && !PURPOSE_RE.test(p)) return { status: 400, body: { error: 'invalid-purpose' } };
    clauses.push('purpose = ?');
    args.push(p);
  }
  if (query.sellerId != null && query.sellerId !== '') {
    const s = String(query.sellerId).trim();
    if (!SELLER_RE.test(s)) return { status: 400, body: { error: 'invalid-seller-id' } };
    clauses.push('seller_id = ?');
    args.push(s);
  }

  const rawLimit = Number(query.limit ?? 100);
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 100;
  args.push(limit);

  const { results } = await env.DB.prepare(
    `SELECT id, subject_id, channel, purpose, seller_id, event_type,
            disclosure_version_id, disclosure_content_hash, page_url,
            recorded_at, expires_at, retention_until, capture_method,
            turnstile_result, source, ref_event_id, reason
     FROM consent_ledger
     WHERE ${clauses.join(' AND ')}
     ORDER BY id ASC
     LIMIT ?`,
  ).bind(...args).all();

  return {
    status: 200,
    body: {
      ok: true,
      subjectId,
      records: (results ?? []).map((r) => ({
        id: r.id,
        subjectId: r.subject_id,
        channel: r.channel,
        purpose: r.purpose,
        sellerId: r.seller_id,
        eventType: r.event_type,
        disclosureVersionId: r.disclosure_version_id,
        disclosureContentHash: r.disclosure_content_hash,
        pageUrl: r.page_url,
        recordedAt: r.recorded_at,
        expiresAt: r.expires_at,
        retentionUntil: r.retention_until,
        captureMethod: r.capture_method,
        turnstile: r.turnstile_result,
        source: r.source,
        refEventId: r.ref_event_id,
        reason: r.reason,
      })),
    },
  };
}

/**
 * DSAR erasure (F15 / F16): irreversibly deletes sealed contact/IP rows from consent_ledger_contacts
 * for subjectId, appends an 'erasure' stub to consent_ledger for every affected channel, and retains
 * the minimal append-only proof-of-consent stubs through retention_until (>= 4 years).
 */
export async function eraseConsentSubject(env, body, now = Date.now()) {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };
  const subjectId = typeof body.subjectId === 'string' ? body.subjectId.trim() : '';
  if (!SUBJECT_RE.test(subjectId)) return { status: 400, body: { error: 'invalid-subject-id' } };
  const reason = body.reason == null || body.reason === '' ? 'dsar_erasure' : String(body.reason).trim().toLowerCase();
  if (!REASON_RE.test(reason)) return { status: 400, body: { error: 'invalid-reason' } };

  const del = await env.DB.prepare('DELETE FROM consent_ledger_contacts WHERE subject_id = ?').bind(subjectId).run();
  const purgedContacts = del?.meta?.changes ?? 0;

  const { results: existing } = await env.DB.prepare(
    'SELECT id, channel, retention_until FROM consent_ledger WHERE subject_id = ? ORDER BY id ASC',
  ).bind(subjectId).all();

  const rows = existing ?? [];
  const retainedStubIds = rows.map((r) => r.id);
  const channels = [...new Set(rows.map((r) => r.channel))];

  let maxRetMs = now + DEFAULT_RETENTION_DAYS * 86400000;
  for (const r of rows) {
    const ms = Date.parse(r.retention_until);
    if (!Number.isNaN(ms) && ms > maxRetMs) maxRetMs = ms;
  }
  const retentionUntil = iso(maxRetMs);
  const recordedAt = iso(now);

  const erasureEventIds = [];
  for (const ch of channels) {
    const ins = await env.DB.prepare(
      `INSERT INTO consent_ledger (
        subject_id, channel, purpose, seller_id, event_type,
        recorded_at, retention_until, capture_method, reason
      ) VALUES (?, ?, '*', '', 'erasure', ?, ?, 'dsar_erasure', ?)`,
    ).bind(subjectId, ch, recordedAt, retentionUntil, reason).run();
    if (ins?.meta?.last_row_id) erasureEventIds.push(ins.meta.last_row_id);
  }

  await recordDsarStepAudit(env, {
    step: 'erasure_completed',
    subjectId,
    actorType: 'system',
    retentionUntil,
    details: { purgedContacts, retainedStubCount: retainedStubIds.length, erasureEventCount: erasureEventIds.length, reason },
  }, now);

  return {
    status: 200,
    body: {
      ok: true,
      subjectId,
      purgedContacts,
      retainedStubIds,
      erasureEventIds,
      retentionUntil,
    },
  };
}

/**
 * Best-effort F21 bridge: records unsubscribe, suppression, bounce, and complaint events in consent_ledger
 * alongside the existing consent_events stand-in. Never throws and never logs PII.
 */
export async function recordF21Event(env, { email, eventType, sellerId = '', reason = null, ipHash = null, ip = null, ua = null, pageUrl = null, source = null }, now = Date.now()) {
  try {
    if (!email || !EVENT_SET.has(eventType)) return null;
    const subjectId = await subjectIdFor(env, email);
    const captureMethod = eventType === 'unsubscribe' ? 'one_click_unsubscribe' : 'mail_event';
    const res = await appendConsentRecord(env, {
      subjectId,
      channel: 'email',
      purpose: '*',
      sellerId: sellerId ?? '',
      eventType,
      captureMethod,
      reason,
      ipHash,
      ip,
      userAgent: ua,
      pageUrl,
      source,
    }, now);
    return res.status === 201 ? res.body.id : null;
  } catch (e) {
    console.error('consent ledger f21 write failed', eventType, e?.message);
    return null;
  }
}

/** Service-binding router for /consent/* inside dl-leads. */
export async function handleConsentRoute(request, env, url) {
  const path = url.pathname;
  const method = request.method;

  if (path === '/consent/disclosures' && method === 'POST') {
    const r = await registerDisclosure(env, await request.json().catch(() => null));
    return reply(r.body, r.status);
  }

  const dm = path.match(/^\/consent\/disclosures\/([^/]+)$/);
  if (dm && (method === 'GET' || method === 'HEAD')) {
    let vid; try { vid = decodeURIComponent(dm[1]); } catch { return reply({ error: 'invalid-version-id' }, 400); }
    const r = await getDisclosure(env, vid);
    return method === 'HEAD' ? new Response(null, { status: r.status, headers: PRIVATE_HEADERS }) : reply(r.body, r.status);
  }

  if (path === '/consent/records' && method === 'POST') {
    const r = await appendConsentRecord(env, await request.json().catch(() => null));
    return reply(r.body, r.status);
  }

  if (path === '/consent/check' && method === 'POST') {
    const r = await checkConsentState(env, await request.json().catch(() => null));
    return reply(r.body, r.status);
  }

  if (path === '/consent/check' && (method === 'GET' || method === 'HEAD')) {
    const r = await checkConsentState(env, {
      subjectId: url.searchParams.get('subjectId') ?? '',
      channel: url.searchParams.get('channel') ?? '',
      purpose: url.searchParams.get('purpose') ?? '',
      sellerId: url.searchParams.get('sellerId') ?? '',
    });
    return method === 'HEAD' ? new Response(null, { status: r.status, headers: PRIVATE_HEADERS }) : reply(r.body, r.status);
  }

  if (path === '/consent/history' && (method === 'GET' || method === 'HEAD')) {
    const r = await listConsentHistory(env, {
      subjectId: url.searchParams.get('subjectId') ?? '',
      channel: url.searchParams.get('channel') ?? '',
      purpose: url.searchParams.get('purpose') ?? '',
      sellerId: url.searchParams.get('sellerId') ?? '',
      limit: url.searchParams.get('limit') ?? undefined,
    });
    return method === 'HEAD' ? new Response(null, { status: r.status, headers: PRIVATE_HEADERS }) : reply(r.body, r.status);
  }

  if (path === '/consent/erase' && method === 'POST') {
    const r = await eraseConsentSubject(env, await request.json().catch(() => null));
    return reply(r.body, r.status);
  }

  return null;
}
