-- T17 (greenput F15): Backend DSAR engine (intake, verification, deadline clock, export tokens, contractor notices).
-- Strictly additive migration: creates dsar_requests, dsar_export_tokens, and dsar_contractor_notices.
-- Nothing in existing tables is altered or dropped.
-- Append-only tables (consent_ledger, consent_disclosures, consent_events, consent_texts,
-- precontact_decisions, compliance_audit_log) are never mutated by DSAR workflows.

CREATE TABLE dsar_requests (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  request_uid              TEXT NOT NULL UNIQUE,
  request_type             TEXT NOT NULL,            -- access | export | correction | erasure
  jurisdiction             TEXT NOT NULL DEFAULT 'both', -- gdpr | ccpa | both (shorter clock wins)
  intake_channel           TEXT NOT NULL DEFAULT 'api',  -- web_form | email | toll_free | api | owner
  subject_id               TEXT NOT NULL,            -- pseudonymous sub_<sha256> (never raw PII)
  contact_channel          TEXT NOT NULL,            -- email | sms
  contact_hash             TEXT NOT NULL,            -- salted SHA-256 of normalized contact
  contact_enc              TEXT,                     -- optional AES-256-GCM sealed contact; cleared on erasure
  source                   TEXT,                     -- optional tenant/source tag
  status                   TEXT NOT NULL DEFAULT 'pending_verification',
                                                     -- pending_verification | verified | in_progress | fulfilled | unverifiable | denied_exception | rejected
  verification_method      TEXT NOT NULL DEFAULT 'email_code', -- email_code | sms_verify | manual_owner
  verification_code_hash   TEXT,                     -- HMAC-SHA-256 of verification code; cleared after use/expiry
  verification_expires_at  TEXT,
  verification_attempts    INTEGER NOT NULL DEFAULT 0,
  verified_at              TEXT,
  unverifiable_reason      TEXT,
  unverifiable_response    TEXT,
  received_at              TEXT NOT NULL,            -- server UTC ISO-8601 timestamp
  initial_deadline_at      TEXT NOT NULL,            -- 30d GDPR / 45d CCPA (shorter wins)
  due_at                   TEXT NOT NULL,            -- initial_deadline_at + extension_days
  extension_days           INTEGER NOT NULL DEFAULT 0,
  extension_reason         TEXT,
  extension_notified_at    TEXT,
  extended_at              TEXT,
  correction_payload_json  TEXT,                     -- optional structured correction fields; cleared on erasure
  exception_codes_json     TEXT NOT NULL DEFAULT '[]',
  exception_notes          TEXT,
  fulfillment_summary_json TEXT,                     -- PII-free counts/summary of fulfillment
  completed_at             TEXT,
  updated_at               TEXT NOT NULL
);

CREATE INDEX dsar_requests_status_due ON dsar_requests (status, due_at);
CREATE INDEX dsar_requests_subject ON dsar_requests (subject_id, received_at DESC);
CREATE INDEX dsar_requests_contact_hash ON dsar_requests (contact_hash);

CREATE TABLE dsar_export_tokens (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id       TEXT NOT NULL UNIQUE,
  request_id     INTEGER NOT NULL REFERENCES dsar_requests(id),
  subject_id     TEXT NOT NULL,
  format         TEXT NOT NULL,                      -- json | csv
  token_hash     TEXT NOT NULL UNIQUE,               -- SHA-256 of signed token (raw token never stored)
  payload_hash   TEXT NOT NULL,                      -- SHA-256 of generated export body
  expires_at     TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  downloaded_at  TEXT,
  download_count INTEGER NOT NULL DEFAULT 0,
  revoked_at     TEXT
);

CREATE INDEX dsar_export_tokens_request ON dsar_export_tokens (request_id, created_at DESC);

CREATE TABLE dsar_contractor_notices (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id       INTEGER NOT NULL REFERENCES dsar_requests(id),
  contractor_id    INTEGER NOT NULL REFERENCES contractors(id),
  tenant_id        INTEGER REFERENCES tenants(id),
  subject_id       TEXT NOT NULL,
  notice_type      TEXT NOT NULL DEFAULT 'erasure',  -- erasure | correction
  status           TEXT NOT NULL DEFAULT 'sent',     -- queued | sent | acknowledged | failed
  delivery_channel TEXT NOT NULL DEFAULT 'email',    -- email | webhook | manual
  sent_at          TEXT NOT NULL,
  acknowledged_at  TEXT,
  ack_actor        TEXT,                             -- opaque actor ID (never raw PII)
  ack_notes        TEXT,                             -- PII-free acknowledgement note
  lead_ids_json    TEXT NOT NULL DEFAULT '[]',
  UNIQUE (request_id, contractor_id)
);

CREATE INDEX dsar_contractor_notices_contractor ON dsar_contractor_notices (contractor_id, status);
