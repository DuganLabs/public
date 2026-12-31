// greenput T18 (brief F16): retention schedules and TCPA record retention (backend foundation).
// - RETENTION_SCHEDULE: repo-checked, versioned retention schedule covering every D1 table in the dl-leads inventory.
//   Every category declares id, table, label, retention period (+ normalized retentionDays), trigger, action,
//   legalBasis and lawyer_review_pending (true on every proposed period: brief F16 lawyer_review: yes).
// - validateRetentionSchedule(): fails loudly (throws RetentionScheduleError) on any missing/invalid entry, on
//   consent records / disclosure versions kept < 4 years (TCPA limitations period, 28 U.S.C. 1658) and on the
//   F11 compliance audit log kept < 24 months (CCPA).
// - buildPrivacyPolicyRetentionFeed(): deterministic, PII-free JSON for the F12 privacy policy.
// - runRetentionJob(): dry-run (default, never mutates) or live purge/pseudonymize runner. Pseudonymizing expired
//   leads scrubs raw PII but keeps the row as a consent-proof stub (id, consent_record_id, marketing_outbound,
//   consent versions/timestamps). Append-only tables (consent_events, consent_texts, consent_disclosures,
//   consent_ledger, precontact_decisions, compliance_audit_log, tenant_archive_decisions) are never updated or deleted.
// - Emits one counts-only, zero-PII audit event per run through a pluggable auditSink and, when the F11 audit
//   helper (services/leads/src/audit-log.js, greenput/T13) is present, into the F11 compliance audit log.
// - Fails loudly: DB or audit-sink errors throw RetentionJobError carrying a structured, PII-free failure report.
// No UI, no cron trigger: nothing here runs on a schedule until a dry-run has been verified (scope_note T18).
import { iso } from './ledger.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const CONSENT_MIN_RETENTION_DAYS = 1461; // 4 years including one leap day
export const AUDIT_MIN_RETENTION_DAYS = 730; // 24 months (CCPA)
export const RETENTION_SCHEDULE_VERSION = 'f16-retention-v2';

export const RETENTION_ACTIONS = Object.freeze([
  'pseudonymize', 'purge', 'retain_proof_stub', 'append_only_retain', 'documented_external',
]);

export const RETENTION_TRIGGERS = Object.freeze([
  'lead_closed_or_last_contact', 'last_use', 'event_recorded', 'revocation_recorded', 'challenge_expired', 'contract_end', 'backup_lifecycle',
]);

const ACTION_SET = new Set(RETENTION_ACTIONS);
const TRIGGER_SET = new Set(RETENTION_TRIGGERS);
const ID_RE = /^[a-z][a-z0-9_]{1,63}$/;

export class RetentionScheduleError extends Error {
  constructor(errors) {
    super('invalid retention schedule: ' + errors.join('; '));
    this.name = 'RetentionScheduleError';
    this.errors = errors;
  }
}

export class RetentionJobError extends Error {
  constructor(report) {
    super('retention job failed: ' + (report?.error?.code ?? 'unknown'));
    this.name = 'RetentionJobError';
    this.report = report;
  }
}

function normalizeDays(c) {
  if (Number.isFinite(c.retentionDays)) return c.retentionDays;
  if (Number.isFinite(c.retentionYears)) return c.retentionYears * 365 + Math.floor(c.retentionYears / 4);
  if (Number.isFinite(c.retentionMonths)) return Math.floor(c.retentionMonths * (365.25 / 12));
  return NaN;
}

const cat = (c) => Object.freeze({ lawyer_review_pending: true, ...c, retentionDays: normalizeDays(c) });

/**
 * The retention schedule. Periods are PROPOSED and pending lawyer review (brief F16). Changing a period is a
 * reviewed code change; validateRetentionSchedule() runs in tests and on every job run / feed build.
 */
