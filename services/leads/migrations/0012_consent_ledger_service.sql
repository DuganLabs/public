-- T9 (greenput F7): Append-only consent ledger service.
-- Strictly additive migration: creates consent_disclosures, consent_ledger, and consent_ledger_contacts.
-- Nothing in existing tables is altered or dropped.
--
-- Retention & erasure (F15 / F16 / TCPA 28 U.S.C. 1658):
-- * consent_disclosures and consent_ledger are strictly append-only (UPDATE and DELETE abort via triggers).
-- * consent_ledger stores only pseudonymous subject_id and salted ip_hash (never raw email/phone/IP),
--   plus retention_until (default +4 years UTC) so proof-of-consent stubs survive DSAR erasure.
-- * consent_ledger_contacts holds optional AES-256-GCM sealed contact/IP ciphertext keyed by ledger_id;
--   DSAR erasure deletes rows from consent_ledger_contacts and appends an 'erasure' stub to consent_ledger.

CREATE TABLE consent_disclosures (
  version_id   TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,         -- SHA-256 hex of exact rendered disclosure text
  text         TEXT NOT NULL,         -- immutable disclosure text
  source       TEXT,                  -- optional tenant/source tag
  locale       TEXT NOT NULL DEFAULT 'en-US',
  created_at   TEXT NOT NULL          -- server UTC ISO-8601 timestamp
);

CREATE INDEX consent_disclosures_hash ON consent_disclosures (content_hash);

CREATE TRIGGER consent_disclosures_no_update BEFORE UPDATE ON consent_disclosures
  BEGIN SELECT RAISE(ABORT, 'consent_disclosures is append-only'); END;
CREATE TRIGGER consent_disclosures_no_delete BEFORE DELETE ON consent_disclosures
  BEGIN SELECT RAISE(ABORT, 'consent_disclosures is append-only'); END;

CREATE TABLE consent_ledger (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id              TEXT NOT NULL,            -- pseudonymous subject ID (no raw PII)
  channel                 TEXT NOT NULL,            -- call | sms | email
  purpose                 TEXT NOT NULL,            -- normalized purpose slug (or '*' for revocations/suppressions)
  seller_id               TEXT NOT NULL DEFAULT '', -- seller/contractor ID ('' for global/platform scope)
  event_type              TEXT NOT NULL,            -- grant | revoke | expire | re-consent | unsubscribe | suppression | bounce | complaint | erasure
  disclosure_version_id   TEXT REFERENCES consent_disclosures(version_id),
  disclosure_content_hash TEXT,                     -- immutable snapshot of consent_disclosures.content_hash
  page_url                TEXT,
  recorded_at             TEXT NOT NULL,            -- server UTC ISO-8601 timestamp
  expires_at              TEXT,                     -- optional UTC ISO-8601 expiry timestamp
  retention_until         TEXT NOT NULL,            -- UTC ISO-8601 retention floor (default +4 years)
  ip_hash                 TEXT,                     -- salted SHA-256 of client IP
  user_agent              TEXT,                     -- truncated user agent (<= 300 chars)
  capture_method          TEXT NOT NULL,            -- web_form | double_opt_in_code | double_opt_in_link | one_click_unsubscribe | mail_event | api | admin | dsar_erasure
  turnstile_result        TEXT,                     -- pass | fail | NULL
  source                  TEXT,                     -- optional tenant/source tag
  ref_event_id            INTEGER,                  -- optional prior consent_ledger.id reference
  reason                  TEXT                      -- optional structured reason code
);

CREATE INDEX consent_ledger_check_idx
  ON consent_ledger (subject_id, channel, purpose, seller_id, id);
CREATE INDEX consent_ledger_subject_channel_idx
  ON consent_ledger (subject_id, channel, id);
CREATE INDEX consent_ledger_retention_idx
  ON consent_ledger (retention_until);

CREATE TRIGGER consent_ledger_no_update BEFORE UPDATE ON consent_ledger
  BEGIN SELECT RAISE(ABORT, 'consent_ledger is append-only'); END;
CREATE TRIGGER consent_ledger_no_delete BEFORE DELETE ON consent_ledger
  BEGIN SELECT RAISE(ABORT, 'consent_ledger is append-only'); END;

CREATE TABLE consent_ledger_contacts (
  ledger_id   INTEGER PRIMARY KEY REFERENCES consent_ledger(id),
  subject_id  TEXT NOT NULL,
  contact_enc TEXT,                                 -- AES-256-GCM ciphertext of contact (email/phone)
  ip_enc      TEXT,                                 -- AES-256-GCM ciphertext of client IP
  created_at  TEXT NOT NULL
);

CREATE INDEX consent_ledger_contacts_subject ON consent_ledger_contacts (subject_id);
