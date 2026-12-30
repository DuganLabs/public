// T17 (greenput F15): Backend DSAR engine — intake, pluggable verification, deadline clock,
// data-map JSON/CSV export via expiring HMAC-SHA-256 signed download link, erasure and pseudonymization
// preserving F16 TCPA consent-proof stubs + legal-exception codes, and contractor deletion notices.
//
// Invariants:
// - Zero live Twilio spend: verification uses pluggable email/verifier hooks (never calls Twilio HTTP APIs).
// - Append-only tables (consent_ledger, consent_disclosures, consent_events, consent_texts,
//   precontact_decisions, compliance_audit_log) are NEVER updated or deleted.
// - Every workflow step logs to F11 (recordDsarStepAudit) with zero raw PII.
// - Leads erasure uses the exact F16 pseudonymization scrub ('erased:' || id) keeping consent-proof stubs.
import { iso, sha256, hashEmail, seal, unseal } from './ledger.js';
import { subjectIdFor, eraseConsentSubject } from './consent-ledger.js';
import { recordDsarStepAudit } from './audit-log.js';
import { leadScrubFields, PSEUDONYM_PREFIX } from './dsar-erasure-sql.js';
import { reviewedErasureRoute } from './reviewed-dsar-erasure.js';
import { LEADS_EXPORT_VERSION, leadsExportFields, leadsSubjectExportFields } from '../../../libs/greenput/src/account-export-contract.js';
import { readBoundedText } from '../../../libs/greenput/src/tenant-request.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const GDPR_DEADLINE_DAYS = 30;
export const CCPA_DEADLINE_DAYS = 45;
export const CCPA_MAX_EXTENSION_DAYS = 45;
export const GDPR_MAX_EXTENSION_DAYS = 60;
export const ALERT_WARNING_DAYS = 15;
export const ALERT_URGENT_DAYS = 5;
export const VERIFICATION_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const MAX_VERIFICATION_ATTEMPTS = 5;
export const DEFAULT_EXPORT_TTL_SECONDS = 3600; // 1 hour
export const MAX_EXPORT_TTL_SECONDS = 7 * 24 * 3600; // 7 days
export { PSEUDONYM_PREFIX };

export const DSAR_REQUEST_TYPES = Object.freeze(['access', 'export', 'correction', 'erasure']);
export const DSAR_JURISDICTIONS = Object.freeze(['gdpr', 'ccpa', 'both']);
export const DSAR_INTAKE_CHANNELS = Object.freeze(['web_form', 'email', 'toll_free', 'api', 'owner']);
export const DSAR_VERIFICATION_METHODS = Object.freeze(['email_code', 'sms_verify', 'manual_owner']);
export const DSAR_EXPORT_FORMATS = Object.freeze(['json', 'csv']);
export const DSAR_STATUSES = Object.freeze([
  'pending_verification',
  'verified',
  'in_progress',
  'fulfilled',
  'unverifiable',
  'denied_exception',
  'rejected',
]);
export const DSAR_TERMINAL_STATUSES = Object.freeze(['fulfilled', 'unverifiable', 'denied_exception', 'rejected']);
export const DSAR_CORRECTABLE_FIELDS = Object.freeze(['name', 'zip', 'interest', 'service']);

const REQUEST_TYPE_SET = new Set(DSAR_REQUEST_TYPES);
const JURISDICTION_SET = new Set(DSAR_JURISDICTIONS);
const INTAKE_CHANNEL_SET = new Set(DSAR_INTAKE_CHANNELS);
const VERIFICATION_METHOD_SET = new Set(DSAR_VERIFICATION_METHODS);
const EXPORT_FORMAT_SET = new Set(DSAR_EXPORT_FORMATS);
const STATUS_SET = new Set(DSAR_STATUSES);
const TERMINAL_STATUS_SET = new Set(DSAR_TERMINAL_STATUSES);
const CORRECTABLE_FIELD_SET = new Set(DSAR_CORRECTABLE_FIELDS);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_RE = /^\+[1-9]\d{7,14}$/;
const UID_RE = /^dsar_[0-9a-f]{16,64}$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const ACTOR_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const RAW_EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const RAW_PHONE_RE = /(?:^|[^0-9a-fA-F])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?:$|[^0-9a-fA-F])/;

const PRIVATE_JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

const jsonRes = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...PRIVATE_JSON_HEADERS, ...extraHeaders } });

/**
 * Reviewed legal exception catalog (all entries pending lawyer review per brief F15).
 */
export const DSAR_LEGAL_EXCEPTIONS = Object.freeze({
  tcpa_consent_proof_stub: Object.freeze({
    code: 'tcpa_consent_proof_stub',
    label: 'TCPA consent-proof stub retention (F16)',
    citation: '28 U.S.C. 1658; CCPA 1798.105(d)(8); GDPR Art. 17(3)(e)',
    lawyer_review_pending: true,
  }),
  ccpa_audit_log_retention: Object.freeze({
    code: 'ccpa_audit_log_retention',
    label: 'Append-only compliance audit log retention (F11, >= 24 months)',
    citation: 'CCPA 1798.105(d)(8); 11 CCR 7101; GDPR Art. 17(3)(b)',
    lawyer_review_pending: true,
  }),
  can_spam_suppression: Object.freeze({
    code: 'can_spam_suppression',
    label: 'Salted email suppression hash retained to honor opt-out',
    citation: 'CAN-SPAM 15 U.S.C. 7704(a)(4); GDPR Art. 17(3)(b)',
    lawyer_review_pending: true,
  }),
  tcpa_internal_dnc: Object.freeze({
    code: 'tcpa_internal_dnc',
    label: 'Salted internal DNC hash retained to prevent re-contact',
    citation: 'TCPA 47 CFR 64.1200(d); CCPA 1798.105(d)(8)',
    lawyer_review_pending: true,
  }),
  legal_obligation_tax_billing: Object.freeze({
    code: 'legal_obligation_tax_billing',
    label: 'Booking and billing record stubs retained for tax/accounting',
    citation: 'CCPA 1798.105(d)(8); GDPR Art. 17(3)(b)',
    lawyer_review_pending: true,
  }),
  security_fraud_prevention: Object.freeze({
    code: 'security_fraud_prevention',
    label: 'Security and fraud prevention records retained',
    citation: 'CCPA 1798.105(d)(2); GDPR Art. 17(3)(e)',
    lawyer_review_pending: true,
  }),
  unverifiable_identity: Object.freeze({
    code: 'unverifiable_identity',
    label: 'Request denied because consumer identity could not be verified',
    citation: '11 CCR 7060-7062; GDPR Art. 12(6)',
    lawyer_review_pending: true,
  }),
});

/**
 * Explicit data map of every store covered by DSAR access, export, correction, and erasure.
 */
export const DSAR_DATA_MAP = Object.freeze({
  version: 'f15-datamap-v2',
  lawyer_review_pending: true,
  stores: Object.freeze([
    Object.freeze({ id: 'leads', table: 'leads', exportable: true, correctable: true, erasureAction: 'pseudonymize_stub', appendOnly: false }),
    Object.freeze({ id: 'project_inquiries', table: 'project_inquiries', exportable: true, correctable: false, erasureAction: 'pseudonymize_stub', appendOnly: false }),
    Object.freeze({ id: 'lead_events', table: 'lead_events', exportable: true, correctable: false, erasureAction: 'retain_proof_stub', appendOnly: false }),
    Object.freeze({ id: 'bookings', table: 'bookings', exportable: true, correctable: false, erasureAction: 'retain_proof_stub', appendOnly: false }),
    Object.freeze({ id: 'consent_ledger', table: 'consent_ledger', exportable: true, correctable: false, erasureAction: 'append_erasure_stub', appendOnly: true }),
    Object.freeze({ id: 'consent_disclosures', table: 'consent_disclosures', exportable: true, correctable: false, erasureAction: 'append_only_retain', appendOnly: true }),
    Object.freeze({ id: 'consent_ledger_contacts', table: 'consent_ledger_contacts', exportable: false, correctable: false, erasureAction: 'purge', appendOnly: false }),
    Object.freeze({ id: 'consent_events', table: 'consent_events', exportable: true, correctable: false, erasureAction: 'append_only_retain', appendOnly: true }),
    Object.freeze({ id: 'suppressions', table: 'suppressions', exportable: true, correctable: false, erasureAction: 'retain_opt_out_hash', appendOnly: false }),
    Object.freeze({ id: 'internal_dnc', table: 'internal_dnc', exportable: true, correctable: false, erasureAction: 'retain_dnc_hash', appendOnly: false }),
    Object.freeze({ id: 'precontact_decisions', table: 'precontact_decisions', exportable: true, correctable: false, erasureAction: 'append_only_retain', appendOnly: true }),
    Object.freeze({ id: 'compliance_audit_log', table: 'compliance_audit_log', exportable: true, correctable: false, erasureAction: 'append_only_retain', appendOnly: true }),
    Object.freeze({ id: 'contractors', table: 'contractors', exportable: true, correctable: false, erasureAction: 'send_deletion_notice', appendOnly: false }),
  ]),
});

// ---- Crypto & Encoding Helpers ----

function toBase64Url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSha256(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return new Uint8Array(sig);
}

function hexOf(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(byteCount = 16) {
  const buf = new Uint8Array(byteCount);
  crypto.getRandomValues(buf);
  return hexOf(buf);
}

function randomSixDigitCode() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 1_000_000).padStart(6, '0');
}