export const RETENTION_SCHEDULE = Object.freeze({
  version: RETENTION_SCHEDULE_VERSION,
  lawyer_review_pending: true,
  categories: Object.freeze([
    // ---- lead PII (pseudonymized in place into a consent-proof stub) ----
    cat({ id: 'leads_pii', table: 'leads', label: 'Lead contact details (name, email, phone, ZIP, interest, IP hash, user agent)', retentionYears: 4, trigger: 'lead_closed_or_last_contact', action: 'pseudonymize', legalBasis: 'GDPR Art. 5(1)(e); CCPA 1798.100(a)(3); TCPA 28 U.S.C. 1658 (consent-proof stub kept 4 years)', runner: 'leads' }),
    cat({ id: 'lead_routing_events', table: 'lead_events', label: 'Lead routing and notification events (no contact details)', retentionYears: 4, trigger: 'event_recorded', action: 'retain_proof_stub', legalBasis: 'TCPA 28 U.S.C. 1658 (evidence of lead handling)' }),
    cat({ id: 'bookings', table: 'bookings', label: 'Booking confirmations linked to a lead', retentionYears: 7, trigger: 'lead_closed_or_last_contact', action: 'retain_proof_stub', legalBasis: 'Business and tax record keeping; CCPA 1798.100(a)(3)' }),

    // ---- consent proof: append-only, >= 4 years after last use ----
    cat({ id: 'consent_records', table: 'consent_ledger', label: 'Consent ledger records (grants, revocations, proof-of-consent stubs)', retentionYears: 4, trigger: 'last_use', action: 'append_only_retain', legalBasis: 'TCPA 28 U.S.C. 1658 (4-year limitations period)' }),
    cat({ id: 'consent_disclosures', table: 'consent_disclosures', label: 'Consent disclosure versions shown to consumers', retentionYears: 4, trigger: 'last_use', action: 'append_only_retain', legalBasis: 'TCPA 28 U.S.C. 1658 (4-year limitations period)' }),
    cat({ id: 'consent_events', table: 'consent_events', label: 'Signup and double opt-in consent events (append-only ledger)', retentionYears: 4, trigger: 'last_use', action: 'append_only_retain', legalBasis: 'TCPA 28 U.S.C. 1658 (4-year limitations period)' }),
    cat({ id: 'consent_texts', table: 'consent_texts', label: 'Exact consent wording versions shown on forms', retentionYears: 4, trigger: 'last_use', action: 'append_only_retain', legalBasis: 'TCPA 28 U.S.C. 1658 (4-year limitations period)' }),
    cat({ id: 'consumer_preferences', table: 'consumer_preferences', label: 'Consumer privacy, sale/share, sensitive-data, and cookie preferences (pseudonymous)', retentionYears: 4, trigger: 'last_use', action: 'retain_proof_stub', legalBasis: 'CCPA 1798.120 & 1798.121; GDPR Art. 7(3); TCPA 28 U.S.C. 1658' }),
    cat({ id: 'preferences_link_requests', table: 'preferences_link_requests', label: 'Short-lived preferences center signed-link issuance records (hashed contact only)', retentionDays: 30, trigger: 'event_recorded', action: 'purge', legalBasis: 'GDPR Art. 5(1)(e) storage limitation; CCPA 1798.100(a)(3)' }),
    cat({ id: 'consent_ledger_contacts', table: 'consent_ledger_contacts', label: 'Sealed (encrypted) contact and IP copies for consent records', retentionYears: 4, trigger: 'last_use', action: 'purge', legalBasis: 'GDPR Art. 5(1)(e) and Art. 17; TCPA 28 U.S.C. 1658', runner: 'consent_ledger_contacts' }),

    // ---- opt-out / DNC: suppression must outlive the contact to keep honouring the opt-out ----
    cat({ id: 'internal_dnc', table: 'internal_dnc', label: 'Internal do-not-contact list (salted hashes only)', retentionYears: 5, trigger: 'revocation_recorded', action: 'retain_proof_stub', legalBasis: 'TCPA 47 CFR 64.1200(d) (internal DNC kept at least 5 years)' }),
    cat({ id: 'opt_out_review_queue', table: 'opt_out_review_queue', label: 'Free-text opt-out review queue (sealed excerpts)', retentionYears: 4, trigger: 'revocation_recorded', action: 'pseudonymize', legalBasis: 'TCPA 47 CFR 64.1200(a)(10); GDPR Art. 5(1)(e)', runner: 'opt_out_review_queue' }),
    cat({ id: 'revocation_propagations', table: 'revocation_propagations', label: 'Revocation notices to contractors and acknowledgements', retentionYears: 4, trigger: 'revocation_recorded', action: 'retain_proof_stub', legalBasis: 'TCPA 47 CFR 64.1200(a)(10) (10-business-day propagation)' }),
    cat({ id: 'twilio_inbound_events', table: 'twilio_inbound_events', label: 'Inbound SMS opt-out deduplication records (pseudonymous)', retentionMonths: 24, trigger: 'event_recorded', action: 'retain_proof_stub', legalBasis: 'CCPA 1798.100(a)(3)' }),
    cat({ id: 'suppressions', table: 'suppressions', label: 'Email suppression list (salted hashes only)', retentionYears: 5, trigger: 'revocation_recorded', action: 'retain_proof_stub', legalBasis: 'CAN-SPAM 15 U.S.C. 7704(a)(4); GDPR Art. 17(3)(b)' }),
    cat({ id: 'soft_bounces', table: 'soft_bounces', label: 'Soft-bounce counters (salted hashes only)', retentionMonths: 24, trigger: 'event_recorded', action: 'purge', legalBasis: 'GDPR Art. 5(1)(e)', runner: 'soft_bounces', timeColumn: 'last_at' }),

    // ---- compliance logs: append-only, >= 24 months ----
    cat({ id: 'precontact_decisions', table: 'precontact_decisions', label: 'Pre-contact compliance gate decisions (hashed recipients)', retentionMonths: 24, trigger: 'event_recorded', action: 'append_only_retain', legalBasis: 'CCPA 1798.100(a)(3); TCPA 47 CFR 64.1200' }),
    cat({ id: 'compliance_audit_log', table: 'compliance_audit_log', label: 'Compliance audit log (F11, hash-chained)', retentionMonths: 24, trigger: 'event_recorded', action: 'append_only_retain', legalBasis: 'CCPA 1798.100(a)(3); CCPA regulations record keeping' }),

    // ---- operations, counters, auth, config ----
    cat({ id: 'mail_counters', table: 'mail_counters', label: 'Mail and flow counters (no personal data)', retentionMonths: 24, trigger: 'event_recorded', action: 'purge', legalBasis: 'GDPR Art. 5(1)(e)', runner: 'purge_by_time', timeColumn: 'created_at' }),
    cat({ id: 'dogfood_events', table: 'dogfood_events', label: 'Unsubscribe failure and incident counters (no personal data)', retentionMonths: 24, trigger: 'event_recorded', action: 'purge', legalBasis: 'GDPR Art. 5(1)(e)', runner: 'purge_by_time', timeColumn: 'created_at' }),
    // Review proposal for the isolated owner workflow only. No contract
    // end is assumed for an unactivated site and no purge runner is enabled.
    cat({ id: 'tenant_site_preparations', table: 'tenant_site_preparations',
      label: 'Private site drafts and owner review references (proposal pending review)',
      retentionYears: 1, trigger: 'last_use', action: 'documented_external',
      legalBasis: 'Pending review of draft use, abandonment, review history and any applicable holds' }),
    cat({ id: 'owner_passkeys', table: 'owner_passkeys', label: 'Owner passkey credentials (owner email, public key)', retentionYears: 1, trigger: 'last_use', action: 'documented_external', legalBasis: 'GDPR Art. 5(1)(e); account security (removed when a passkey is revoked)' }),
    cat({ id: 'auth_challenges', table: 'auth_challenges', label: 'Short-lived login and registration challenges', retentionDays: 1, trigger: 'challenge_expired', action: 'purge', legalBasis: 'GDPR Art. 5(1)(e)', runner: 'purge_by_time', timeColumn: 'expires_at' }),
    cat({ id: 'contractors', table: 'contractors', label: 'Contractor business contact details', retentionYears: 1, trigger: 'contract_end', action: 'documented_external', legalBasis: 'Contract performance; CCPA 1798.100(a)(3)' }),
    cat({ id: 'tenants', table: 'tenants', label: 'Tenant configuration (business data)', retentionYears: 7, trigger: 'contract_end', action: 'documented_external', legalBasis: 'Contract and tax record keeping' }),
    cat({ id: 'tenant_site_receipts', table: 'tenant_site_receipts', label: 'Site generation, review reference and release pointers', retentionYears: 7, trigger: 'contract_end', action: 'documented_external', legalBasis: 'Contract performance and rollback audit trail' }),
    cat({ id: 'tenant_site_configs', table: 'tenant_site_configs', label: 'Immutable versioned BaseNative Builder site manifests per tenant (no PII)', retentionYears: 7, trigger: 'contract_end', action: 'documented_external', legalBasis: 'Contract performance and rollback audit trail' }),
    // Proposed audit interval only. No expiry of approvals or automatic purge.
    cat({ id: 'tenant_archive_decisions', table: 'tenant_archive_decisions',
      label: 'Archive publication decisions, article references and revision digests (draft pending review)',
      retentionMonths: 24, trigger: 'event_recorded', action: 'append_only_retain',
      legalBasis: 'Pending review of publication history, active approvals, withdrawals and holds before activation' }),
    // Internal draft for dedicated project correspondence only. No automated cleanup.
    cat({ id: 'project_inquiries', table: 'project_inquiries',
      label: 'Project questions, contact details and review evidence (draft subject to approval)',
      retentionYears: 1, trigger: 'last_use', action: 'documented_external',
      legalBasis: 'Pending review of correspondence, withdrawal, hold and proof requirements before activation' }),
    cat({ id: 'tenant_hostnames', table: 'tenant_hostnames', label: 'Tenant hostname routing mappings (no PII)', retentionYears: 7, trigger: 'contract_end', action: 'documented_external', legalBasis: 'Contract performance' }),
    cat({ id: 'routing_rules', table: 'routing_rules', label: 'Lead routing rules (configuration)', retentionYears: 7, trigger: 'contract_end', action: 'documented_external', legalBasis: 'Contract performance' }),
    cat({ id: 'usage_ledger', table: 'usage_ledger', label: 'Billing usage ledger', retentionYears: 7, trigger: 'event_recorded', action: 'retain_proof_stub', legalBasis: 'Tax and accounting record keeping' }),
    cat({ id: 'invoices', table: 'invoices', label: 'Invoice mirror (billing records)', retentionYears: 7, trigger: 'event_recorded', action: 'retain_proof_stub', legalBasis: 'Tax and accounting record keeping' }),

    // ---- backups (out of scope for jobs: CTO documents the lifecycle) ----
    cat({ id: 'backups', table: 'd1_backups', label: 'Database backups and exports (lifecycle owned by CTO; documented only)', retentionDays: 30, trigger: 'backup_lifecycle', action: 'documented_external', legalBasis: 'GDPR Art. 5(1)(e); CCPA 1798.100(a)(3)' }),
    // ---- DSAR engine records (greenput T17 / F15, CCPA 11 CCR 7101 >= 24 months) ----
    cat({ id: 'dsar_requests', table: 'dsar_requests', label: 'Data subject request records (pseudonymous; sealed contact cleared on erasure)', retentionMonths: 24, trigger: 'event_recorded', action: 'retain_proof_stub', legalBasis: 'CCPA 11 CCR 7101 (24-month DSAR record keeping); GDPR Art. 5(2)' }),
    cat({ id: 'dsar_export_tokens', table: 'dsar_export_tokens', label: 'Signed DSAR export download token hashes and audit metadata', retentionMonths: 24, trigger: 'event_recorded', action: 'retain_proof_stub', legalBasis: 'CCPA 11 CCR 7101; GDPR Art. 5(1)(e)' }),
    cat({ id: 'dsar_contractor_notices', table: 'dsar_contractor_notices', label: 'Contractor DSAR deletion notices and acknowledgement logs', retentionMonths: 24, trigger: 'event_recorded', action: 'retain_proof_stub', legalBasis: 'CCPA 11 CCR 7101; GDPR Art. 19 (recipient notification proof)' }),
    cat({ id: 'contractor_terms_acceptances', table: 'contractor_terms_acceptances', label: 'Contractor terms-version, DPA, and TCPA obligation acceptance records (append-only, no PII)', retentionYears: 7, trigger: 'contract_end', action: 'append_only_retain', legalBasis: 'GDPR Art. 28; CCPA 1798.100(d) / 11 CCR 7051; TCPA proof of contractor obligations' }),
    cat({ id: 'subprocessor_change_notices', table: 'subprocessor_change_notices', label: 'Subprocessor registry change notices sent to contractors (no PII)', retentionYears: 7, trigger: 'event_recorded', action: 'retain_proof_stub', legalBasis: 'GDPR Art. 28(2) subprocessor change notice trail' }),
  ]),
});

