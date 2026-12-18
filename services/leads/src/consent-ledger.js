// T9 (greenput F7): Append-only consent ledger service on dl-leads D1 (migration 0012).
//
// No raw PII is ever logged or stored in consent_ledger:
//   - consent_ledger holds only pseudonymous subject_id and the immutable proof-of-consent stub.
//   - consent_ledger_context holds erasable network/contact context (salted hashes + AES-256-GCM ciphertext).
//   - eraseSubject() irreversibly deletes consent_ledger_context rows for a subject and logs an erasure
//     tombstone in consent_erasures while preserving the minimal proof-of-consent stub in consent_ledger (F15/F16).
import { hashEmail, iso, json, seal, sha256 } from './ledger.js';
import {
  CONSENT_CHANNELS,
  CONSENT_EVENT_TYPES,
  deriveConsentState,
} from '../../../libs/greenput/src/consent-ledger.js';

const REQUIRE_DISCLOSURE = new Set(['grant', 're_consent']);

/** Deterministic pseudonymous subject_id derived from an email address (never stores the address). */
export async function subjectIdForEmail(env, email) {
  return 'subj_' + (await hashEmail(env, email));
}

const cleanStr = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

function normalizeChannels(input) {
  const raw = Array.isArray(input?.channels) ? input.channels : input?.channel != null ? [input.channel] : [];
  const out = [];
  for (const c of raw) {
    const norm = typeof c === 'string' ? c.trim().toLowerCase() : '';
    if (!CONSENT_CHANNELS.includes(norm)) return null;
    if (!out.includes(norm)) out.push(norm);
  }
  return out.length > 0 ? out : null;
}

function parseIsoOrNull(v) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string') return false;
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) return false;
  return new Date(ms).toISOString();
}

/** Register an immutable disclosure version with its SHA-256 content hash. Rejects conflicting text for an existing ID. */
export async function registerDisclosureVersion(env, input, now = Date.now()) {
  const id = cleanStr(input?.id, 128);
  const version = cleanStr(input?.version, 32);
  const text = typeof input?.text === 'string' && input.text.trim() ? input.text : null;
  if (!id || !version || !text || text.length > 10000) {
    return { ok: false, error: 'invalid-disclosure', status: 400 };
  }
  const contentHash = await sha256(text);
  const existing = await env.DB.prepare('SELECT id, version, text, content_hash, created_at FROM disclosure_versions WHERE id = ?').bind(id).first();
  if (existing) {
    if (existing.content_hash === contentHash) {
      return {
        ok: true,
        id: existing.id,
        version: existing.version,
        contentHash: existing.content_hash,
        createdAt: existing.created_at,
        existing: true,
      };
    }
    return { ok: false, error: 'disclosure-conflict', status: 409 };
  }
  const createdAt = parseIsoOrNull(input?.createdAt) || iso(now);
  await env.DB.prepare(
    'INSERT INTO disclosure_versions (id, version, text, content_hash, created_at) VALUES (?, ?, ?, ?, ?)',
  ).bind(id, version, text, contentHash, createdAt).run();
  return { ok: true, id, version, contentHash, createdAt, existing: false };
}

/** Fetch an immutable disclosure version by ID. */
export async function getDisclosureVersion(env, id) {
  const cleanId = cleanStr(id, 128);
  if (!cleanId) return null;
  const row = await env.DB.prepare('SELECT id, version, text, content_hash, created_at FROM disclosure_versions WHERE id = ?').bind(cleanId).first();
  if (!row) return null;
  return {
    id: row.id,
    version: row.version,
    text: row.text,
    contentHash: row.content_hash,
    createdAt: row.created_at,
  };
}