function getExportSecret(env) {
  const s = env?.DSAR_EXPORT_SECRET ?? env?.DSAR_SIGNING_SECRET ?? env?.OWNER_AUTH_SECRET ?? '';
  return typeof s === 'string' && s.trim().length >= 16 ? s.trim() : null;
}

function getVerificationSecret(env) {
  const s = env?.DSAR_SIGNING_SECRET ?? env?.OWNER_AUTH_SECRET ?? env?.CONSENT_SUBJECT_SALT ?? 'dl-dsar-verify-v1';
  return String(s);
}

function containsRawPii(str) {
  if (typeof str !== 'string' || !str) return false;
  return RAW_EMAIL_RE.test(str) || RAW_PHONE_RE.test(str);
}

function normalizeContact(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (EMAIL_RE.test(trimmed)) {
    return { channel: 'email', value: trimmed.toLowerCase() };
  }
  const compactPhone = trimmed.replace(/[\s().-]/g, '');
  const e164 = compactPhone.startsWith('+') ? compactPhone : compactPhone.length === 10 ? '+1' + compactPhone : compactPhone;
  if (E164_RE.test(e164)) {
    return { channel: 'sms', value: e164 };
  }
  return null;
}

async function hashContactForDnc(env, contact) {
  const salt = env?.OPT_OUT_HASH_SALT ?? env?.CONSENT_SUBJECT_SALT ?? env?.SUPPRESSION_SALT ?? 'dl-dnc-v1';
  return sha256(salt + ':' + String(contact).trim().toLowerCase());
}

// ---- Deadline Clock ----

export function deadlineDaysForJurisdiction(jurisdiction) {
  if (jurisdiction === 'ccpa') return CCPA_DEADLINE_DAYS;
  if (jurisdiction === 'gdpr') return GDPR_DEADLINE_DAYS;
  return Math.min(GDPR_DEADLINE_DAYS, CCPA_DEADLINE_DAYS); // 'both': shorter wins (30d)
}

export function maxExtensionDaysForJurisdiction(jurisdiction) {
  if (jurisdiction === 'gdpr') return GDPR_MAX_EXTENSION_DAYS;
  if (jurisdiction === 'ccpa') return CCPA_MAX_EXTENSION_DAYS;
  return Math.min(CCPA_MAX_EXTENSION_DAYS, GDPR_MAX_EXTENSION_DAYS); // 'both': shorter wins (45d)
}

export function computeClock(row, now = Date.now()) {
  const dueMs = Date.parse(row.due_at);
  const initialMs = Date.parse(row.initial_deadline_at);
  const closed = TERMINAL_STATUS_SET.has(row.status);
  const msRemaining = dueMs - now;
  const daysRemaining = Math.ceil(msRemaining / DAY_MS);
  let alertLevel = 'ok';
  if (closed) {
    alertLevel = 'closed';
  } else if (msRemaining <= 0) {
    alertLevel = 'overdue';
  } else if (daysRemaining <= ALERT_URGENT_DAYS) {
    alertLevel = 'urgent_5d';
  } else if (daysRemaining <= ALERT_WARNING_DAYS) {
    alertLevel = 'warning_15d';
  }
  return {
    receivedAt: row.received_at,
    initialDeadlineAt: row.initial_deadline_at,
    dueAt: row.due_at,
    deadlineDays: Math.round((initialMs - Date.parse(row.received_at)) / DAY_MS),
    extensionDays: Number(row.extension_days ?? 0),
    extensionReason: row.extension_reason ?? null,
    extensionNotifiedAt: row.extension_notified_at ?? null,
    daysRemaining: closed ? 0 : daysRemaining,
    overdue: !closed && msRemaining <= 0,
    alertLevel,
  };
}

function formatRequestRow(row, now = Date.now()) {
  return {
    id: row.id,
    requestUid: row.request_uid,
    requestType: row.request_type,
    jurisdiction: row.jurisdiction,
    intakeChannel: row.intake_channel,
    subjectId: row.subject_id,
    contactChannel: row.contact_channel,
    source: row.source ?? null,
    status: row.status,
    verificationMethod: row.verification_method,
    verificationAttempts: Number(row.verification_attempts ?? 0),
    verificationExpiresAt: row.verification_expires_at ?? null,
    verifiedAt: row.verified_at ?? null,
    unverifiableReason: row.unverifiable_reason ?? null,
    unverifiableResponse: row.unverifiable_response ?? null,
    exceptionCodes: safeJsonParse(row.exception_codes_json, []),
    exceptionNotes: row.exception_notes ?? null,
    fulfillmentSummary: safeJsonParse(row.fulfillment_summary_json, null),
    completedAt: row.completed_at ?? null,
    updatedAt: row.updated_at,
    clock: computeClock(row, now),
  };
}

function safeJsonParse(s, fallback) {
  if (typeof s !== 'string' || !s) return fallback;
  try { return JSON.parse(s); } catch { return fallback; }
}

// ---- Intake & Verification State Machine ----

/**
 * Create a new DSAR request, start the deadline clock, and dispatch verification (zero live Twilio spend).
 */