const CONSENT_PROOF_IDS = new Set(['consent_records', 'consent_disclosures', 'consent_events', 'consent_texts']);
const CONSENT_PROOF_TABLES = new Set(['consent_ledger', 'consent_disclosures', 'consent_events', 'consent_texts']);
const REQUIRED_IDS = ['consent_records', 'consent_disclosures', 'compliance_audit_log', 'leads_pii'];

const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

/** Strict validator. Throws RetentionScheduleError listing every problem; returns the schedule when valid. */
export function validateRetentionSchedule(schedule) {
  const errors = [];
  if (!schedule || typeof schedule !== 'object') throw new RetentionScheduleError(['schedule missing']);
  if (!nonEmpty(schedule.version)) errors.push('schedule version missing');
  const cats = schedule.categories;
  if (!Array.isArray(cats) || cats.length === 0) {
    errors.push('schedule has no categories');
    throw new RetentionScheduleError(errors);
  }
  const seen = new Set();
  cats.forEach((c, i) => {
    const tag = nonEmpty(c?.id) ? c.id : '#' + i;
    if (!c || typeof c !== 'object') { errors.push(tag + ': not an object'); return; }
    if (!nonEmpty(c.id) || !ID_RE.test(c.id)) errors.push(tag + ': missing or invalid id');
    else if (seen.has(c.id)) errors.push(tag + ': duplicate id');
    else seen.add(c.id);
    if (!nonEmpty(c.table)) errors.push(tag + ': missing table');
    if (!nonEmpty(c.label)) errors.push(tag + ': missing label');
    const days = c.retentionDays;
    if (!Number.isFinite(days) || days <= 0) errors.push(tag + ': missing or non-positive retention period');
    if (!nonEmpty(c.trigger)) errors.push(tag + ': missing trigger');
    else if (!TRIGGER_SET.has(c.trigger)) errors.push(tag + ': unknown trigger ' + c.trigger);
    if (!nonEmpty(c.action)) errors.push(tag + ': missing action');
    else if (!ACTION_SET.has(c.action)) errors.push(tag + ': unknown action ' + c.action);
    if (!nonEmpty(c.legalBasis)) errors.push(tag + ': missing legalBasis');
    if (typeof c.lawyer_review_pending !== 'boolean') errors.push(tag + ': missing lawyer_review_pending flag');
    const isConsent = CONSENT_PROOF_IDS.has(c.id) || CONSENT_PROOF_TABLES.has(c.table);
    if (isConsent && !(Number.isFinite(days) && days >= CONSENT_MIN_RETENTION_DAYS)) {
      errors.push(tag + ': consent records and disclosure versions must be kept >= 4 years (>= ' + CONSENT_MIN_RETENTION_DAYS + ' days)');
    }
    if ((c.id === 'compliance_audit_log' || c.table === 'compliance_audit_log') && !(Number.isFinite(days) && days >= AUDIT_MIN_RETENTION_DAYS)) {
      errors.push(tag + ': compliance audit log must be kept >= 24 months (>= ' + AUDIT_MIN_RETENTION_DAYS + ' days)');
    }
  });
  for (const req of REQUIRED_IDS) if (!seen.has(req)) errors.push('required category missing: ' + req);
  if (errors.length) throw new RetentionScheduleError(errors);
  return schedule;
}