/** Append one consent event per channel into consent_ledger (+ optional erasable context into consent_ledger_context). */
export async function recordConsent(env, input, now = Date.now()) {
  const channels = normalizeChannels(input);
  if (!channels) return { ok: false, error: 'invalid-channel', status: 400 };

  const eventType = typeof input?.eventType === 'string' ? input.eventType.trim() : '';
  if (!CONSENT_EVENT_TYPES.includes(eventType)) return { ok: false, error: 'invalid-event-type', status: 400 };

  let subjectId = cleanStr(input?.subjectId, 128);
  if (!subjectId && typeof input?.email === 'string' && input.email.trim()) {
    subjectId = await subjectIdForEmail(env, input.email);
  }
  if (!subjectId) return { ok: false, error: 'invalid-subject', status: 400 };

  const purpose = cleanStr(input?.purpose, 64)?.toLowerCase() ?? null;
  const sellerId = cleanStr(input?.sellerId, 64);
  const captureMethod = cleanStr(input?.captureMethod, 64);
  if (!purpose || !sellerId || !captureMethod) return { ok: false, error: 'invalid-fields', status: 400 };

  const disclosureVersionId = cleanStr(input?.disclosureVersionId, 128);
  let disclosureHash = null;
  if (REQUIRE_DISCLOSURE.has(eventType) || disclosureVersionId) {
    if (!disclosureVersionId) return { ok: false, error: 'invalid-disclosure', status: 400 };
    const disc = await env.DB.prepare('SELECT id, content_hash FROM disclosure_versions WHERE id = ?').bind(disclosureVersionId).first();
    if (!disc) return { ok: false, error: 'invalid-disclosure', status: 400 };
    disclosureHash = disc.content_hash;
  }

  const occurredAt = input?.occurredAt != null ? parseIsoOrNull(input.occurredAt) : iso(now);
  if (!occurredAt) return { ok: false, error: 'invalid-timestamp', status: 400 };

  const expiresAt = parseIsoOrNull(input?.expiresAt);
  if (expiresAt === false) return { ok: false, error: 'invalid-expires-at', status: 400 };

  const pageUrl = cleanStr(input?.pageUrl, 500);
  const turnstileResult = cleanStr(input?.turnstileResult, 64);
  const refEventId = Number.isInteger(input?.refEventId) && input.refEventId > 0 ? input.refEventId : null;
  const metadataJson = input?.metadata != null ? JSON.stringify(input.metadata).slice(0, 2000) : null;

  const ip = cleanStr(input?.ip, 64);
  const ipHash = cleanStr(input?.ipHash, 128) ?? (ip ? await sha256((env.IP_SALT ?? 'dl') + ':' + ip) : null);
  const ipEnc = ip ? await seal(env, ip) : null;
  const userAgent = cleanStr(input?.userAgent, 300);
  const contact = cleanStr(input?.contact ?? input?.email, 320);
  const contactHash = contact ? await hashEmail(env, contact) : null;
  const contactEnc = contact ? await seal(env, contact) : null;
  const hasContext = Boolean(ipHash || ipEnc || userAgent || contactHash || contactEnc);

  const ids = [];
  for (const channel of channels) {
    const res = await env.DB.prepare(
      'INSERT INTO consent_ledger (subject_id, channel, purpose, seller_id, event_type, disclosure_version_id, disclosure_hash, page_url, occurred_at, capture_method, turnstile_result, expires_at, ref_event_id, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(
      subjectId,
      channel,
      purpose,
      sellerId,
      eventType,
      disclosureVersionId,
      disclosureHash,
      pageUrl,
      occurredAt,
      captureMethod,
      turnstileResult,
      expiresAt,
      refEventId,
      metadataJson,
    ).run();
    const id = res?.meta?.last_row_id;
    ids.push(id);

    if (hasContext) {
      await env.DB.prepare(
        'INSERT INTO consent_ledger_context (event_id, subject_id, ip_hash, ip_enc, user_agent, contact_hash, contact_enc) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).bind(id, subjectId, ipHash, ipEnc, userAgent, contactHash, contactEnc).run();
    }
  }

  return {
    ok: true,
    id: ids[0],
    ids,
    subjectId,
    occurredAt,
    disclosureVersionId,
    disclosureHash,
  };
}

/** Derive allow/deny + justifying recordIds for (subjectId, channel, purpose, sellerId). */
export async function checkConsent(env, input) {
  const subjectId = cleanStr(input?.subjectId, 128);
  const channel = typeof input?.channel === 'string' ? input.channel.trim().toLowerCase() : '';
  const purpose = cleanStr(input?.purpose, 64)?.toLowerCase() ?? null;
  const sellerId = cleanStr(input?.sellerId, 64);
  if (!subjectId || !CONSENT_CHANNELS.includes(channel) || !purpose || !sellerId) {
    return { ok: false, error: 'invalid-check', status: 400 };
  }
  const now = typeof input?.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now();
  const { results } = await env.DB.prepare(
    "SELECT id, event_type, disclosure_version_id, disclosure_hash, occurred_at, expires_at, seller_id, purpose FROM consent_ledger WHERE subject_id = ? AND channel = ? AND (seller_id = ? OR seller_id = '*') AND (purpose = ? OR purpose = '*') ORDER BY occurred_at ASC, id ASC",
  ).bind(subjectId, channel, sellerId, purpose).all();

  return deriveConsentState(results ?? [], now);
}

/** Read a subject's full consent ledger history joined with non-erased context. */
export async function getSubjectHistory(env, subjectId) {
  const cleanId = cleanStr(subjectId, 128);
  if (!cleanId) return null;
  const { results } = await env.DB.prepare(
    'SELECT l.id, l.subject_id, l.channel, l.purpose, l.seller_id, l.event_type, l.disclosure_version_id, l.disclosure_hash, l.page_url, l.occurred_at, l.capture_method, l.turnstile_result, l.expires_at, l.ref_event_id, l.metadata_json, c.ip_hash, c.ip_enc, c.user_agent, c.contact_hash, c.contact_enc FROM consent_ledger l LEFT JOIN consent_ledger_context c ON c.event_id = l.id WHERE l.subject_id = ? ORDER BY l.occurred_at ASC, l.id ASC',
  ).bind(cleanId).all();
  const erasure = await env.DB.prepare(
    'SELECT erased_at, scrubbed_rows, reason FROM consent_erasures WHERE subject_id = ? ORDER BY id DESC LIMIT 1',
  ).bind(cleanId).first();

  return {
    subjectId: cleanId,
    erased: Boolean(erasure),
    erasedAt: erasure?.erased_at ?? null,
    events: (results ?? []).map((r) => ({
      id: r.id,
      subjectId: r.subject_id,
      channel: r.channel,
      purpose: r.purpose,
      sellerId: r.seller_id,
      eventType: r.event_type,
      disclosureVersionId: r.disclosure_version_id,
      disclosureHash: r.disclosure_hash,
      pageUrl: r.page_url,
      occurredAt: r.occurred_at,
      captureMethod: r.capture_method,
      turnstileResult: r.turnstile_result,
      expiresAt: r.expires_at,
      refEventId: r.ref_event_id,
      metadata: r.metadata_json ? JSON.parse(r.metadata_json) : null,
      ipHash: r.ip_hash ?? null,
      ipEnc: r.ip_enc ?? null,
      userAgent: r.user_agent ?? null,
      contactHash: r.contact_hash ?? null,
      contactEnc: r.contact_enc ?? null,
    })),
  };
}

/**
 * Erasure helper (F15/F16): irreversibly deletes all contact/network PII rows in consent_ledger_context
 * for a subject while preserving the minimal proof-of-consent stubs in consent_ledger.
 */
export async function eraseSubject(env, subjectId, { reason = 'erasure_request', now = Date.now() } = {}) {
  const cleanId = cleanStr(subjectId, 128);
  if (!cleanId) return { ok: false, error: 'invalid-subject', status: 400 };
  const del = await env.DB.prepare('DELETE FROM consent_ledger_context WHERE subject_id = ?').bind(cleanId).run();
  const scrubbedRows = del?.meta?.changes ?? 0;
  const stubsRow = await env.DB.prepare('SELECT COUNT(*) AS n FROM consent_ledger WHERE subject_id = ?').bind(cleanId).first();
  const preservedStubs = stubsRow?.n ?? 0;
  const erasedAt = iso(now);
  await env.DB.prepare(
    'INSERT INTO consent_erasures (subject_id, erased_at, scrubbed_rows, reason) VALUES (?, ?, ?, ?)',
  ).bind(cleanId, erasedAt, scrubbedRows, cleanStr(reason, 128)).run();
  return { ok: true, subjectId: cleanId, erasedAt, scrubbedRows, preservedStubs };
}

/** Best-effort ledger mirror for F21 flows (never logs PII, never throws if table is absent in degraded tests). */
export async function recordLedgerEventSafe(env, input, now = Date.now()) {
  try {
    return await recordConsent(env, input, now);
  } catch (e) {
    console.error('consent ledger mirror failed', e?.code ?? 'error');
    return null;
  }
}

// HTTP route handlers for dl-leads (service binding only; no public routes).
export async function handleRegisterDisclosure(env, request) {
  const b = await request.json().catch(() => null);
  const r = await registerDisclosureVersion(env, b);
  return json(r, r.ok ? (r.existing ? 200 : 201) : r.status);
}

export async function handleGetDisclosure(env, id) {
  const r = await getDisclosureVersion(env, decodeURIComponent(id));
  return r ? json(r, 200) : json({ error: 'not-found' }, 404);
}

export async function handleRecordConsent(env, request) {
  const b = await request.json().catch(() => null);
  const r = await recordConsent(env, b);
  return json(r, r.ok ? 201 : r.status);
}

export async function handleCheckConsent(env, request) {
  const b = await request.json().catch(() => null);
  const r = await checkConsent(env, b);
  return json(r, r.ok === false ? r.status : 200);
}

export async function handleGetSubjectHistory(env, subjectId) {
  const r = await getSubjectHistory(env, decodeURIComponent(subjectId));
  return r ? json(r, 200) : json({ error: 'invalid-subject' }, 400);
}

export async function handleEraseSubject(env, request) {
  const b = await request.json().catch(() => null);
  const r = await eraseSubject(env, b?.subjectId, { reason: b?.reason });
  return json(r, r.ok ? 200 : r.status);
}