export async function createDsarRequest(env, body, now = Date.now(), opts = {}) {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };

  const requestType = typeof body.requestType === 'string' ? body.requestType.trim().toLowerCase() : '';
  if (!REQUEST_TYPE_SET.has(requestType)) return { status: 400, body: { error: 'invalid-request-type' } };

  const jurisdiction = body.jurisdiction == null ? 'both' : String(body.jurisdiction).trim().toLowerCase();
  if (!JURISDICTION_SET.has(jurisdiction)) return { status: 400, body: { error: 'invalid-jurisdiction' } };

  const intakeChannel = body.intakeChannel == null ? 'api' : String(body.intakeChannel).trim().toLowerCase();
  if (!INTAKE_CHANNEL_SET.has(intakeChannel)) return { status: 400, body: { error: 'invalid-intake-channel' } };

  const rawContact = typeof body.contact === 'string' ? body.contact : (await unseal(env, row.contact_enc).catch(() => null));
  const norm = normalizeContact(rawContact);
  if (!norm) return { status: 400, body: { error: 'invalid-contact' } };

  const verificationMethod = body.verificationMethod == null
    ? (norm.channel === 'email' ? 'email_code' : 'sms_verify')
    : String(body.verificationMethod).trim().toLowerCase();
  if (!VERIFICATION_METHOD_SET.has(verificationMethod)) {
    return { status: 400, body: { error: 'invalid-verification-method' } };
  }

  let source = null;
  if (body.source != null && body.source !== '') {
    const s = String(body.source).trim().toLowerCase();
    if (!SOURCE_RE.test(s)) return { status: 400, body: { error: 'invalid-source' } };
    source = s;
  }

  let correctionJson = null;
  if (requestType === 'correction' && body.corrections != null) {
    if (typeof body.corrections !== 'object' || Array.isArray(body.corrections)) {
      return { status: 400, body: { error: 'invalid-corrections' } };
    }
    const clean = {};
    for (const [k, v] of Object.entries(body.corrections)) {
      if (!CORRECTABLE_FIELD_SET.has(k)) return { status: 400, body: { error: 'invalid-correction-field', field: k } };
      if (typeof v !== 'string' || v.trim().length === 0 || v.length > 200) {
        return { status: 400, body: { error: 'invalid-correction-value', field: k } };
      }
      clean[k] = v.trim();
    }
    correctionJson = JSON.stringify(clean);
  }

  const subjectId = await subjectIdFor(env, norm.value);
  const contactHash = norm.channel === 'email'
    ? await hashEmail(env, norm.value)
    : await hashContactForDnc(env, norm.value);
  const contactEnc = await seal(env, norm.value);

  const requestUid = 'dsar_' + randomHex(16);
  const receivedAt = iso(now);
  const deadlineDays = deadlineDaysForJurisdiction(jurisdiction);
  const initialDeadlineAt = iso(now + deadlineDays * DAY_MS);

  const code = randomSixDigitCode();
  const verifyExpiresAt = iso(now + VERIFICATION_TTL_MS);
  const codeHash = hexOf(await hmacSha256(getVerificationSecret(env), requestUid + ':' + code));

  const ins = await env.DB.prepare(
    `INSERT INTO dsar_requests (
      request_uid, request_type, jurisdiction, intake_channel,
      subject_id, contact_channel, contact_hash, contact_enc, source,
      status, verification_method, verification_code_hash, verification_expires_at,
      received_at, initial_deadline_at, due_at, correction_payload_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_verification', ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    requestUid, requestType, jurisdiction, intakeChannel,
    subjectId, norm.channel, contactHash, contactEnc, source,
    verificationMethod, codeHash, verifyExpiresAt,
    receivedAt, initialDeadlineAt, initialDeadlineAt, correctionJson, receivedAt,
  ).run();

  let dispatched = false;
  if (opts?.verifier && typeof opts.verifier.sendCode === 'function') {
    await opts.verifier.sendCode({
      requestUid,
      channel: norm.channel,
      method: verificationMethod,
      contactHash,
      code,
      expiresAt: verifyExpiresAt,
    });
    dispatched = true;
  }

  await recordDsarStepAudit(env, {
    step: 'dsar_intake',
    subjectId,
    actorType: intakeChannel === 'owner' ? 'owner' : 'consumer',
    actorId: typeof body.actorId === 'string' && ACTOR_RE.test(body.actorId) && !containsRawPii(body.actorId) ? body.actorId : '',
    source,
    details: {
      requestUid,
      requestType,
      jurisdiction,
      intakeChannel,
      verificationMethod,
      deadlineDays,
      dueAt: initialDeadlineAt,
    },
  }, now);

  const row = await env.DB.prepare('SELECT * FROM dsar_requests WHERE id = ?').bind(ins.meta.last_row_id).first();
  const verification = {
    method: verificationMethod,
    expiresAt: verifyExpiresAt,
    dispatched,
    ...(opts?.returnCodeForTest ? { code } : {}),
  };
  return { status: 201, body: { ok: true, request: formatRequestRow(row, now), verification } };
}

/**
 * Verify a pending DSAR request using the 6-digit code or pluggable verifier.
 * Fails closed on expired codes, wrong codes, or exceeded attempts.
 */
export async function verifyDsarRequest(env, requestUid, body, now = Date.now(), opts = {}) {
  if (!UID_RE.test(String(requestUid ?? ''))) return { status: 400, body: { error: 'invalid-request-uid' } };
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };

  const row = await env.DB.prepare('SELECT * FROM dsar_requests WHERE request_uid = ?').bind(requestUid).first();
  if (!row) return { status: 404, body: { error: 'not-found' } };
  if (row.status !== 'pending_verification') {
    return { status: 409, body: { error: 'invalid-state', status: row.status } };
  }

  const nowIso = iso(now);
  const expMs = Date.parse(row.verification_expires_at ?? '');
  if (!Number.isFinite(expMs) || now > expMs) {
    const resp = 'Verification code expired before identity could be confirmed. Please submit a new request.';
    await env.DB.prepare(
      `UPDATE dsar_requests
       SET status = 'unverifiable', verification_code_hash = NULL,
           unverifiable_reason = 'verification_expired', unverifiable_response = ?,
           exception_codes_json = ?, completed_at = ?, updated_at = ?
       WHERE id = ?`,
    ).bind(resp, JSON.stringify(['unverifiable_identity']), nowIso, nowIso, row.id).run();

    await recordDsarStepAudit(env, {
      step: 'dsar_verification_expired',
      subjectId: row.subject_id,
      actorType: 'system',
      source: row.source,
      details: { requestUid, reason: 'verification_expired' },
    }, now);

    const updated = await env.DB.prepare('SELECT * FROM dsar_requests WHERE id = ?').bind(row.id).first();
    return { status: 410, body: { error: 'verification-expired', request: formatRequestRow(updated, now) } };
  }

  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!code || code.length > 32) return { status: 400, body: { error: 'invalid-code' } };

  let matched = false;
  if (opts?.verifier && typeof opts.verifier.checkCode === 'function') {
    matched = Boolean(await opts.verifier.checkCode({
      requestUid,
      method: row.verification_method,
      contactHash: row.contact_hash,
      code,
    }));
  } else if (typeof row.verification_code_hash === 'string' && row.verification_code_hash.length === 64) {
    const expected = await hmacSha256(getVerificationSecret(env), requestUid + ':' + code);
    const stored = new Uint8Array(32);
    for (let i = 0; i < 32; i++) stored[i] = parseInt(row.verification_code_hash.slice(i * 2, i * 2 + 2), 16);
    matched = timingSafeEqual(expected, stored);
  }

  if (!matched) {
    const attempts = Number(row.verification_attempts ?? 0) + 1;
    if (attempts >= MAX_VERIFICATION_ATTEMPTS) {
      const resp = 'Identity could not be verified after the maximum number of attempts. Please submit a new request using a contact method on file.';
      await env.DB.prepare(
        `UPDATE dsar_requests
         SET status = 'unverifiable', verification_attempts = ?, verification_code_hash = NULL,
             unverifiable_reason = 'max_attempts_exceeded', unverifiable_response = ?,
             exception_codes_json = ?, completed_at = ?, updated_at = ?
         WHERE id = ?`,
      ).bind(attempts, resp, JSON.stringify(['unverifiable_identity']), nowIso, nowIso, row.id).run();

      await recordDsarStepAudit(env, {
        step: 'dsar_unverifiable',
        subjectId: row.subject_id,
        actorType: 'system',
        source: row.source,
        details: { requestUid, reason: 'max_attempts_exceeded', attempts },
      }, now);

      const updated = await env.DB.prepare('SELECT * FROM dsar_requests WHERE id = ?').bind(row.id).first();
      return { status: 422, body: { error: 'unverifiable', request: formatRequestRow(updated, now) } };
    }

    await env.DB.prepare(
      'UPDATE dsar_requests SET verification_attempts = ?, updated_at = ? WHERE id = ?',
    ).bind(attempts, nowIso, row.id).run();

    await recordDsarStepAudit(env, {
      step: 'dsar_verification_failed',
      subjectId: row.subject_id,
      actorType: 'consumer',
      source: row.source,
      details: { requestUid, attempts, remainingAttempts: MAX_VERIFICATION_ATTEMPTS - attempts },
    }, now);

    return { status: 401, body: { error: 'invalid-verification-code', attempts, remainingAttempts: MAX_VERIFICATION_ATTEMPTS - attempts } };
  }

  await env.DB.prepare(
    `UPDATE dsar_requests
     SET status = 'verified', verification_code_hash = NULL, verified_at = ?, updated_at = ?
     WHERE id = ?`,
  ).bind(nowIso, nowIso, row.id).run();

  await recordDsarStepAudit(env, {
    step: 'dsar_verified',
    subjectId: row.subject_id,
    actorType: 'consumer',
    source: row.source,
    details: { requestUid, method: row.verification_method },
  }, now);

  const updated = await env.DB.prepare('SELECT * FROM dsar_requests WHERE id = ?').bind(row.id).first();
  return { status: 200, body: { ok: true, request: formatRequestRow(updated, now) } };
}

/**
 * Explicitly close a DSAR request as unverifiable with a documented response sent to the consumer.
 */
export async function markDsarUnverifiable(env, requestUid, body, now = Date.now()) {
  if (!UID_RE.test(String(requestUid ?? ''))) return { status: 400, body: { error: 'invalid-request-uid' } };
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };

  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const responseText = typeof body.response === 'string' ? body.response.trim() : '';
  if (!reason || reason.length > 200 || containsRawPii(reason)) {
    return { status: 400, body: { error: 'invalid-reason' } };
  }
  if (!responseText || responseText.length > 1000 || containsRawPii(responseText)) {
    return { status: 400, body: { error: 'invalid-response' } };
  }

  const row = await env.DB.prepare('SELECT * FROM dsar_requests WHERE request_uid = ?').bind(requestUid).first();
  if (!row) return { status: 404, body: { error: 'not-found' } };
  if (TERMINAL_STATUS_SET.has(row.status)) {
    return { status: 409, body: { error: 'already-closed', status: row.status } };
  }

  const nowIso = iso(now);
  await env.DB.prepare(
    `UPDATE dsar_requests
     SET status = 'unverifiable', verification_code_hash = NULL,
         unverifiable_reason = ?, unverifiable_response = ?,
         exception_codes_json = ?, completed_at = ?, updated_at = ?
     WHERE id = ?`,
  ).bind(reason, responseText, JSON.stringify(['unverifiable_identity']), nowIso, nowIso, row.id).run();

  await recordDsarStepAudit(env, {
    step: 'dsar_unverifiable',
    subjectId: row.subject_id,
    actorType: 'owner',
    actorId: typeof body.actorId === 'string' && ACTOR_RE.test(body.actorId) && !containsRawPii(body.actorId) ? body.actorId : 'owner_opaque',
    source: row.source,
    details: { requestUid, reason },
  }, now);

  const updated = await env.DB.prepare('SELECT * FROM dsar_requests WHERE id = ?').bind(row.id).first();
  return { status: 200, body: { ok: true, request: formatRequestRow(updated, now) } };
}

/**
 * Record a statutory deadline extension (CCPA +45d / GDPR +60d, shorter wins for 'both')
 * with the reason sent to the consumer.
 */
export async function extendDsarRequest(env, requestUid, body, now = Date.now()) {
  if (!UID_RE.test(String(requestUid ?? ''))) return { status: 400, body: { error: 'invalid-request-uid' } };
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };

  const days = Number(body.days);
  if (!Number.isInteger(days) || days <= 0) return { status: 400, body: { error: 'invalid-extension-days' } };

  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > 500 || containsRawPii(reason)) {
    return { status: 400, body: { error: 'invalid-extension-reason' } };
  }

  const row = await env.DB.prepare('SELECT * FROM dsar_requests WHERE request_uid = ?').bind(requestUid).first();
  if (!row) return { status: 404, body: { error: 'not-found' } };
  if (TERMINAL_STATUS_SET.has(row.status)) {
    return { status: 409, body: { error: 'already-closed', status: row.status } };
  }

  const maxExt = maxExtensionDaysForJurisdiction(row.jurisdiction);
  const newTotalExt = Number(row.extension_days ?? 0) + days;
  if (newTotalExt > maxExt) {
    return { status: 400, body: { error: 'extension-exceeds-statutory-limit', maxExtensionDays: maxExt, requestedTotal: newTotalExt } };
  }

  const nowIso = iso(now);
  const newDueAt = iso(Date.parse(row.initial_deadline_at) + newTotalExt * DAY_MS);
  const notifiedAt = typeof body.notifiedAt === 'string' && !Number.isNaN(Date.parse(body.notifiedAt))
    ? iso(Date.parse(body.notifiedAt))
    : nowIso;

  await env.DB.prepare(
    `UPDATE dsar_requests
     SET extension_days = ?, extension_reason = ?, extension_notified_at = ?,
         extended_at = ?, due_at = ?, updated_at = ?
     WHERE id = ?`,
  ).bind(newTotalExt, reason, notifiedAt, nowIso, newDueAt, nowIso, row.id).run();

  await recordDsarStepAudit(env, {
    step: 'dsar_extended',
    subjectId: row.subject_id,
    actorType: 'owner',
    actorId: typeof body.actorId === 'string' && ACTOR_RE.test(body.actorId) && !containsRawPii(body.actorId) ? body.actorId : 'owner_opaque',
    source: row.source,
    details: { requestUid, addedDays: days, totalExtensionDays: newTotalExt, newDueAt, notifiedAt },
  }, now);

  const updated = await env.DB.prepare('SELECT * FROM dsar_requests WHERE id = ?').bind(row.id).first();
  return { status: 200, body: { ok: true, request: formatRequestRow(updated, now) } };
}

// ---- Data-Map Gathering & Signed Expiring Export ----

async function findSubjectLeads(env, { contact, contactChannel }) {
  if (!contact) return [];
  if (contactChannel === 'email') {
    const { results } = await env.DB.prepare(
      'SELECT * FROM leads WHERE lower(email) = ? ORDER BY id ASC',
    ).bind(contact.toLowerCase()).all();
    return results ?? [];
  }
  const { results } = await env.DB.prepare(
    'SELECT * FROM leads WHERE phone = ? ORDER BY id ASC',
  ).bind(contact).all();
  return results ?? [];
}

// Continue covering retained inquiries even if public intake has been paused.
// Older databases can still serve existing DSARs before migration 0026.
const hasInquiries = db => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_inquiries'").first();

async function subjectInquiries(env, subjectId) {
  if (!await hasInquiries(env.DB)) return [];
  const { results } = await env.DB.prepare(`SELECT i.id,i.source,i.project_slug,i.release_version,i.purpose,
    i.consent_version,i.consent_at AS recorded_at,t.text AS disclosure,i.email_enc,i.question_enc,i.reviewed_at
    FROM project_inquiries i JOIN consent_texts t ON t.text_hash=i.consent_text_hash
    WHERE i.subject_id=? AND i.erased_at IS NULL ORDER BY i.id`).bind(subjectId).all();
  return Promise.all(results.map(async ({ email_enc, question_enc, ...record }) => {
    const email = await unseal(env, email_enc);
    const question = await unseal(env, question_enc);
    if (!email || !question || await subjectIdFor(env, email) !== subjectId) throw new Error('Inquiry unavailable');
    return { ...record, email, question };
  }));
}

/**
 * Gather all records across every store in DSAR_DATA_MAP for a subject.
 */
export async function gatherSubjectData(env, { subjectId, contact = null, contactChannel = 'email', contactHash = null, strict = false }) {
  const norm = contact ? normalizeContact(contact) : null;
  const leads = norm ? await findSubjectLeads(env, { contact: norm.value, contactChannel: norm.channel }) : [];
  const leadIds = leads.map((l) => l.id);

  let leadEvents = [];
  let bookings = [];
  let contractors = [];
  let consentEvents = [];

  if (leadIds.length > 0) {
    const ph = leadIds.map(() => '?').join(',');
    const [evRes, bkRes, ceRes] = await Promise.all([
      env.DB.prepare(`SELECT id, lead_id, tenant_id, type, at, meta FROM lead_events WHERE lead_id IN (${ph}) ORDER BY id ASC`).bind(...leadIds).all(),
      env.DB.prepare(`SELECT id, lead_id, tenant_id, contractor_id, status, contractor_confirmed_at, homeowner_confirmed_at, committed_at, cancelled_at, cancelled_by, created_at FROM bookings WHERE lead_id IN (${ph}) ORDER BY id ASC`).bind(...leadIds).all(),
      env.DB.prepare(`SELECT id, lead_id, event, source, consent_version, page_url, created_at, domain, method FROM consent_events WHERE lead_id IN (${ph}) ORDER BY id ASC`).bind(...leadIds).all(),
    ]);
    leadEvents = evRes.results ?? [];
    bookings = bkRes.results ?? [];
    consentEvents = ceRes.results ?? [];

    const contractorIds = new Set();
    for (const b of bookings) {
      if (b.contractor_id != null) contractorIds.add(b.contractor_id);
    }
    for (const ev of leadEvents) {
      const m = safeJsonParse(ev.meta, null);
      if (m && Number.isInteger(m.contractorId)) contractorIds.add(m.contractorId);
      if (m && Number.isInteger(m.contractor_id)) contractorIds.add(m.contractor_id);
    }
    if (contractorIds.size > 0) {
      const cids = [...contractorIds];
      const cph = cids.map(() => '?').join(',');
      const cRes = await env.DB.prepare(
        `SELECT id, tenant_id, name, active FROM contractors WHERE id IN (${cph}) ORDER BY id ASC`,
      ).bind(...cids).all();
      contractors = cRes.results ?? [];
    }
  }

  const emailHash = norm?.channel === 'email'
    ? await hashEmail(env, norm.value)
    : (contactChannel === 'email' ? contactHash : null);

  const read = statement => strict ? statement.all() : statement.all().catch(() => ({ results: [] }));
  const [clRes, pcRes, audRes, noticeRes, suppRes, dncRes] = await Promise.all([
    env.DB.prepare(
      `SELECT id, subject_id, channel, purpose, seller_id, event_type, disclosure_version_id,
              disclosure_content_hash, page_url, recorded_at, expires_at, retention_until,
              capture_method, source, reason
       FROM consent_ledger WHERE subject_id = ? ORDER BY id ASC`,
    ).bind(subjectId).all(),
    strict ? env.DB.prepare(`SELECT d.channel,d.decision,d.reasons AS reason,d.evaluated_at AS recorded_at,l.source
      FROM precontact_decisions d JOIN leads l ON l.id=d.lead_id WHERE lower(l.email)=? ORDER BY d.id`)
      .bind(norm?.value ?? null).all() : read(env.DB.prepare(
      `SELECT id, subject_id, channel, decision, reason, recorded_at, source
       FROM precontact_decisions WHERE subject_id = ? ORDER BY id ASC`,
    ).bind(subjectId)),
    read(env.DB.prepare(
      `SELECT id, event_category, event_action, subject_id, actor_type, channel, source, recorded_at
       FROM compliance_audit_log WHERE subject_id = ? ORDER BY id ASC`,
    ).bind(subjectId)),
    env.DB.prepare(
      `SELECT id, request_id, contractor_id, notice_type, status, sent_at, acknowledged_at
       FROM dsar_contractor_notices WHERE subject_id = ? ORDER BY id ASC`,
    ).bind(subjectId).all(),
    emailHash
      ? env.DB.prepare('SELECT email_hash, reason, source, created_at FROM suppressions WHERE email_hash = ?').bind(emailHash).all()
      : Promise.resolve({ results: [] }),
    // The verified F15 subject is the actual DNC authority, independent of
    // per-store contact hash salts. Use the real immutable creation time.
    env.DB.prepare('SELECT id, channel, reason, source, created_at AS recorded_at FROM internal_dnc WHERE subject_id = ? ORDER BY id ASC')
      .bind(subjectId).all(),
  ]);

  const consentLedger = clRes.results ?? [];
  let consentDisclosures = [];
  const versionIds = [...new Set(consentLedger.map((r) => r.disclosure_version_id).filter(Boolean))];
  if (versionIds.length > 0) {
    const vph = versionIds.map(() => '?').join(',');
    const dRes = await env.DB.prepare(
      `SELECT version_id, content_hash, text, source, locale, created_at FROM consent_disclosures WHERE version_id IN (${vph}) ORDER BY version_id ASC`,
    ).bind(...versionIds).all();
    consentDisclosures = dRes.results ?? [];
  }

  return {
    dataMapVersion: DSAR_DATA_MAP.version,
    subjectId,
    stores: {
      project_inquiries: await subjectInquiries(env, subjectId),
      leads: leads.map((l) => ({
        id: l.id,
        source: l.source,
        status: l.status,
        email: l.email,
        name: l.name ?? null,
        phone: l.phone ?? null,
        zip: l.zip ?? null,
        interest: l.interest ?? null,
        service: l.service ?? null,
        consentVersion: l.consent_version ?? null,
        consentAt: l.consent_at ?? null,
        smsConsent: Boolean(l.sms_consent),
        smsConsentVersion: l.sms_consent_version ?? null,
        marketingOutbound: l.marketing_outbound ?? null,
        createdAt: l.created_at,
      })),
      lead_events: leadEvents,
      bookings,
      consent_ledger: consentLedger,
      consent_disclosures: consentDisclosures,
      consent_events: consentEvents,
      suppressions: suppRes.results ?? [],
      internal_dnc: dncRes.results ?? [],
      precontact_decisions: pcRes.results ?? [],
      compliance_audit_log: audRes.results ?? [],
      contractors,
      contractor_notices: noticeRes.results ?? [],
    },
  };
}

// Read projection for the synthetic compound export. The account store owns
// review and delivery. This binding issues no Leads token and sends no mail.
async function isolatedExportSnapshot(request, env, requestUid, checkOnly) {
  if (env.DSAR_EXPORT_SCOPE !== 'isolated-synthetic' || new URL(request.url).origin !== 'https://leads.internal') {
    return jsonRes({ error: 'not-found' }, 404);
  }
  if (request.method !== 'POST') return jsonRes({ error: 'method-not-allowed' }, 405);
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return jsonRes({ error: 'json-required' }, 415);
  let input;
  try { input = JSON.parse(await readBoundedText(request, 512)); }
  catch { return jsonRes({ error: 'invalid-export-scope' }, 400); }
  if (!UID_RE.test(requestUid) || typeof input?.subjectId !== 'string' || !/^sub_[0-9a-f]{64}$/.test(input.subjectId)
    || typeof input.receivedAt !== 'string' || typeof input.accountCheck !== 'string' || !/^[0-9a-f]{64}$/.test(input.accountCheck)
    || Object.keys(input).length !== 3) return jsonRes({ error: 'invalid-export-scope' }, 400);
  const db = env.DB;
  const readCase = () => db.prepare(`SELECT * FROM dsar_requests WHERE request_uid=? AND subject_id=? AND received_at=?
    AND request_type IN ('access','export') AND status IN ('verified','in_progress','fulfilled')
    AND source='greenput' AND intake_channel='web_form' AND verification_method='email_code' AND contact_channel='email'`)
    .bind(requestUid, input.subjectId, input.receivedAt).first();
  const row = await readCase();
  if (!row || !(Date.parse(row.verified_at) >= Date.parse(row.received_at))) return jsonRes({ error: 'review-required' }, 409);
  const email = await unseal(env, row.contact_enc).catch(() => null);
  if (!/^synthetic\+[a-z0-9-]{1,64}@example\.com$/.test(email ?? '') || await subjectIdFor(env, email) !== row.subject_id
    || await sha256(JSON.stringify([requestUid, row.subject_id, email])) !== input.accountCheck) {
    return jsonRes({ error: 'review-required' }, 409);
  }
  const receipt = { version: LEADS_EXPORT_VERSION, requestUid, subjectId: row.subject_id, receivedAt: row.received_at,
    requestType: row.request_type };
  if (checkOnly) return jsonRes(receipt);
  // Refuse a populated domain that is outside this rehearsal's declared map.
  const supplemental = Object.entries(leadsSubjectExportFields);
  const catalog = await db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all();
  const tables = new Set(catalog.results.map(x => x.name));
  if ([...DSAR_DATA_MAP.stores.map(x => x.table), ...Object.keys(leadsSubjectExportFields), 'twilio_inbound_events']
    .some(table => !tables.has(table))) return jsonRes({ error: 'coverage-review-required' }, 409);
  const unresolved = await db.batch([
    db.prepare(`SELECT 1 FROM precontact_decisions d WHERE NOT EXISTS (SELECT 1 FROM leads l WHERE l.id=d.lead_id) LIMIT 1`),
    db.prepare('SELECT 1 FROM twilio_inbound_events LIMIT 1'),
  ]);
  if (unresolved.some(r => r.results.length)) return jsonRes({ error: 'coverage-review-required' }, 409);
  const { stores } = await gatherSubjectData(env, { subjectId: row.subject_id, contact: email, contactHash: row.contact_hash, strict: true });
  const extras = await db.batch(supplemental.map(([table, fields]) => db.prepare(`SELECT ${fields}
    FROM ${table} WHERE subject_id=? ORDER BY ${fields} LIMIT 501`).bind(row.subject_id)));
  for (const [i, [table]] of supplemental.entries()) stores[table] = extras[i].results;
  const current = await readCase();
  if (current?.verified_at !== row.verified_at || current.contact_enc !== row.contact_enc
    || Object.keys(leadsExportFields).some(table => !Array.isArray(stores[table]) || stores[table].length > 500)) {
    return jsonRes({ error: 'coverage-review-required' }, 409);
  }
  const projection = Object.fromEntries(Object.entries(leadsExportFields).map(([table, fields]) => [table,
    stores[table].map(item => Object.fromEntries(fields.split(',').map(field => [field, item[field] ?? null])))]));
  return jsonRes({ ...receipt, stores: projection });
}

function csvCell(v) {
  let s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function exportPayloadToCsv(data) {
  const lines = ['store,record_id,recorded_at,summary_json'];
  for (const [storeName, rows] of Object.entries(data.stores)) {
    if (!Array.isArray(rows)) continue;
    for (const r of rows) {
      const id = r.id ?? r.version_id ?? r.email_hash ?? '';
      const at = r.recorded_at ?? r.created_at ?? r.createdAt ?? r.at ?? r.sent_at ?? '';
      lines.push([csvCell(storeName), csvCell(id), csvCell(at), csvCell(r)].join(','));
    }
  }
  return lines.join('\n') + '\n';
}

function countExportStores(data) {
  const counts = {};
  for (const [k, v] of Object.entries(data.stores)) {
    counts[k] = Array.isArray(v) ? v.length : 0;
  }
  return counts;
}

/**
 * Generate a data-map export (JSON or CSV) and mint an expiring HMAC-SHA-256 signed download token.
 */
export async function createDsarExport(env, requestUid, body = {}, now = Date.now()) {
  if (!UID_RE.test(String(requestUid ?? ''))) return { status: 400, body: { error: 'invalid-request-uid' } };
  const secret = getExportSecret(env);
  if (!secret) return { status: 503, body: { error: 'signing-not-configured' } };

  const format = body?.format == null ? 'json' : String(body.format).trim().toLowerCase();
  if (!EXPORT_FORMAT_SET.has(format)) return { status: 400, body: { error: 'invalid-format' } };

  const ttlSeconds = body?.ttlSeconds == null ? DEFAULT_EXPORT_TTL_SECONDS : Number(body.ttlSeconds);
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > MAX_EXPORT_TTL_SECONDS) {
    return { status: 400, body: { error: 'invalid-ttl' } };
  }

  const row = await env.DB.prepare('SELECT * FROM dsar_requests WHERE request_uid = ?').bind(requestUid).first();
  if (!row) return { status: 404, body: { error: 'not-found' } };
  if (!['verified', 'in_progress', 'fulfilled'].includes(row.status)) {
    return { status: 409, body: { error: 'request-not-verified', status: row.status } };
  }

  const data = await gatherSubjectData(env, {
    subjectId: row.subject_id,
    contact: typeof body.contact === 'string' ? body.contact : (await unseal(env, row.contact_enc).catch(() => null)),
    contactChannel: row.contact_channel,
    contactHash: row.contact_hash,
  });
  const payloadText = format === 'csv'
    ? exportPayloadToCsv(data)
    : JSON.stringify({ generatedAt: iso(now), requestUid, ...data }, null, 2);
  const payloadHash = await sha256(payloadText);

  const tokenId = 'exp_' + randomHex(12);
  const expiresMs = now + ttlSeconds * 1000;
  const expiresAt = iso(expiresMs);
  const tokenPayload = toBase64Url(new TextEncoder().encode(JSON.stringify({
    tid: tokenId,
    ruid: requestUid,
    sub: row.subject_id,
    fmt: format,
    exp: Math.floor(expiresMs / 1000),
  })));
  const sig = toBase64Url(await hmacSha256(secret, 'dsar1.' + tokenPayload));
  const token = 'dsar1.' + tokenPayload + '.' + sig;
  const tokenHash = await sha256(token);
  const nowIso = iso(now);

  await env.DB.prepare(
    `INSERT INTO dsar_export_tokens (
      token_id, request_id, subject_id, format, token_hash, payload_hash, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(tokenId, row.id, row.subject_id, format, tokenHash, payloadHash, expiresAt, nowIso).run();

  const counts = countExportStores(data);
  if ((row.request_type === 'access' || row.request_type === 'export') && row.status !== 'fulfilled') {
    await env.DB.prepare(
      `UPDATE dsar_requests
       SET status = 'fulfilled', fulfillment_summary_json = ?, completed_at = ?, updated_at = ?
       WHERE id = ?`,
    ).bind(JSON.stringify({ format, tokenId, payloadHash, counts }), nowIso, nowIso, row.id).run();
  }

  await recordDsarStepAudit(env, {
    step: 'dsar_export_created',
    subjectId: row.subject_id,
    actorType: 'owner',
    actorId: typeof body.actorId === 'string' && ACTOR_RE.test(body.actorId) && !containsRawPii(body.actorId) ? body.actorId : 'owner_opaque',
    source: row.source,
    details: { requestUid, tokenId, format, expiresAt, payloadHash, counts },
  }, now);

  return {
    status: 201,
    body: {
      ok: true,
      tokenId,
      token,
      format,
      expiresAt,
      payloadHash,
      counts,
      downloadPath: '/api/dsar/exports/download?token=' + encodeURIComponent(token),
    },
  };
}

/**
 * Verify an expiring HMAC-SHA-256 export token in constant time and return the JSON/CSV export.
 */
export async function verifyAndDownloadDsarExport(env, token, opts = {}, now = Date.now()) {
  const secret = getExportSecret(env);
  if (!secret) return { status: 503, body: { error: 'signing-not-configured' } };
  if (typeof token !== 'string' || !token.startsWith('dsar1.')) {
    return { status: 400, body: { error: 'invalid-token' } };
  }
  const parts = token.split('.');
  if (parts.length !== 3) return { status: 400, body: { error: 'invalid-token' } };
  const [, payloadB64, sigB64] = parts;

  let sigBytes;
  try { sigBytes = fromBase64Url(sigB64); } catch { return { status: 400, body: { error: 'invalid-token' } }; }
  const expectedSig = await hmacSha256(secret, 'dsar1.' + payloadB64);
  if (!timingSafeEqual(expectedSig, sigBytes)) {
    return { status: 401, body: { error: 'invalid-token-signature' } };
  }

  let claims;
  try {
    claims = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64)));
  } catch {
    return { status: 400, body: { error: 'invalid-token-payload' } };
  }
  if (!claims || typeof claims.exp !== 'number' || claims.exp * 1000 <= now) {
    return { status: 410, body: { error: 'token-expired' } };
  }

  const tokenHash = await sha256(token);
  const tokRow = await env.DB.prepare('SELECT * FROM dsar_export_tokens WHERE token_hash = ?').bind(tokenHash).first();
  if (!tokRow) return { status: 404, body: { error: 'token-not-found' } };
  if (tokRow.revoked_at) return { status: 410, body: { error: 'token-revoked' } };
  if (Date.parse(tokRow.expires_at) <= now) return { status: 410, body: { error: 'token-expired' } };

  const reqRow = await env.DB.prepare('SELECT * FROM dsar_requests WHERE id = ?').bind(tokRow.request_id).first();
  if (!reqRow) return { status: 404, body: { error: 'request-not-found' } };
  if (tokRow.token_id !== claims.tid || tokRow.subject_id !== claims.sub || tokRow.format !== claims.fmt || reqRow.request_uid !== claims.ruid) {
    return { status: 401, body: { error: 'token-claim-mismatch' } };
  }

  const data = await gatherSubjectData(env, {
    subjectId: reqRow.subject_id,
    contact: typeof opts?.contact === 'string' ? opts.contact : (await unseal(env, reqRow.contact_enc).catch(() => null)),
    contactChannel: reqRow.contact_channel,
    contactHash: reqRow.contact_hash,
  });

  const payloadText = tokRow.format === 'csv'
    ? exportPayloadToCsv(data)
    : JSON.stringify({ generatedAt: iso(now), requestUid: reqRow.request_uid, ...data }, null, 2);

  const nowIso = iso(now);
  await env.DB.prepare(
    'UPDATE dsar_export_tokens SET downloaded_at = ?, download_count = download_count + 1 WHERE id = ?',
  ).bind(nowIso, tokRow.id).run();

  await recordDsarStepAudit(env, {
    step: 'dsar_export_downloaded',
    subjectId: reqRow.subject_id,
    actorType: 'consumer',
    source: reqRow.source,
    details: { requestUid: reqRow.request_uid, tokenId: tokRow.token_id, format: tokRow.format },
  }, now);

  const ext = tokRow.format === 'csv' ? 'csv' : 'json';
  const contentType = tokRow.format === 'csv'
    ? 'text/csv; charset=utf-8'
    : 'application/json; charset=utf-8';

  return {
    status: 200,
    raw: payloadText,
    headers: {
      'content-type': contentType,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-disposition': `attachment; filename="dsar-export-${reqRow.request_uid}.${ext}"`,
      'x-dsar-token-id': tokRow.token_id,
    },
  };
}

