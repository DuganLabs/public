// T13 (greenput F11): Append-only SHA-256 hash-chained compliance audit log in dl-leads (migration 0018).
// - Every entry links to the previous entry via prev_hash -> entry_hash (SHA-256 over canonical fields).
// - Tamper-detecting verifier recomputes the full chain from genesis and flags any modified, deleted, or reordered row.
// - Strict zero-PII enforcement: pseudonymous subject_id and opaque actor_id only; rejects raw email/phone/IP/PII keys.
// - Retention floor >= 24 months from recorded_at (CCPA / F16).
import { iso, sha256 } from './ledger.js';

export const AUDIT_GENESIS_HASH = '0'.repeat(64);
export const MIN_AUDIT_RETENTION_MONTHS = 24;

export const AUDIT_EVENT_CATEGORIES = Object.freeze([
  'consent_grant',
  'consent_revoke',
  'gate_allow',
  'gate_deny',
  'lead_shared',
  'dsar_step',
  'admin_action',
  'unsubscribe',
  'suppression',
  'bounce',
  'complaint',
]);

export const AUDIT_ACTOR_TYPES = Object.freeze([
  'system',
  'owner',
  'admin',
  'consumer',
  'contractor',
  'webhook',
]);

export const AUDIT_CHANNELS = Object.freeze(['call', 'sms', 'email', 'web', 'all']);

const CATEGORY_SET = new Set(AUDIT_EVENT_CATEGORIES);
const ACTOR_TYPE_SET = new Set(AUDIT_ACTOR_TYPES);
const CHANNEL_SET = new Set(AUDIT_CHANNELS);

const SUBJECT_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const ACTOR_ID_RE = /^[A-Za-z0-9._:-]{0,128}$/;
const ACTION_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;
const SELLER_RE = /^[A-Za-z0-9._:-]{0,128}$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;

const FORBIDDEN_PII_KEYS = new Set([
  'email',
  'e_mail',
  'phone',
  'phone_number',
  'phonenumber',
  'mobile',
  'tel',
  'telephone',
  'ip',
  'ip_address',
  'ipaddress',
  'client_ip',
  'name',
  'full_name',
  'fullname',
  'first_name',
  'firstname',
  'last_name',
  'lastname',
  'address',
  'street',
  'street_address',
  'ssn',
  'dob',
  'birth_date',
  'contact',
  'raw_contact',
  'message_body',
  'raw_body',
]);

const RAW_EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PSEUDO_SUB_RE = /^sub_[0-9a-f]{64}$/;
const UUID_TOKEN_RE = /^(?:ret_)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RAW_PHONE_RE = /(?:^|[^0-9a-fA-F])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?:$|[^0-9a-fA-F])/;
const RAW_E164_RE = /^\+\d{7,15}$/;
const RAW_IPV4_RE = /(?:^|[^\d])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:$|[^\d])/;
const RAW_IPV6_RE = /(?:^|\s)(?:[0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{1,4}(?:$|\s)/;

const PRIVATE_JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

const reply = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...PRIVATE_JSON_HEADERS, ...extraHeaders } });

/** Add calendar months in UTC, clamping end-of-month days (e.g. Feb 29 + 24m -> Feb 28). */
export function addMonthsUtcIso(ms, months = MIN_AUDIT_RETENTION_MONTHS) {
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + months;
  const day = d.getUTCDate();
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = d.getUTCSeconds();
  const millis = d.getUTCMilliseconds();
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay, hours, minutes, seconds, millis)).toISOString();
}

/** Detect raw email, phone, or IP addresses in a string. */
export function containsRawPii(value) {
  if (typeof value !== 'string' || !value) return false;
  if (PSEUDO_SUB_RE.test(value.trim())) return false;
  if (UUID_TOKEN_RE.test(value.trim())) return false;
  if (value.includes('@') && RAW_EMAIL_RE.test(value)) return true;
  if (RAW_E164_RE.test(value.trim())) return true;
  if (RAW_PHONE_RE.test(value)) return true;
  if (RAW_IPV4_RE.test(value)) return true;
  if (RAW_IPV6_RE.test(value)) return true;
  return false;
}