/** Human-readable period, e.g. "4 years", "24 months", "1 day". */
export function humanPeriod(c) {
  if (Number.isFinite(c.retentionYears)) return c.retentionYears + (c.retentionYears === 1 ? ' year' : ' years');
  if (Number.isFinite(c.retentionMonths)) return c.retentionMonths + (c.retentionMonths === 1 ? ' month' : ' months');
  return c.retentionDays + (c.retentionDays === 1 ? ' day' : ' days');
}

const TRIGGER_TEXT = Object.freeze({
  lead_closed_or_last_contact: 'after the lead is closed or the last contact, whichever is later',
  last_use: 'after last use',
  event_recorded: 'after the event was recorded',
  revocation_recorded: 'after the revocation or opt-out was recorded',
  challenge_expired: 'after the challenge expired',
  contract_end: 'after the contract ends',
  backup_lifecycle: 'after the backup was taken',
});

const ACTION_TEXT = Object.freeze({
  pseudonymize: 'personal details removed; consent-proof stub kept',
  purge: 'deleted',
  retain_proof_stub: 'kept as a record for the stated period',
  append_only_retain: 'kept unchanged (append-only record) for the stated period',
  documented_external: 'managed outside the retention job (documented separately)',
});

/** Deterministic, PII-free machine-readable retention feed for the F12 privacy policy. */
export function buildPrivacyPolicyRetentionFeed(schedule = RETENTION_SCHEDULE) {
  validateRetentionSchedule(schedule);
  const categories = [...schedule.categories]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((c) => ({
      id: c.id,
      label: c.label,
      retentionDays: c.retentionDays,
      period: humanPeriod(c),
      trigger: c.trigger,
      triggerText: TRIGGER_TEXT[c.trigger] ?? c.trigger,
      action: c.action,
      actionText: ACTION_TEXT[c.action] ?? c.action,
      legalBasis: c.legalBasis,
      lawyer_review_pending: c.lawyer_review_pending === true,
    }));
  return {
    schema: 'greenput.privacy-policy.retention-feed.v1',
    generatedFromVersion: schedule.version,
    lawyer_review_pending: categories.some((c) => c.lawyer_review_pending),
    categories,
  };
}

