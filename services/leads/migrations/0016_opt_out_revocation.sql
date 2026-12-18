-- T11 (greenput F9): Opt-out, STOP handling, internal DNC list, review queue, and contractor propagation.
-- Strictly additive migration (0016 to avoid collision with T10's 0015_pewc_lead_link.sql).
-- Nothing in existing tables is altered or dropped.
--
-- Privacy & compliance (TCPA 47 CFR 64.1200(a)(10) & 64.1200(d)):
-- * internal_dnc stores salted contact hashes and pseudonymous subject_id (never raw PII) for F10 pre-contact checks.
-- * opt_out_review_queue holds free-text revocation candidates with a 24-hour review SLA and AES-256-GCM sealed excerpts;
--   every queued item is treated as immediately revoked in consent_ledger and internal_dnc before review.
-- * revocation_propagations tracks contractor notification and acknowledgement with a 10-business-day legal deadline.
-- * twilio_inbound_events deduplicates inbound MessageSid deliveries so at most one confirmation is ever issued.

CREATE TABLE internal_dnc (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_hash    TEXT NOT NULL,
  contact_type    TEXT NOT NULL,              -- phone | email
  subject_id      TEXT NOT NULL,
  channel         TEXT NOT NULL DEFAULT 'all', -- all | sms | call | email
  reason          TEXT NOT NULL,
  source          TEXT,
  ledger_event_id INTEGER,
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE (contact_hash, contact_type, channel)
);

CREATE INDEX internal_dnc_lookup_idx ON internal_dnc (contact_hash, contact_type, active);
CREATE INDEX internal_dnc_subject_idx ON internal_dnc (subject_id, active);

CREATE TABLE opt_out_review_queue (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id          TEXT NOT NULL,
  contact_hash        TEXT NOT NULL,
  contact_type        TEXT NOT NULL DEFAULT 'phone',
  channel             TEXT NOT NULL DEFAULT 'sms',
  message_sid         TEXT UNIQUE,
  message_excerpt_enc TEXT,                    -- AES-256-GCM ciphertext (never plaintext PII)
  classification      TEXT NOT NULL,           -- free_text_opt_out | free_text_ambiguous
  status              TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed_opt_out | false_positive
  due_at              TEXT NOT NULL,           -- UTC ISO-8601 (+24h SLA)
  ledger_event_id     INTEGER,
  reviewed_at         TEXT,
  reviewed_by         TEXT,
  review_note         TEXT,
  created_at          TEXT NOT NULL
);

CREATE INDEX opt_out_review_queue_status_idx ON opt_out_review_queue (status, due_at);
CREATE INDEX opt_out_review_queue_subject_idx ON opt_out_review_queue (subject_id, status);

CREATE TABLE revocation_propagations (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  revocation_id   TEXT NOT NULL,
  subject_id      TEXT NOT NULL,
  lead_id         INTEGER REFERENCES leads (id),
  tenant_id       INTEGER REFERENCES tenants (id),
  contractor_id   INTEGER NOT NULL REFERENCES contractors (id),
  channel         TEXT NOT NULL DEFAULT 'all', -- all | sms | call | email
  delivery_method TEXT NOT NULL DEFAULT 'portal_flag', -- webhook | portal_flag | email
  status          TEXT NOT NULL DEFAULT 'pending', -- pending | notified | acknowledged | failed
  deadline_at     TEXT NOT NULL,               -- UTC ISO-8601 (+10 business days)
  notified_at     TEXT,
  acknowledged_at TEXT,
  ack_by          TEXT,
  ack_note        TEXT,
  ledger_event_id INTEGER,
  created_at      TEXT NOT NULL,
  UNIQUE (revocation_id, contractor_id, lead_id)
);

CREATE INDEX revocation_propagations_contractor_idx ON revocation_propagations (contractor_id, status, deadline_at);
CREATE INDEX revocation_propagations_subject_idx ON revocation_propagations (subject_id, created_at);

CREATE TABLE twilio_inbound_events (
  message_sid       TEXT PRIMARY KEY,
  subject_id        TEXT NOT NULL,
  classification    TEXT NOT NULL,             -- keyword_opt_out | free_text_opt_out | not_opt_out
  confirmation_sent INTEGER NOT NULL DEFAULT 0, -- 0 | 1 (at most one confirmation per opt-out)
  ledger_event_id   INTEGER,
  received_at       TEXT NOT NULL
);