// ---- Correction ----

export async function applyDsarCorrection(env, requestUid, body = {}, now = Date.now()) {
  if (!UID_RE.test(String(requestUid ?? ''))) return { status: 400, body: { error: 'invalid-request-uid' } };
  const row = await env.DB.prepare('SELECT * FROM dsar_requests WHERE request_uid = ?').bind(requestUid).first();
  if (!row) return { status: 404, body: { error: 'not-found' } };
  if (row.request_type !== 'correction') return { status: 409, body: { error: 'wrong-request-type', requestType: row.request_type } };
  if (!['verified', 'in_progress'].includes(row.status)) {
    return { status: 409, body: { error: 'request-not-verified', status: row.status } };
  }

  const norm = normalizeContact(body.contact);
  if (!norm) return { status: 400, body: { error: 'contact-required-for-correction' } };

  const incoming = body.corrections ?? safeJsonParse(row.correction_payload_json, null);
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return { status: 400, body: { error: 'invalid-corrections' } };
  }
  const updates = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (!CORRECTABLE_FIELD_SET.has(k)) return { status: 400, body: { error: 'invalid-correction-field', field: k } };
    if (typeof v !== 'string' || v.trim().length === 0 || v.length > 200) {
      return { status: 400, body: { error: 'invalid-correction-value', field: k } };
    }
    updates[k] = v.trim();
  }
  const fields = Object.keys(updates);
  if (fields.length === 0) return { status: 400, body: { error: 'no-correction-fields' } };

  const leads = await findSubjectLeads(env, { contact: norm.value, contactChannel: norm.channel });
  const activeLeads = leads.filter((l) => !String(l.email ?? '').startsWith(PSEUDONYM_PREFIX));
  const setClause = fields.map((f) => f + ' = ?').join(', ');
  const values = fields.map((f) => updates[f]);

  let updatedLeadCount = 0;
  for (const l of activeLeads) {
    const r = await env.DB.prepare(`UPDATE leads SET ${setClause} WHERE id = ?`).bind(...values, l.id).run();
    updatedLeadCount += Number(r?.meta?.changes ?? 0);
  }

  const nowIso = iso(now);
  const summary = { updatedLeadCount, correctedFields: fields };
  await env.DB.prepare(
    `UPDATE dsar_requests
     SET status = 'fulfilled', fulfillment_summary_json = ?, completed_at = ?, updated_at = ?
     WHERE id = ?`,
  ).bind(JSON.stringify(summary), nowIso, nowIso, row.id).run();

  await recordDsarStepAudit(env, {
    step: 'dsar_correction_applied',
    subjectId: row.subject_id,
    actorType: 'owner',
    actorId: typeof body.actorId === 'string' && ACTOR_RE.test(body.actorId) && !containsRawPii(body.actorId) ? body.actorId : 'owner_opaque',
    source: row.source,
    details: { requestUid, updatedLeadCount, correctedFields: fields },
  }, now);

  const updated = await env.DB.prepare('SELECT * FROM dsar_requests WHERE id = ?').bind(row.id).first();
  return { status: 200, body: { ok: true, request: formatRequestRow(updated, now), summary } };
}