// ---------------------------------------------------------------- job runner

export const PSEUDONYM_PREFIX = 'redacted-lead-';

async function tableExists(db, name) {
  const row = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").bind(name).first();
  return !!row;
}

async function countRows(db, sql, args = []) {
  const row = await db.prepare(sql).bind(...args).first();
  return Number(row?.n ?? 0);
}

const cutoffIso = (nowMs, days) => iso(nowMs - days * DAY_MS);

// Last contact for a lead: the latest of its own timestamps and its latest lead_events row.
const LEAD_LAST_CONTACT = [
  'MAX(',
  '  leads.created_at,',
  '  COALESCE(leads.consent_at, leads.created_at),',
  '  COALESCE(leads.confirmed_at, leads.created_at),',
  '  COALESCE(leads.sms_consent_at, leads.created_at),',
  '  COALESCE((SELECT MAX(e.at) FROM lead_events e WHERE e.lead_id = leads.id), leads.created_at)',
  ')',
].join('\n');
const LEAD_NOT_STUB = "leads.email NOT LIKE '" + PSEUDONYM_PREFIX + "%'";

// Scrub raw PII; keep id, source, status, consent_record_id, marketing_outbound, consent versions and timestamps.
const LEAD_SCRUB_SQL = 'UPDATE leads SET email = ' + "'" + PSEUDONYM_PREFIX + "'" + ' || id,' +
  ' name = NULL, phone = NULL, zip = NULL, interest = NULL, ip_hash = NULL, user_agent = NULL, host = NULL,' +
  ' doi_nonce = NULL, doi_code_hash = NULL, doi_code_expires_at = NULL WHERE id = ?';