/** Recursively validate a details value contains no forbidden PII keys or raw PII strings. */
export function hasRawPiiInDetails(value, depth = 0) {
  if (depth > 8) return true;
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return false;
  if (typeof value === 'string') return containsRawPii(value);
  if (Array.isArray(value)) {
    return value.some((item) => hasRawPiiInDetails(item, depth + 1));
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_PII_KEYS.has(String(k).trim().toLowerCase())) return true;
      if (hasRawPiiInDetails(v, depth + 1)) return true;
    }
    return false;
  }
  return true;
}

/** Deterministic sorted-key JSON serialization for stable SHA-256 hashing. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

/** Compute the deterministic SHA-256 entry_hash for an audit log row. */
export async function computeAuditEntryHash(entry) {
  const payload = canonicalJson({
    prev_hash: String(entry.prev_hash),
    event_category: String(entry.event_category),
    event_action: String(entry.event_action),
    subject_id: String(entry.subject_id),
    actor_type: String(entry.actor_type ?? 'system'),
    actor_id: String(entry.actor_id ?? ''),
    channel: entry.channel ?? null,
    seller_id: String(entry.seller_id ?? ''),
    consent_record_id: entry.consent_record_id ?? null,
    lead_id: entry.lead_id ?? null,
    contractor_id: entry.contractor_id ?? null,
    source: entry.source ?? null,
    details_json: String(entry.details_json ?? '{}'),
    recorded_at: String(entry.recorded_at),
    retention_until: String(entry.retention_until),
  });
  return sha256(payload);
}

function formatEntry(row) {
  let details = {};
  try {
    details = row.details_json ? JSON.parse(row.details_json) : {};
  } catch {
    details = {};
  }
  return {
    id: row.id,
    eventCategory: row.event_category,
    eventAction: row.event_action,
    subjectId: row.subject_id,
    actorType: row.actor_type,
    actorId: row.actor_id,
    channel: row.channel ?? null,
    sellerId: row.seller_id,
    consentRecordId: row.consent_record_id ?? null,
    leadId: row.lead_id ?? null,
    contractorId: row.contractor_id ?? null,
    source: row.source ?? null,
    details,
    recordedAt: row.recorded_at,
    retentionUntil: row.retention_until,
    prevHash: row.prev_hash,
    entryHash: row.entry_hash,
  };
}

function parseOptionalInt(v) {
  if (v == null || v === '') return { ok: true, value: null };
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) return { ok: false, value: null };
  return { ok: true, value: n };
}

/**
 * Append a hash-chained entry to compliance_audit_log.
 * Fails closed on invalid category/action, raw PII in any field, or retention_until < 24 months.
 */
export async function appendAuditEntry(env, body, now = Date.now()) {
  return writeAuditEntry(env, body, now);
}