// ---- Erasure / Pseudonymization + Legal Exceptions + Contractor Notices ----

const LEAD_SCRUB_SQL = `UPDATE leads SET ${leadScrubFields} WHERE id = ? AND email NOT LIKE '${PSEUDONYM_PREFIX}%'`;

/**
 * Execute DSAR erasure:
 * - Scrubs raw PII from matching leads rows into F16 TCPA consent-proof stubs ('erased:' || id).
 * - Purges consent_ledger_contacts and appends 'erasure' stub to consent_ledger via eraseConsentSubject.
 * - Never mutates append-only tables.
 * - Records reviewed legal-exception codes.
 * - Creates contractor deletion notices for every contractor that received the subject's leads.
 * - Logs every step to F11 with zero raw PII.
 */
export async function executeDsarErasure(env, requestUid, body = {}, now = Date.now(), opts = {}) {
  if (!UID_RE.test(String(requestUid ?? ''))) return { status: 400, body: { error: 'invalid-request-uid' } };
  const row = await env.DB.prepare('SELECT * FROM dsar_requests WHERE request_uid = ?').bind(requestUid).first();
  if (!row) return { status: 404, body: { error: 'not-found' } };
  if (row.request_type !== 'erasure') return { status: 409, body: { error: 'wrong-request-type', requestType: row.request_type } };
  if (!['verified', 'in_progress'].includes(row.status)) {
    return { status: 409, body: { error: 'request-not-verified', status: row.status } };
  }

  const extraExceptions = Array.isArray(body.exceptionCodes) ? body.exceptionCodes : [];
  for (const code of extraExceptions) {
    if (typeof code !== 'string' || !DSAR_LEGAL_EXCEPTIONS[code]) {
      return { status: 400, body: { error: 'unknown-exception-code', code } };
    }
  }
  const exceptionNotes = body.exceptionNotes == null ? null : String(body.exceptionNotes).trim();
  if (exceptionNotes && (exceptionNotes.length > 500 || containsRawPii(exceptionNotes))) {
    return { status: 400, body: { error: 'invalid-exception-notes' } };
  }

  const rawContact = typeof body.contact === 'string' ? body.contact : (await unseal(env, row.contact_enc).catch(() => null));
  const norm = rawContact ? normalizeContact(rawContact) : null;
  // Verify the mapped retention evidence before any erasure write. A missing
  // DNC store must not fail only after other records have been scrubbed.
  const dnc = await env.DB.prepare('SELECT 1 AS x FROM internal_dnc WHERE subject_id = ? LIMIT 1')
    .bind(row.subject_id).first();
  const leads = norm ? await findSubjectLeads(env, { contact: norm.value, contactChannel: norm.channel }) : [];
  const leadIds = leads.map((l) => l.id);

  // Discover contractors that received these leads before scrubbing
  const contractorLeadMap = new Map(); // contractorId -> { tenantId, leadIds: Set }
  let bookingCount = 0;
  if (leadIds.length > 0) {
    const ph = leadIds.map(() => '?').join(',');
    const [bkRes, evRes] = await Promise.all([
      env.DB.prepare(`SELECT lead_id, tenant_id, contractor_id FROM bookings WHERE lead_id IN (${ph})`).bind(...leadIds).all(),
      env.DB.prepare(`SELECT lead_id, tenant_id, meta FROM lead_events WHERE lead_id IN (${ph})`).bind(...leadIds).all(),
    ]);
    const bks = bkRes.results ?? [];
    bookingCount = bks.length;
    for (const b of bks) {
      if (b.contractor_id != null) {
        if (!contractorLeadMap.has(b.contractor_id)) {
          contractorLeadMap.set(b.contractor_id, { tenantId: b.tenant_id ?? null, leadIds: new Set() });
        }
        contractorLeadMap.get(b.contractor_id).leadIds.add(b.lead_id);
      }
    }
    for (const ev of evRes.results ?? []) {
      const m = safeJsonParse(ev.meta, null);
      const cid = Number.isInteger(m?.contractorId) ? m.contractorId : Number.isInteger(m?.contractor_id) ? m.contractor_id : null;
      if (cid != null) {
        if (!contractorLeadMap.has(cid)) {
          contractorLeadMap.set(cid, { tenantId: ev.tenant_id ?? null, leadIds: new Set() });
        }
        contractorLeadMap.get(cid).leadIds.add(ev.lead_id);
      }
    }
  }

  // Do not partially fulfill a request while any inquiry is on legal hold.
  let scrubbedInquiries = 0;
  if (await hasInquiries(env.DB)) {
    const changed = await env.DB.prepare(`UPDATE project_inquiries
      SET subject_id=NULL,email_enc=NULL,question_enc=NULL,ip_hash=NULL,submission_hash=NULL,erased_at=?
      WHERE subject_id=? AND erased_at IS NULL AND legal_hold=0 AND NOT EXISTS (
        SELECT 1 FROM project_inquiries WHERE subject_id=? AND legal_hold=1
      )`).bind(iso(now), row.subject_id, row.subject_id).run();
    const held = await env.DB.prepare('SELECT 1 FROM project_inquiries WHERE subject_id=? LIMIT 1')
      .bind(row.subject_id).first();
    if (held) return { status: 409, body: { error: 'inquiry-review-required' } };
    scrubbedInquiries = Number(changed.meta.changes);
  }

  // 1. Pseudonymize matching leads in place (F16 consent-proof stub)
  let scrubbedLeads = 0;
  for (const id of leadIds) {
    const r = await env.DB.prepare(LEAD_SCRUB_SQL).bind(id).run();
    scrubbedLeads += Number(r?.meta?.changes ?? 0);
  }

  // 2. Purge sealed contacts in consent_ledger_contacts + append 'erasure' stub to consent_ledger
  const consentRes = await eraseConsentSubject(env, { subjectId: row.subject_id, reason: 'dsar_erasure' }, now);
  const consentBody = consentRes.body ?? {};

  // 3. Clear sealed contact_enc & correction_payload_json on dsar_requests for this subject
  const nowIso = iso(now);
  await env.DB.prepare(
    'UPDATE dsar_requests SET contact_enc = NULL, correction_payload_json = NULL, updated_at = ? WHERE subject_id = ?',
  ).bind(nowIso, row.subject_id).run();

  // 4. Create contractor deletion notices
  const notices = [];
  for (const [contractorId, info] of contractorLeadMap.entries()) {
    const cLeadIds = [...info.leadIds].sort((a, b) => a - b);
    await env.DB.prepare(
      `INSERT OR IGNORE INTO dsar_contractor_notices (
        request_id, contractor_id, tenant_id, subject_id, notice_type, status, delivery_channel, sent_at, lead_ids_json
      ) VALUES (?, ?, ?, ?, 'erasure', 'sent', 'email', ?, ?)`,
    ).bind(row.id, contractorId, info.tenantId, row.subject_id, nowIso, JSON.stringify(cLeadIds)).run();

    const nRow = await env.DB.prepare(
      'SELECT * FROM dsar_contractor_notices WHERE request_id = ? AND contractor_id = ?',
    ).bind(row.id, contractorId).first();

    if (opts?.contractorNotifier && typeof opts.contractorNotifier === 'function') {
      await opts.contractorNotifier({
        noticeId: nRow.id,
        requestUid,
        contractorId,
        tenantId: info.tenantId,
        subjectId: row.subject_id,
        leadIds: cLeadIds,
        noticeType: 'erasure',
      });
    }

    notices.push(formatNoticeRow(nRow));
    await recordDsarStepAudit(env, {
      step: 'dsar_contractor_notice_sent',
      subjectId: row.subject_id,
      actorType: 'system',
      source: row.source,
      details: { requestUid, noticeId: nRow.id, contractorId, leadCount: cLeadIds.length, noticeType: 'erasure' },
    }, now);
  }

  // 5. Compute applied legal exceptions
  const appliedExceptions = new Set(extraExceptions);
  appliedExceptions.add('ccpa_audit_log_retention');
  if (scrubbedLeads > 0 || (consentBody.retainedStubIds?.length ?? 0) > 0) {
    appliedExceptions.add('tcpa_consent_proof_stub');
  }
  if (bookingCount > 0) appliedExceptions.add('legal_obligation_tax_billing');

  const emailHash = norm?.channel === 'email' ? await hashEmail(env, norm.value) : (row.contact_channel === 'email' ? row.contact_hash : null);
  if (emailHash) {
    const supp = await env.DB.prepare('SELECT 1 AS x FROM suppressions WHERE email_hash = ?').bind(emailHash).first();
    if (supp) appliedExceptions.add('can_spam_suppression');
  }
  if (dnc) appliedExceptions.add('tcpa_internal_dnc');

  const exceptionList = [...appliedExceptions].sort();
  const summary = {
    scrubbedLeads,
    scrubbedInquiries,
    purgedConsentContacts: Number(consentBody.purgedContacts ?? 0),
    retainedConsentStubCount: consentBody.retainedStubIds?.length ?? 0,
    erasureEventCount: consentBody.erasureEventIds?.length ?? 0,
    contractorNoticesSent: notices.length,
    appliedExceptions: exceptionList,
  };

  await env.DB.prepare(
    `UPDATE dsar_requests
     SET status = 'fulfilled', exception_codes_json = ?, exception_notes = ?,
         fulfillment_summary_json = ?, completed_at = ?, updated_at = ?
     WHERE id = ?`,
  ).bind(JSON.stringify(exceptionList), exceptionNotes, JSON.stringify(summary), nowIso, nowIso, row.id).run();

  await recordDsarStepAudit(env, {
    step: 'dsar_erasure_fulfilled',
    subjectId: row.subject_id,
    actorType: 'owner',
    actorId: typeof body.actorId === 'string' && ACTOR_RE.test(body.actorId) && !containsRawPii(body.actorId) ? body.actorId : 'owner_opaque',
    source: row.source,
    details: { requestUid, ...summary },
  }, now);

  const updated = await env.DB.prepare('SELECT * FROM dsar_requests WHERE id = ?').bind(row.id).first();
  return { status: 200, body: { ok: true, request: formatRequestRow(updated, now), summary, contractorNotices: notices } };
}