/** SQL error class only (never the message, which could echo row values). */
function dbErrorCode(e) {
  const m = String(e?.message ?? '');
  if (/no such table/i.test(m)) return 'db_table_missing';
  if (/no such column/i.test(m)) return 'db_column_missing';
  if (/append-only/i.test(m)) return 'db_append_only_violation';
  if (/constraint/i.test(m)) return 'db_constraint';
  return 'db_error';
}

async function evaluateCategory(db, c, nowMs, live) {
  const out = { eligibleCount: 0, processedCount: 0, preservedStubCount: 0, skipped: null };
  if (!(await tableExists(db, c.table))) { out.skipped = 'table_absent'; return out; }
  const cutoff = cutoffIso(nowMs, c.retentionDays);

  if (c.runner === 'leads') {
    const where = LEAD_NOT_STUB + ' AND ' + LEAD_LAST_CONTACT + ' < ?';
    out.eligibleCount = await countRows(db, 'SELECT COUNT(*) AS n FROM leads WHERE ' + where, [cutoff]);
    if (live && out.eligibleCount > 0) {
      const { results } = await db.prepare('SELECT id FROM leads WHERE ' + where).bind(cutoff).all();
      for (const r of results ?? []) {
        await db.prepare(LEAD_SCRUB_SQL).bind(r.id).run();
        out.processedCount++;
        out.preservedStubCount++; // the row itself stays as the consent-proof stub
      }
    } else if (!live) {
      out.preservedStubCount = out.eligibleCount; // would be preserved as stubs
    }
    return out;
  }

  if (c.runner === 'opt_out_review_queue') {
    const where = "message_excerpt_enc IS NOT NULL AND status <> 'pending' AND COALESCE(reviewed_at, created_at) < ?";
    out.eligibleCount = await countRows(db, 'SELECT COUNT(*) AS n FROM opt_out_review_queue WHERE ' + where, [cutoff]);
    if (live && out.eligibleCount > 0) {
      const r = await db.prepare('UPDATE opt_out_review_queue SET message_excerpt_enc = NULL, review_note = NULL WHERE ' + where).bind(cutoff).run();
      out.processedCount = Number(r?.meta?.changes ?? 0);
      out.preservedStubCount = out.processedCount;
    } else if (!live) out.preservedStubCount = out.eligibleCount;
    return out;
  }

  if (c.runner === 'consent_ledger_contacts' || c.runner === 'soft_bounces' || c.runner === 'purge_by_time') {
    const col = c.runner === 'consent_ledger_contacts' ? 'created_at' : c.timeColumn;
    if (!/^[a-z_]+$/.test(col) || !/^[a-z_]+$/.test(c.table)) throw new Error('bad identifier');
    const where = col + ' < ?';
    out.eligibleCount = await countRows(db, 'SELECT COUNT(*) AS n FROM ' + c.table + ' WHERE ' + where, [cutoff]);
    if (live && out.eligibleCount > 0) {
      const r = await db.prepare('DELETE FROM ' + c.table + ' WHERE ' + where).bind(cutoff).run();
      out.processedCount = Number(r?.meta?.changes ?? 0);
    }
    return out;
  }

  // append_only_retain / retain_proof_stub / documented_external: reported, never mutated by this job.
  out.skipped = 'retained_by_policy';
  return out;
}

/** Counts-only, PII-free audit event built from an explicit allow-list of fields. */
export function buildRetentionAuditEvent(report) {
  const categories = {};
  for (const id of Object.keys(report.categories ?? {}).sort()) {
    const v = report.categories[id];
    categories[id] = {
      eligibleCount: v.eligibleCount,
      processedCount: v.processedCount,
      preservedStubCount: v.preservedStubCount,
    };
  }
  return {
    type: 'retention_job',
    runId: report.runId,
    mode: report.mode,
    status: report.status,
    evaluatedAt: report.evaluatedAt,
    scheduleVersion: report.scheduleVersion,
    eligibleCount: report.totals.eligibleCount,
    processedCount: report.totals.processedCount,
    preservedStubCount: report.totals.preservedStubCount,
    categories,
    ...(report.error ? { error: { code: report.error.code, category: report.error.category ?? null } } : {}),
  };
}