async function writeAuditEntry(env, body, now, batch) {
  if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid-body' } };

  const eventCategory = typeof body.eventCategory === 'string' ? body.eventCategory.trim().toLowerCase() : '';
  if (!CATEGORY_SET.has(eventCategory)) return { status: 400, body: { error: 'invalid-event-category' } };

  const eventAction = typeof body.eventAction === 'string' ? body.eventAction.trim().toLowerCase() : '';
  if (!ACTION_RE.test(eventAction)) return { status: 400, body: { error: 'invalid-event-action' } };

  const subjectId = typeof body.subjectId === 'string' ? body.subjectId.trim() : '';
  if (!SUBJECT_RE.test(subjectId)) return { status: 400, body: { error: 'invalid-subject-id' } };
  if (containsRawPii(subjectId)) return { status: 400, body: { error: 'pii-not-allowed' } };

  const actorType = body.actorType == null || body.actorType === '' ? 'system' : String(body.actorType).trim().toLowerCase();
  if (!ACTOR_TYPE_SET.has(actorType)) return { status: 400, body: { error: 'invalid-actor-type' } };

  const actorId = body.actorId == null ? '' : String(body.actorId).trim();
  if (containsRawPii(actorId)) return { status: 400, body: { error: 'pii-not-allowed' } };
  if (!ACTOR_ID_RE.test(actorId)) return { status: 400, body: { error: 'invalid-actor-id' } };

  const channel = body.channel == null || body.channel === '' ? null : String(body.channel).trim().toLowerCase();
  if (channel !== null && !CHANNEL_SET.has(channel)) return { status: 400, body: { error: 'invalid-channel' } };

  const sellerId = body.sellerId == null ? '' : String(body.sellerId).trim();
  if (containsRawPii(sellerId)) return { status: 400, body: { error: 'pii-not-allowed' } };
  if (!SELLER_RE.test(sellerId)) return { status: 400, body: { error: 'invalid-seller-id' } };

  const consentRecordIdCheck = parseOptionalInt(body.consentRecordId);
  if (!consentRecordIdCheck.ok) return { status: 400, body: { error: 'invalid-consent-record-id' } };

  const leadIdCheck = parseOptionalInt(body.leadId);
  if (!leadIdCheck.ok) return { status: 400, body: { error: 'invalid-lead-id' } };

  const contractorIdCheck = parseOptionalInt(body.contractorId);
  if (!contractorIdCheck.ok) return { status: 400, body: { error: 'invalid-contractor-id' } };

  const source = body.source == null || body.source === '' ? null : String(body.source).trim().toLowerCase();
  if (source !== null && !SOURCE_RE.test(source)) return { status: 400, body: { error: 'invalid-source' } };

  const detailsObj = body.details == null ? {} : body.details;
  if (typeof detailsObj !== 'object' || Array.isArray(detailsObj)) {
    return { status: 400, body: { error: 'invalid-details' } };
  }
  if (hasRawPiiInDetails(detailsObj)) {
    return { status: 400, body: { error: 'pii-not-allowed' } };
  }
  const detailsJson = canonicalJson(detailsObj);
  if (detailsJson.length > 8192) return { status: 400, body: { error: 'details-too-large' } };

  const recordedAt = iso(now);
  const minRetentionIso = addMonthsUtcIso(now, MIN_AUDIT_RETENTION_MONTHS);
  const minRetentionMs = Date.parse(minRetentionIso);

  let retentionUntil = minRetentionIso;
  if (body.retentionUntil != null && body.retentionUntil !== '') {
    const parsedMs = Date.parse(String(body.retentionUntil));
    if (Number.isNaN(parsedMs)) return { status: 400, body: { error: 'invalid-retention-until' } };
    if (parsedMs < minRetentionMs) return { status: 400, body: { error: 'retention-too-short', minRetentionUntil: minRetentionIso } };
    retentionUntil = new Date(parsedMs).toISOString();
  } else if (body.retentionMonths != null) {
    const months = Number(body.retentionMonths);
    if (!Number.isInteger(months) || months < MIN_AUDIT_RETENTION_MONTHS || months > 120) {
      return { status: 400, body: { error: 'retention-too-short', minRetentionMonths: MIN_AUDIT_RETENTION_MONTHS } };
    }
    retentionUntil = addMonthsUtcIso(now, months);
  }

  // Bounded retry on UNIQUE(prev_hash) conflict serializes concurrent writers and prevents chain forks.
  for (let attempt = 0; attempt < 5; attempt++) {
    const latest = await env.DB.prepare(
      'SELECT entry_hash FROM compliance_audit_log ORDER BY id DESC LIMIT 1',
    ).first();
    const prevHash = latest?.entry_hash ?? AUDIT_GENESIS_HASH;

    const rowFields = {
      prev_hash: prevHash,
      event_category: eventCategory,
      event_action: eventAction,
      subject_id: subjectId,
      actor_type: actorType,
      actor_id: actorId,
      channel,
      seller_id: sellerId,
      consent_record_id: consentRecordIdCheck.value,
      lead_id: leadIdCheck.value,
      contractor_id: contractorIdCheck.value,
      source,
      details_json: detailsJson,
      recorded_at: recordedAt,
      retention_until: retentionUntil,
    };
    const entryHash = await computeAuditEntryHash(rowFields);

    try {
      const insert = env.DB.prepare(
        `INSERT INTO compliance_audit_log (
          event_category, event_action, subject_id, actor_type, actor_id,
          channel, seller_id, consent_record_id, lead_id, contractor_id,
          source, details_json, recorded_at, retention_until, prev_hash, entry_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        rowFields.event_category,
        rowFields.event_action,
        rowFields.subject_id,
        rowFields.actor_type,
        rowFields.actor_id,
        rowFields.channel,
        rowFields.seller_id,
        rowFields.consent_record_id,
        rowFields.lead_id,
        rowFields.contractor_id,
        rowFields.source,
        rowFields.details_json,
        rowFields.recorded_at,
        rowFields.retention_until,
        rowFields.prev_hash,
        entryHash,
      );
      const res = batch ? (await env.DB.batch([...batch, insert])).at(-1) : await insert.run();

      const id = res?.meta?.last_row_id ?? null;
      return {
        status: 201,
        body: {
          ok: true,
          id,
          entry: formatEntry({ id, ...rowFields, entry_hash: entryHash }),
        },
      };
    } catch (e) {
      if (attempt < 4 && /UNIQUE constraint failed:.*prev_hash/i.test(String(e?.message ?? ''))) {
        continue;
      }
      throw e;
    }
  }
  return { status: 409, body: { error: 'audit-chain-contention' } };
}

/**
 * Best-effort internal hook for existing workflows when running against partial/legacy test schemas.
 * On any migrated DB (migration 0018 present), writes normally and surfaces real errors.
 */
export async function appendAuditEntrySafe(env, body, now = Date.now()) {
  if (!env?.DB) return null;
  try {
    return await appendAuditEntry(env, body, now);
  } catch (e) {
    if (/no such table:s*compliance_audit_log/i.test(String(e?.message ?? ''))) return null;
    throw e;
  }
}

const CONSENT_EVENT_TO_CATEGORY = Object.freeze({
  grant: 'consent_grant',
  're-consent': 'consent_grant',
  revoke: 'consent_revoke',
  expire: 'consent_revoke',
  unsubscribe: 'unsubscribe',
  suppression: 'suppression',
  bounce: 'bounce',
  complaint: 'complaint',
  erasure: 'dsar_step',
});

/** Hook for consent_ledger writes (F7/F8/F9/F15/F21). */
export async function recordConsentAudit(env, rec, now = Date.now()) {
  return appendAuditEntrySafe(env, consentAuditBody(rec), now);
}

// A withdrawal must roll back if the required audit is unavailable. A chain
// conflict retries the complete batch with a freshly computed entry.
export async function commitAuditedConsent(env, rec, now, statements) {
  if (rec?.eventType !== 'unsubscribe' || rec.reason !== 'reader_account_unsubscribe' ||
      rec.channel !== 'email' || rec.purpose !== '*' || rec.sellerId !== rec.source ||
      !['boxsized','visitnorthwood','warrendugan','warrenmd'].includes(rec.source) ||
      !Array.isArray(statements) || statements.length !== 3) throw new Error('Invalid reader withdrawal batch');
  return writeAuditEntry(env, consentAuditBody(rec), now, statements);
}

// A reviewed erasure requires the append-only audit in the transaction. A
// concurrent audit append retries the entire transaction using the new tip.
export function commitReviewedErasure(env, { requestUid, reviewId, subjectId, actorId, policyVersion, accountCommitId }, now, statements) {
  const eventAction = accountCommitId ? 'dsar_account_erasure_fulfilled'
    : policyVersion ? 'dsar_account_leads_erased' : 'dsar_erasure_fulfilled';
  return writeAuditEntry(env, {
    eventCategory: 'dsar_step', eventAction, subjectId, actorType: 'owner', actorId, source: 'greenput',
    details: { requestUid, reviewId, ...(policyVersion ? { policyVersion } : {}),
      ...(accountCommitId ? { accountCommitId } : {}) },
  }, now, statements);
}

function consentAuditBody(rec) {
  const eventCategory = CONSENT_EVENT_TO_CATEGORY[rec.eventType] ?? 'consent_revoke';
  const eventAction = rec.eventType === 'erasure'
    ? 'dsar_erasure'
    : (rec.reason || rec.eventType || 'consent_event').replace(/[^a-z0-9_.:-]/gi, '_').toLowerCase().slice(0, 64);
  return {
    eventCategory,
    eventAction,
    subjectId: rec.subjectId,
    actorType: rec.captureMethod === 'admin' ? 'admin' : rec.captureMethod === 'mail_event' ? 'webhook' : 'system',
    channel: rec.channel ?? null,
    sellerId: rec.sellerId ?? '',
    consentRecordId: rec.consentRecordId ?? null,
    source: rec.source ?? null,
    retentionUntil: rec.retentionUntil ?? undefined,
    details: {
      ledgerEventType: rec.eventType,
      purpose: rec.purpose ?? null,
      captureMethod: rec.captureMethod ?? null,
      disclosureVersionId: rec.disclosureVersionId ?? null,
      reason: rec.reason ?? null,
    },
  };
}

/** Hook for outbound gate decisions (F8 PEWC gate & F10 quiet-hours/DNC pre-contact gate). */
export async function recordGateDecisionAudit(env, decision, now = Date.now()) {
  const allowed = decision?.allowed === true || decision?.decision === 'allow';
  const subjectId = typeof decision?.subjectId === 'string' && SUBJECT_RE.test(decision.subjectId) && !containsRawPii(decision.subjectId)
    ? decision.subjectId
    : decision?.leadId
      ? `sub_lead_${decision.leadId}`
      : 'sub_unknown';
  const reason = String(decision?.reason || (allowed ? 'allowed' : 'denied'))
    .replace(/[^a-z0-9_.:-]/gi, '_')
    .toLowerCase()
    .slice(0, 64);
  return appendAuditEntrySafe(
    env,
    {
      eventCategory: allowed ? 'gate_allow' : 'gate_deny',
      eventAction: reason,
      subjectId,
      actorType: 'system',
      channel: decision?.channel ?? null,
      sellerId: decision?.sellerId ?? '',
      consentRecordId: decision?.consentRecordId ?? null,
      leadId: decision?.leadId ?? null,
      source: decision?.source ?? null,
      details: {
        gate: decision?.gate ?? 'outbound_gate',
        decision: allowed ? 'allow' : 'deny',
        reason,
        ...(decision?.flag ? { flag: decision.flag } : {}),
        ...(decision?.disclosureVersionId ? { disclosureVersionId: decision.disclosureVersionId } : {}),
      },
    },
    now,
  );
}

/** Hook for lead shared to contractor (who, when, which consent record). */
export async function recordLeadSharedAudit(env, share, now = Date.now()) {
  return appendAuditEntrySafe(
    env,
    {
      eventCategory: 'lead_shared',
      eventAction: share.action ?? 'contractor_routed',
      subjectId: share.subjectId,
      actorType: 'system',
      channel: share.channel ?? null,
      sellerId: share.sellerId ?? (share.tenantId != null ? String(share.tenantId) : ''),
      consentRecordId: share.consentRecordId ?? null,
      leadId: share.leadId ?? null,
      contractorId: share.contractorId ?? null,
      source: share.source ?? null,
      details: {
        tenantId: share.tenantId ?? null,
        ruleId: share.ruleId ?? null,
        deliveryStatus: share.deliveryStatus ?? 'routed',
      },
    },
    now,
  );
}

/** Hook for DSAR workflow steps (F15). */
export async function recordDsarStepAudit(env, step, now = Date.now()) {
  return appendAuditEntrySafe(
    env,
    {
      eventCategory: 'dsar_step',
      eventAction: step.step ?? step.eventAction ?? 'dsar_recorded',
      subjectId: step.subjectId,
      actorType: step.actorType ?? 'system',
      actorId: step.actorId ?? '',
      source: step.source ?? null,
      retentionUntil: step.retentionUntil ?? undefined,
      details: step.details ?? {},
    },
    now,
  );
}

/** Hook for admin actions (review queue resolution, manual override, config change). */
export async function recordAdminActionAudit(env, action, now = Date.now()) {
  const safeActor = typeof action.actorId === 'string' && !containsRawPii(action.actorId) && ACTOR_ID_RE.test(action.actorId)
    ? action.actorId
    : 'admin_opaque';
  return appendAuditEntrySafe(
    env,
    {
      eventCategory: 'admin_action',
      eventAction: action.eventAction ?? 'admin_op',
      subjectId: action.subjectId ?? 'sub_platform',
      actorType: action.actorType ?? 'admin',
      actorId: safeActor,
      channel: action.channel ?? null,
      sellerId: action.sellerId ?? '',
      consentRecordId: action.consentRecordId ?? null,
      leadId: action.leadId ?? null,
      contractorId: action.contractorId ?? null,
      source: action.source ?? null,
      details: action.details ?? {},
    },
    now,
  );
}

/**
 * Tamper-detecting SHA-256 chain verifier.
 * Recomputes every entry_hash and verifies every prev_hash link from genesis (64 zeros).
 */
export async function verifyAuditChain(env, options = {}, now = Date.now()) {
  const { results } = await env.DB.prepare(
    `SELECT id, event_category, event_action, subject_id, actor_type, actor_id,
            channel, seller_id, consent_record_id, lead_id, contractor_id,
            source, details_json, recorded_at, retention_until, prev_hash, entry_hash
     FROM compliance_audit_log
     ORDER BY id ASC`,
  ).all();

  const rows = results ?? [];
  const mismatches = [];
  let prevHash = AUDIT_GENESIS_HASH;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.prev_hash !== prevHash) {
      mismatches.push({
        id: row.id,
        index: i,
        reason: i === 0 ? 'invalid_genesis_prev_hash' : 'broken_prev_hash',
        expected: prevHash,
        actual: row.prev_hash,
      });
    }
    const expectedHash = await computeAuditEntryHash(row);
    if (row.entry_hash !== expectedHash) {
      mismatches.push({
        id: row.id,
        index: i,
        reason: 'entry_hash_mismatch',
        expected: expectedHash,
        actual: row.entry_hash,
      });
    }
    prevHash = row.entry_hash;
  }

  const headHash = rows.length > 0 ? rows[rows.length - 1].entry_hash : AUDIT_GENESIS_HASH;
  if (typeof options.expectedHeadHash === 'string' && options.expectedHeadHash && headHash !== options.expectedHeadHash) {
    mismatches.push({
      id: rows.length > 0 ? rows[rows.length - 1].id : null,
      index: rows.length > 0 ? rows.length - 1 : 0,
      reason: 'head_hash_mismatch',
      expected: options.expectedHeadHash,
      actual: headHash,
    });
  }
  if (options.expectedCount != null && Number(options.expectedCount) !== rows.length) {
    mismatches.push({
      id: null,
      index: rows.length,
      reason: 'entry_count_mismatch',
      expected: Number(options.expectedCount),
      actual: rows.length,
    });
  }

  const valid = mismatches.length === 0;
  return {
    status: 200,
    body: {
      ok: valid,
      valid,
      checked: rows.length,
      firstId: rows.length > 0 ? rows[0].id : null,
      lastId: rows.length > 0 ? rows[rows.length - 1].id : null,
      genesisHash: AUDIT_GENESIS_HASH,
      headHash,
      verifiedAt: iso(now),
      mismatches,
    },
  };
}

/** Read-only filtered list of compliance audit entries (zero raw PII). */
export async function listAuditEntries(env, query = {}) {
  const clauses = [];
  const args = [];

  if (query.subjectId) {
    const sub = String(query.subjectId).trim();
    if (!SUBJECT_RE.test(sub) || containsRawPii(sub)) return { status: 400, body: { error: 'invalid-subject-id' } };
    clauses.push('subject_id = ?');
    args.push(sub);
  }
  if (query.category) {
    const cat = String(query.category).trim().toLowerCase();
    if (!CATEGORY_SET.has(cat)) return { status: 400, body: { error: 'invalid-event-category' } };
    clauses.push('event_category = ?');
    args.push(cat);
  }
  if (query.leadId != null && query.leadId !== '') {
    const n = Number(query.leadId);
    if (!Number.isInteger(n) || n <= 0) return { status: 400, body: { error: 'invalid-lead-id' } };
    clauses.push('lead_id = ?');
    args.push(n);
  }
  if (query.contractorId != null && query.contractorId !== '') {
    const n = Number(query.contractorId);
    if (!Number.isInteger(n) || n <= 0) return { status: 400, body: { error: 'invalid-contractor-id' } };
    clauses.push('contractor_id = ?');
    args.push(n);
  }
  if (query.since) {
    const ms = Date.parse(String(query.since));
    if (Number.isNaN(ms)) return { status: 400, body: { error: 'invalid-since' } };
    clauses.push('recorded_at >= ?');
    args.push(new Date(ms).toISOString());
  }
  if (query.until) {
    const ms = Date.parse(String(query.until));
    if (Number.isNaN(ms)) return { status: 400, body: { error: 'invalid-until' } };
    clauses.push('recorded_at <= ?');
    args.push(new Date(ms).toISOString());
  }
  if (query.afterId != null && query.afterId !== '') {
    const n = Number(query.afterId);
    if (!Number.isInteger(n) || n < 0) return { status: 400, body: { error: 'invalid-after-id' } };
    clauses.push('id > ?');
    args.push(n);
  }

  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500);
  const where = clauses.length > 0 ? 'WHERE ' + clauses.join(' AND ') : '';

  const { results } = await env.DB.prepare(
    `SELECT id, event_category, event_action, subject_id, actor_type, actor_id,
            channel, seller_id, consent_record_id, lead_id, contractor_id,
            source, details_json, recorded_at, retention_until, prev_hash, entry_hash
     FROM compliance_audit_log
     ${where}
     ORDER BY id ASC
     LIMIT ?`,
  ).bind(...args, limit).all();

  const latest = await env.DB.prepare(
    'SELECT entry_hash FROM compliance_audit_log ORDER BY id DESC LIMIT 1',
  ).first();

  const entries = (results ?? []).map(formatEntry);
  return {
    status: 200,
    body: {
      ok: true,
      count: entries.length,
      headHash: latest?.entry_hash ?? AUDIT_GENESIS_HASH,
      entries,
    },
  };
}

/** Export compliance audit log as JSON or NDJSON with chain verification metadata. */
export async function exportAuditLog(env, query = {}, now = Date.now()) {
  const format = String(query.format ?? 'json').trim().toLowerCase();
  if (format !== 'json' && format !== 'ndjson') {
    return reply({ error: 'invalid-format' }, 400);
  }

  const listRes = await listAuditEntries(env, { ...query, limit: Math.min(Math.max(Number(query.limit) || 500, 1), 500) });
  if (listRes.status !== 200) return reply(listRes.body, listRes.status);

  const verifyRes = await verifyAuditChain(env, {}, now);
  const exportedAt = iso(now);
  const verification = verifyRes.body;

  if (format === 'ndjson') {
    const body = listRes.body.entries.map((e) => JSON.stringify(e)).join('\n') + (listRes.body.entries.length > 0 ? '\n' : '');
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-disposition': 'attachment; filename="compliance-audit-log.ndjson"',
        'x-audit-head-hash': verification.headHash,
        'x-audit-valid': String(verification.valid),
        'x-audit-count': String(listRes.body.count),
      },
    });
  }

  return reply(
    {
      ok: true,
      exportedAt,
      verification,
      count: listRes.body.count,
      entries: listRes.body.entries,
    },
    200,
    {
      'content-disposition': 'attachment; filename="compliance-audit-log.json"',
      'x-audit-head-hash': verification.headHash,
      'x-audit-valid': String(verification.valid),
    },
  );
}

/** Route handler for /audit/* inside dl-leads (service-binding-only). */
export async function handleAuditRoute(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  const isRead = method === 'GET' || method === 'HEAD';

  if (isRead && path === '/audit/entries') {
    const q = {
      subjectId: url.searchParams.get('subjectId') ?? '',
      category: url.searchParams.get('category') ?? '',
      leadId: url.searchParams.get('leadId') ?? '',
      contractorId: url.searchParams.get('contractorId') ?? '',
      since: url.searchParams.get('since') ?? '',
      until: url.searchParams.get('until') ?? '',
      afterId: url.searchParams.get('afterId') ?? '',
      limit: url.searchParams.get('limit') ?? '',
    };
    const r = await listAuditEntries(env, q);
    return method === 'HEAD'
      ? new Response(null, { status: r.status, headers: PRIVATE_JSON_HEADERS })
      : reply(r.body, r.status);
  }

  if (isRead && path === '/audit/verify') {
    const r = await verifyAuditChain(env, {
      expectedHeadHash: url.searchParams.get('expectedHeadHash') ?? undefined,
      expectedCount: url.searchParams.get('expectedCount') ?? undefined,
    });
    return method === 'HEAD'
      ? new Response(null, { status: r.status, headers: PRIVATE_JSON_HEADERS })
      : reply(r.body, r.status);
  }

  if (isRead && path === '/audit/export') {
    const q = {
      format: url.searchParams.get('format') ?? 'json',
      subjectId: url.searchParams.get('subjectId') ?? '',
      category: url.searchParams.get('category') ?? '',
      leadId: url.searchParams.get('leadId') ?? '',
      contractorId: url.searchParams.get('contractorId') ?? '',
      since: url.searchParams.get('since') ?? '',
      until: url.searchParams.get('until') ?? '',
      afterId: url.searchParams.get('afterId') ?? '',
      limit: url.searchParams.get('limit') ?? '',
    };
    const res = await exportAuditLog(env, q);
    if (method === 'HEAD') {
      return new Response(null, { status: res.status, headers: res.headers });
    }
    return res;
  }

  if (method === 'POST' && path === '/audit/events') {
    const body = await request.json().catch(() => null);
    const r = await appendAuditEntry(env, body);
    return reply(r.body, r.status);
  }

  return null;
}