function formatNoticeRow(n) {
  return {
    id: n.id,
    requestId: n.request_id,
    contractorId: n.contractor_id,
    tenantId: n.tenant_id ?? null,
    subjectId: n.subject_id,
    noticeType: n.notice_type,
    status: n.status,
    deliveryChannel: n.delivery_channel,
    sentAt: n.sent_at,
    acknowledgedAt: n.acknowledged_at ?? null,
    ackActor: n.ack_actor ?? null,
    ackNotes: n.ack_notes ?? null,
    leadIds: safeJsonParse(n.lead_ids_json, []),
  };
}

/**
 * Record contractor acknowledgement of a DSAR deletion/correction notice.
 */
export async function acknowledgeContractorNotice(env, noticeId, body = {}, now = Date.now()) {
  const id = Number(noticeId);
  if (!Number.isInteger(id) || id <= 0) return { status: 400, body: { error: 'invalid-notice-id' } };

  const actor = typeof body.actorId === 'string' ? body.actorId.trim() : 'contractor_opaque';
  if (!ACTOR_RE.test(actor) || containsRawPii(actor)) {
    return { status: 400, body: { error: 'invalid-actor-id' } };
  }
  const notes = body.notes == null ? null : String(body.notes).trim();
  if (notes && (notes.length > 500 || containsRawPii(notes))) {
    return { status: 400, body: { error: 'invalid-notes' } };
  }

  const nRow = await env.DB.prepare('SELECT * FROM dsar_contractor_notices WHERE id = ?').bind(id).first();
  if (!nRow) return { status: 404, body: { error: 'notice-not-found' } };

  const nowIso = iso(now);
  await env.DB.prepare(
    `UPDATE dsar_contractor_notices
     SET status = 'acknowledged', acknowledged_at = ?, ack_actor = ?, ack_notes = ?
     WHERE id = ?`,
  ).bind(nowIso, actor, notes, id).run();

  await recordDsarStepAudit(env, {
    step: 'dsar_contractor_notice_acked',
    subjectId: nRow.subject_id,
    actorType: 'contractor',
    actorId: actor,
    details: { noticeId: id, contractorId: nRow.contractor_id, requestId: nRow.request_id },
  }, now);

  const updated = await env.DB.prepare('SELECT * FROM dsar_contractor_notices WHERE id = ?').bind(id).first();
  return { status: 200, body: { ok: true, notice: formatNoticeRow(updated) } };
}