/** Write the event to the pluggable sink and, when present, to the F11 compliance audit log. Throws on failure. */
async function emitAudit(event, { auditSink, env, nowMs, f11 }) {
  if (typeof auditSink === 'function') await auditSink(event);
  else if (auditSink && typeof auditSink.write === 'function') await auditSink.write(event);
  if (!f11 || !env?.DB) return;
  let mod = null;
  try {
    mod = await import('./audit-log.js');
  } catch (e) {
    if (/Cannot find module|ERR_MODULE_NOT_FOUND|No such module/i.test(String(e?.message ?? e) + String(e?.code ?? ''))) return;
    throw e;
  }
  if (!mod || typeof mod.appendAuditEntrySafe !== 'function') return;
  const r = await mod.appendAuditEntrySafe(env, {
    eventCategory: 'admin_action',
    eventAction: event.status === 'failed' ? 'retention_job_failed' : 'retention_job_' + String(event.mode).replace('-', '_'),
    subjectId: 'system_retention_job',
    actorType: 'system',
    details: {
      runId: event.runId,
      mode: event.mode,
      status: event.status,
      eligibleCount: event.eligibleCount,
      processedCount: event.processedCount,
      preservedStubCount: event.preservedStubCount,
      categories: event.categories,
      ...(event.error ? { errorCode: event.error.code } : {}),
    },
  }, nowMs);
  if (r && Number(r.status) >= 400) throw new Error('f11 audit append rejected');
}

/**
 * Run the retention job.
 * opts: { db?, env?, now?, mode?: 'dry-run'|'live', schedule?, auditSink?, logger?, runId?, f11?: boolean }
 * db is a D1-shaped binding (defaults to env.DB). Default mode is 'dry-run' and never mutates.
 * Throws RetentionJobError (with a PII-free .report) on invalid input, DB error or audit-sink error.
 */
export async function runRetentionJob(opts = {}) {
  const { mode = 'dry-run', schedule = RETENTION_SCHEDULE, auditSink, logger, f11 = true } = opts;
  const env = opts.env ?? (opts.db ? { DB: opts.db } : {});
  const db = opts.db ?? env.DB;
  const nowMs = opts.now == null ? Date.now() : (opts.now instanceof Date ? opts.now.getTime() : typeof opts.now === 'string' ? Date.parse(opts.now) : Number(opts.now));
  const runId = opts.runId ?? 'ret_' + crypto.randomUUID();
  const report = {
    runId,
    mode: typeof mode === 'string' ? mode : 'invalid',
    status: 'ok',
    evaluatedAt: Number.isFinite(nowMs) ? iso(nowMs) : null,
    scheduleVersion: typeof schedule?.version === 'string' ? schedule.version : null,
    dryRun: mode !== 'live',
    categories: {},
    totals: { eligibleCount: 0, processedCount: 0, preservedStubCount: 0 },
  };
  const fail = async (code, category, stage) => {
    report.status = 'failed';
    report.error = { code, category: category ?? null, stage };
    report.auditEvent = buildRetentionAuditEvent(report);
    try { logger?.error?.('retention job failed', { runId, code, category: category ?? null }); } catch { /* never mask the failure */ }
    // Best effort failure record in F11 (counts only); the throw below is what alerts the caller.
    try { await emitAudit(report.auditEvent, { auditSink: undefined, env, nowMs, f11 }); } catch { /* already failing */ }
    throw new RetentionJobError(report);
  };

  if (mode !== 'dry-run' && mode !== 'live') await fail('invalid_mode', null, 'validate');
  if (!Number.isFinite(nowMs)) await fail('invalid_now', null, 'validate');
  try { validateRetentionSchedule(schedule); } catch { await fail('invalid_schedule', null, 'validate'); }
  if (!db || typeof db.prepare !== 'function') await fail('db_unavailable', null, 'validate');

  const live = mode === 'live';
  for (const c of schedule.categories) {
    try {
      const r = await evaluateCategory(db, c, nowMs, live);
      report.categories[c.id] = { table: c.table, action: c.action, retentionDays: c.retentionDays, cutoff: cutoffIso(nowMs, c.retentionDays), ...r };
      report.totals.eligibleCount += r.eligibleCount;
      report.totals.processedCount += r.processedCount;
      report.totals.preservedStubCount += r.preservedStubCount;
    } catch (e) {
      await fail(dbErrorCode(e), c.id, live ? 'apply' : 'evaluate');
    }
  }

  report.auditEvent = buildRetentionAuditEvent(report);
  try {
    await emitAudit(report.auditEvent, { auditSink, env, nowMs, f11 });
  } catch {
    report.status = 'failed';
    report.error = { code: 'audit_sink_error', category: null, stage: 'audit' };
    report.auditEvent = buildRetentionAuditEvent(report);
    try { logger?.error?.('retention job audit failed', { runId }); } catch { /* ignore */ }
    throw new RetentionJobError(report);
  }
  try { logger?.info?.('retention job complete', { runId, mode, ...report.totals }); } catch { /* ignore */ }
  return report;
}

