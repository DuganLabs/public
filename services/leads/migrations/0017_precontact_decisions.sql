-- greenput T12 (brief F10): pre-contact compliance gate decision log (ready for F11 audit log).
-- Strictly additive: one new append-only table and its indexes. Nothing existing is altered, dropped or rewritten.
-- No raw PII: the recipient is stored only as a salted SHA-256 hash and a masked form (+1******1234).
-- NOTE: numbered 0017 because greenput/T11 (F9) landed 0016_opt_out_revocation.sql first.
CREATE TABLE IF NOT EXISTS precontact_decisions (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  decision_id          TEXT NOT NULL UNIQUE,       -- 'pcd_<uuid>'
  evaluated_at         TEXT NOT NULL,              -- server UTC ISO-8601
  decision             TEXT NOT NULL CHECK (decision IN ('allow', 'deny')),
  reasons              TEXT NOT NULL,              -- JSON array of reason codes
  deciding_record_id   TEXT,                       -- PEWC consent_ledger.id, EBR record id, revocation id, ...
  deciding_record_type TEXT,                       -- pewc | ebr_inquiry | ebr_transaction | revocation | internal_dnc
  channel              TEXT,                       -- call | sms
  seller_id            TEXT,
  lead_id              INTEGER,
  recipient_hash       TEXT,                       -- salted SHA-256 of the E.164 phone
  recipient_masked     TEXT,                       -- +1******1234
  recipient_local_time TEXT,                       -- YYYY-MM-DDTHH:MM in the recipient's zone
  recipient_timezone   TEXT,                       -- IANA zone
  timezone_source      TEXT,                       -- explicit | state | zip | area_code | invalid
  recipient_state      TEXT,
  state_rule           TEXT,                       -- federal | state:XX
  quiet_window         TEXT,                       -- HH:MM-HH:MM applied
  dnc_status           TEXT,                       -- fresh | stale | missing | error | not_checked
  dnc_scrubbed_at      TEXT,
  dnc_age_ms           INTEGER,
  national_dnc_listed  INTEGER,
  alert_owner          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS precontact_decisions_evaluated ON precontact_decisions (evaluated_at);
CREATE INDEX IF NOT EXISTS precontact_decisions_recipient ON precontact_decisions (recipient_hash, id);
CREATE INDEX IF NOT EXISTS precontact_decisions_decision ON precontact_decisions (decision, evaluated_at);

CREATE TRIGGER IF NOT EXISTS precontact_decisions_no_update BEFORE UPDATE ON precontact_decisions
  BEGIN SELECT RAISE(ABORT, 'precontact_decisions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS precontact_decisions_no_delete BEFORE DELETE ON precontact_decisions
  BEGIN SELECT RAISE(ABORT, 'precontact_decisions is append-only'); END;