// ---- Owner Queue & Alerts ----

export async function listDsarQueue(env, query = {}, now = Date.now()) {
  const where = [];
  const args = [];

  if (query.status) {
    if (!STATUS_SET.has(query.status)) return { status: 400, body: { error: 'invalid-status' } };
    where.push('status = ?');
    args.push(query.status);
  }
  if (query.requestType) {
    if (!REQUEST_TYPE_SET.has(query.requestType)) return { status: 400, body: { error: 'invalid-request-type' } };
    where.push('request_type = ?');
    args.push(query.requestType);
  }
  if (query.subjectId) {
    where.push('subject_id = ?');
    args.push(String(query.subjectId).trim());
  }

  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 200);
  const sql = 'SELECT * FROM dsar_requests ' + (where.length ? 'WHERE ' + where.join(' AND ') + ' ' : '') + 'ORDER BY due_at ASC, id ASC LIMIT ?';
  const { results } = await env.DB.prepare(sql).bind(...args, limit).all();

  let items = (results ?? []).map((r) => formatRequestRow(r, now));
  if (query.alertLevel) {
    items = items.filter((it) => it.clock.alertLevel === query.alertLevel);
  }

  const stats = {
    total: items.length,
    open: 0,
    overdue: 0,
    urgent5d: 0,
    warning15d: 0,
    pendingVerification: 0,
    fulfilled: 0,
  };
  for (const it of items) {
    if (!TERMINAL_STATUS_SET.has(it.status)) stats.open++;
    if (it.status === 'pending_verification') stats.pendingVerification++;
    if (it.status === 'fulfilled') stats.fulfilled++;
    if (it.clock.alertLevel === 'overdue') stats.overdue++;
    if (it.clock.alertLevel === 'urgent_5d') stats.urgent5d++;
    if (it.clock.alertLevel === 'warning_15d') stats.warning15d++;
  }

  return { status: 200, body: { ok: true, requests: items, stats } };
}