// ---------------------------------------------------------------- routes

const PRIVATE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: PRIVATE_HEADERS });

async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Live runs: same internal bearer pattern as the T11 opt-out API (OPT_OUT_API_SECRET); read-only actors refused. */
async function authorizeLive(request, env) {
  const role = (request.headers.get('x-owner-role') ?? request.headers.get('x-actor-role') ?? '').trim().toLowerCase();
  const actor = (request.headers.get('x-owner-email') ?? request.headers.get('x-actor') ?? '').trim().toLowerCase();
  if (['reader', 'member', 'readonly', 'read-only', 'svc-test-owner'].includes(role) || actor === 'svc-test-owner' || actor.startsWith('svc-test-')) {
    return { ok: false, status: 403, error: 'read-only-actor' };
  }
  const secret = typeof env?.OPT_OUT_API_SECRET === 'string' ? env.OPT_OUT_API_SECRET.trim() : '';
  if (!secret) return { ok: false, status: 503, error: 'retention-live-unconfigured' };
  const h = request.headers.get('authorization') ?? '';
  const provided = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!provided) return { ok: false, status: 401, error: 'unauthorized' };
  if ((await sha256Hex('opt-out-api:' + secret)) !== (await sha256Hex('opt-out-api:' + provided))) return { ok: false, status: 401, error: 'unauthorized' };
  return { ok: true };
}

/**
 * Service-binding routes (dl-leads has no public route):
 *   GET  /consent/retention/policy    machine-readable F12 retention feed (read-only)
 *   GET  /consent/retention/schedule  the validated schedule (read-only)
 *   POST /consent/retention/run       { mode?: 'dry-run'|'live' }  default dry-run; live needs the internal bearer
 *   GET  /consent/retention/run       always dry-run
 */
export async function handleRetentionRoute(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  if (!path.startsWith('/consent/retention')) return null;
  if ((method === 'GET' || method === 'HEAD') && path === '/consent/retention/policy') {
    try {
      const feed = buildPrivacyPolicyRetentionFeed(RETENTION_SCHEDULE);
      return method === 'HEAD' ? new Response(null, { status: 200, headers: PRIVATE_HEADERS }) : reply(feed);
    } catch (e) {
      return reply({ error: 'invalid-retention-schedule', problems: e?.errors ?? [] }, 500);
    }
  }
  if ((method === 'GET' || method === 'HEAD') && path === '/consent/retention/schedule') {
    try { validateRetentionSchedule(RETENTION_SCHEDULE); } catch (e) { return reply({ error: 'invalid-retention-schedule', problems: e?.errors ?? [] }, 500); }
    return method === 'HEAD' ? new Response(null, { status: 200, headers: PRIVATE_HEADERS }) : reply(RETENTION_SCHEDULE);
  }
  if (path === '/consent/retention/run' && (method === 'POST' || method === 'GET')) {
    let body = {};
    if (method === 'POST') body = (await request.json().catch(() => ({}))) ?? {};
    const requested = (body && typeof body === 'object' ? body.mode : undefined) ?? url.searchParams.get('mode') ?? 'dry-run';
    const mode = requested === 'live' ? 'live' : requested === 'dry-run' ? 'dry-run' : null;
    if (!mode) return reply({ error: 'invalid-mode' }, 400);
    if (mode === 'live') {
      if (method !== 'POST') return reply({ error: 'method-not-allowed' }, 405);
      const a = await authorizeLive(request, env);
      if (!a.ok) return reply({ error: a.error }, a.status);
    }
    try {
      const report = await runRetentionJob({ env, mode, auditSink: typeof env?.RETENTION_AUDIT_SINK === 'function' ? env.RETENTION_AUDIT_SINK : undefined });
      return reply(report);
    } catch (e) {
      if (e instanceof RetentionJobError) return reply(e.report, 500);
      return reply({ status: 'failed', error: { code: 'retention_job_error' } }, 500);
    }
  }
  return reply({ error: 'not-found' }, 404);
}
