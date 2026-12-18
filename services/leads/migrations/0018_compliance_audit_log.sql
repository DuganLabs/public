-- T13 (greenput F11): Append-only SHA-256 hash-chained compliance audit log.
-- Strictly additive migration (0018 to avoid collision with T12's 0017_precontact_decisions.sql).
-- Nothing in existing tables is altered or dropped.
--
-- Compliance & integrity invariants:
-- * Append-only: UPDATE and DELETE abort via SQLite triggers.
-- * Hash-chained: each row stores prev_hash (64-zero genesis for row 1, prior entry_hash thereafter)
--   and entry_hash (SHA-256 hex digest of canonical immutable row fields including prev_hash).
-- * Zero raw PII: subject_id and actor_id are pseudonymous/opaque; details_json contains only
--   non-PII structured metadata (validated fail-closed before insert).
-- * Retention (CCPA / F16): retention_until is always >= 24 months from recorded_at.

CREATE TABLE compliance_audit_log (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  event_category    TEXT NOT NULL,            -- consent_grant | consent_revoke | gate_allow | gate_deny | lead_shared | dsar_step | admin_action | unsubscribe | suppression | bounce | complaint
  event_action      TEXT NOT NULL,            -- structured action/reason slug
  subject_id        TEXT NOT NULL,            -- pseudonymous subject ID only (zero raw PII)
  actor_type        TEXT NOT NULL DEFAULT 'system', -- system | owner | admin | consumer | contractor | webhook
  actor_id          TEXT NOT NULL DEFAULT '', -- opaque/pseudonymous actor ID (zero raw PII)
  channel           TEXT,                     -- optional: call | sms | email | web | all
  seller_id         TEXT NOT NULL DEFAULT '', -- opaque seller/tenant/contractor scope
  consent_record_id INTEGER,                  -- optional consent_ledger.id reference
  lead_id           INTEGER,                  -- optional leads.id reference
  contractor_id     INTEGER,                  -- optional contractors.id reference (for lead_shared)
  source            TEXT,                     -- optional tenant/source tag
  details_json      TEXT NOT NULL DEFAULT '{}', -- canonical sorted-key JSON, zero raw PII
  recorded_at       TEXT NOT NULL,            -- server UTC ISO-8601 timestamp
  retention_until   TEXT NOT NULL,            -- UTC ISO-8601 retention floor (>= 24 months from recorded_at)
  prev_hash         TEXT NOT NULL UNIQUE,     -- prior entry_hash or 64-zero SHA-256 genesis hash (UNIQUE prevents chain forks)
  entry_hash        TEXT NOT NULL UNIQUE      -- SHA-256 hex digest of canonical payload including prev_hash
);

CREATE INDEX compliance_audit_log_category_idx
  ON compliance_audit_log (event_category, id);
CREATE INDEX compliance_audit_log_subject_idx
  ON compliance_audit_log (subject_id, id);
CREATE INDEX compliance_audit_log_recorded_idx
  ON compliance_audit_log (recorded_at, id);
CREATE INDEX compliance_audit_log_retention_idx
  ON compliance_audit_log (retention_until);
CREATE INDEX compliance_audit_log_lead_idx
  ON compliance_audit_log (lead_id, id);

CREATE TRIGGER compliance_audit_log_no_update BEFORE UPDATE ON compliance_audit_log
  BEGIN SELECT RAISE(ABORT, 'compliance_audit_log is append-only'); END;
CREATE TRIGGER compliance_audit_log_no_delete BEFORE DELETE ON compliance_audit_log
  BEGIN SELECT RAISE(ABORT, 'compliance_audit_log is append-only'); END;