export async function getDsarRequest(env, requestUid, now = Date.now()) {
  if (!UID_RE.test(String(requestUid ?? ''))) return { status: 400, body: { error: 'invalid-request-uid' } };
  const row = await env.DB.prepare('SELECT * FROM dsar_requests WHERE request_uid = ?').bind(requestUid).first();
  if (!row) return { status: 404, body: { error: 'not-found' } };

  const [nRes, tRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM dsar_contractor_notices WHERE request_id = ? ORDER BY id ASC').bind(row.id).all(),
    env.DB.prepare(
      'SELECT token_id, format, payload_hash, expires_at, created_at, downloaded_at, download_count, revoked_at FROM dsar_export_tokens WHERE request_id = ? ORDER BY id DESC',
    ).bind(row.id).all(),
  ]);

  return {
    status: 200,
    body: {
      ok: true,
      request: formatRequestRow(row, now),
      contractorNotices: (nRes.results ?? []).map(formatNoticeRow),
      exports: (tRes.results ?? []).map((t) => ({
        tokenId: t.token_id,
        format: t.format,
        payloadHash: t.payload_hash,
        expiresAt: t.expires_at,
        createdAt: t.created_at,
        downloadedAt: t.downloaded_at ?? null,
        downloadCount: Number(t.download_count ?? 0),
        revokedAt: t.revoked_at ?? null,
      })),
    },
  };
}

export async function listDsarAlerts(env, now = Date.now()) {
  const { results } = await env.DB.prepare(
    `SELECT * FROM dsar_requests
     WHERE status NOT IN ('fulfilled', 'unverifiable', 'denied_exception', 'rejected')
     ORDER BY due_at ASC, id ASC`,
  ).all();

  const overdue = [];
  const urgent5d = [];
  const warning15d = [];
  for (const r of results ?? []) {
    const item = formatRequestRow(r, now);
    if (item.clock.alertLevel === 'overdue') overdue.push(item);
    else if (item.clock.alertLevel === 'urgent_5d') urgent5d.push(item);
    else if (item.clock.alertLevel === 'warning_15d') warning15d.push(item);
  }
  return {
    status: 200,
    body: {
      ok: true,
      generatedAt: iso(now),
      counts: { overdue: overdue.length, urgent5d: urgent5d.length, warning15d: warning15d.length },
      overdue,
      urgent5d,
      warning15d,
    },
  };
}

// ---- HTTP Route Handler (dl-leads service binding) ----

export async function handleDsarRoute(request, env, url, now = Date.now()) {
  if (!url.pathname.startsWith('/dsar/')) return null;

  const method = request.method;
  const isRead = method === 'GET' || method === 'HEAD';
  const actorHeader = request.headers.get('x-dsar-actor-id') ?? undefined;

  // GET /dsar/data-map
  if (url.pathname === '/dsar/data-map') {
    if (!isRead) return jsonRes({ error: 'method-not-allowed' }, 405);
    const res = jsonRes({ ok: true, dataMap: DSAR_DATA_MAP, legalExceptions: Object.values(DSAR_LEGAL_EXCEPTIONS) });
    return method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
  }

  // GET /dsar/alerts
  if (url.pathname === '/dsar/alerts') {
    if (!isRead) return jsonRes({ error: 'method-not-allowed' }, 405);
    const r = await listDsarAlerts(env, now);
    const res = jsonRes(r.body, r.status);
    return method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
  }

  // GET /dsar/exports/download?token=...
  if (url.pathname === '/dsar/exports/download') {
    if (!isRead) return jsonRes({ error: 'method-not-allowed' }, 405);
    const token = url.searchParams.get('token') ?? '';
    const r = await verifyAndDownloadDsarExport(env, token, {}, now);
    if (r.raw !== undefined) {
      return method === 'HEAD'
        ? new Response(null, { status: r.status, headers: r.headers })
        : new Response(r.raw, { status: r.status, headers: r.headers });
    }
    return jsonRes(r.body, r.status);
  }

  // GET|POST /dsar/requests
  if (url.pathname === '/dsar/requests') {
    if (isRead) {
      const r = await listDsarQueue(env, {
        status: url.searchParams.get('status') || undefined,
        requestType: url.searchParams.get('requestType') || undefined,
        alertLevel: url.searchParams.get('alertLevel') || undefined,
        subjectId: url.searchParams.get('subjectId') || undefined,
        limit: url.searchParams.get('limit') || undefined,
      }, now);
      const res = jsonRes(r.body, r.status);
      return method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
    }
    if (method === 'POST') {
      const body = await request.json().catch(() => null);
      if (body && actorHeader && !body.actorId) body.actorId = actorHeader;
      const r = await createDsarRequest(env, body, now);
      return jsonRes(r.body, r.status);
    }
    return jsonRes({ error: 'method-not-allowed' }, 405);
  }

  // POST /dsar/notices/:id/ack
  const noticeMatch = url.pathname.match(/^\/dsar\/notices\/(\d+)\/ack$/);
  if (noticeMatch) {
    if (method !== 'POST') return jsonRes({ error: 'method-not-allowed' }, 405);
    const body = await request.json().catch(() => ({}));
    if (body && actorHeader && !body.actorId) body.actorId = actorHeader;
    const r = await acknowledgeContractorNotice(env, noticeMatch[1], body, now);
    return jsonRes(r.body, r.status);
  }

  // /dsar/requests/:uid[/action]
  const reqMatch = url.pathname.match(/^\/dsar\/requests\/([^/]+)(?:\/([^/]+))?$/);
  if (reqMatch) {
    const [, uid, action] = reqMatch;
    if (action === 'reviewed-erasure') return reviewedErasureRoute(request, env, uid, now);
    if (action === 'account-erasure-plan') return reviewedErasureRoute(request, env, uid, now, 'plan');
    if (action === 'account-erasure-apply') return reviewedErasureRoute(request, env, uid, now, 'apply');
    if (action === 'account-erasure-finish') return reviewedErasureRoute(request, env, uid, now, 'finish');
    if (action === 'export-snapshot' || action === 'export-snapshot-check') {
      return isolatedExportSnapshot(request, env, uid, action === 'export-snapshot-check');
    }
    if (!action) {
      if (!isRead) return jsonRes({ error: 'method-not-allowed' }, 405);
      const r = await getDsarRequest(env, uid, now);
      const res = jsonRes(r.body, r.status);
      return method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res;
    }
    if (method !== 'POST') return jsonRes({ error: 'method-not-allowed' }, 405);
    const body = await request.json().catch(() => ({}));
    if (body && actorHeader && !body.actorId) body.actorId = actorHeader;
    if (action === 'verify') {
      const r = await verifyDsarRequest(env, uid, body, now);
      return jsonRes(r.body, r.status);
    }
    if (action === 'unverifiable') {
      const r = await markDsarUnverifiable(env, uid, body, now);
      return jsonRes(r.body, r.status);
    }
    if (action === 'extend') {
      const r = await extendDsarRequest(env, uid, body, now);
      return jsonRes(r.body, r.status);
    }
    if (action === 'export') {
      const r = await createDsarExport(env, uid, body, now);
      return jsonRes(r.body, r.status);
    }
    if (action === 'correct') {
      const r = await applyDsarCorrection(env, uid, body, now);
      return jsonRes(r.body, r.status);
    }
    if (action === 'erase') {
      if (env.DSAR_ERASURE_SCOPE === 'isolated-synthetic') return jsonRes({ error: 'review-required' }, 409);
      const r = await executeDsarErasure(env, uid, body, now);
      return jsonRes(r.body, r.status);
    }
    return jsonRes({ error: 'not-found' }, 404);
  }

  return jsonRes({ error: 'not-found' }, 404);
}
