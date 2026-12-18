-- T9 (greenput F7): Append-only consent ledger service. Additive only (no existing tables altered or dropped).
--
-- Compliance architecture (TCPA 47 CFR 64.1200(a)(2), (f)(9); GDPR Art. 7(1), Art. 5(2), Art. 17; CCPA 11 CCR 7004):
--   1. disclosure_versions: immutable disclosure text stored by version ID with a SHA-256 content hash.
--      Triggers reject UPDATE and DELETE so consent records can never reference mutable disclosure text.
--   2. consent_ledger: strictly append-only event stream storing pseudonymous subject_id and the minimal
--      proof-of-consent stub. Triggers reject UPDATE and DELETE permanently; current consent state is derived.
--   3. consent_ledger_context: erasable sidecar keyed by event_id storing network/contact PII
--      (ip_hash, sealed ip_enc, user_agent, contact_hash, sealed contact_enc). Erasure (F15/F16)
--      irreversibly deletes these rows for a subject while leaving the immutable proof-of-consent stub
--      in consent_ledger intact.
--   4. consent_erasures: append-only audit trail of completed subject erasures.

CREATE TABLE disclosure_versions (
  id           TEXT PRIMARY KEY,
  version      TEXT NOT NULL,
  text         TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE UNIQUE INDEX disclosure_versions_version_hash ON disclosure_versions (version, content_hash);

CREATE TRIGGER disclosure_versions_no_update BEFORE UPDATE ON disclosure_versions
  BEGIN SELECT RAISE(ABORT, 'disclosure_versions is immutable'); END;
CREATE TRIGGER disclosure_versions_no_delete BEFORE DELETE ON disclosure_versions
  BEGIN SELECT RAISE(ABORT, 'disclosure_versions is immutable'); END;

-- Seed canonical GreenPut v2 disclosure (Warren's Dec 14, 2026 wording from libs/greenput/src/consent.js).
INSERT INTO disclosure_versions (id, version, text, content_hash, created_at) VALUES (
  'v2',
  'v2',
  'Yes, email me news and updates about GreenPut from greenput.com. I can unsubscribe at any time with the link in every email.',
  '50ea5013a09488725c619a1ef680d6323e3f33d87bd251514b6e4da979216b17',
  '2026-12-14T00:00:00.000Z'
);

CREATE TABLE consent_ledger (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id            TEXT NOT NULL,
  channel               TEXT NOT NULL CHECK (channel IN ('call', 'sms', 'email')),
  purpose               TEXT NOT NULL,
  seller_id             TEXT NOT NULL,
  event_type            TEXT NOT NULL CHECK (event_type IN ('grant', 'revoke', 'expire', 're_consent', 'unsubscribe', 'suppression', 'bounce', 'complaint')),
  disclosure_version_id TEXT REFERENCES disclosure_versions(id),
  disclosure_hash       TEXT,
  page_url              TEXT,
  occurred_at           TEXT NOT NULL,
  capture_method        TEXT NOT NULL,
  turnstile_result      TEXT,
  expires_at            TEXT,
  ref_event_id          INTEGER REFERENCES consent_ledger(id),
  metadata_json         TEXT
);
CREATE INDEX consent_ledger_check_idx ON consent_ledger (subject_id, channel, purpose, seller_id, occurred_at, id);
CREATE INDEX consent_ledger_global_idx ON consent_ledger (subject_id, channel, seller_id, occurred_at, id);
CREATE INDEX consent_ledger_subject_idx ON consent_ledger (subject_id, id);

CREATE TRIGGER consent_ledger_no_update BEFORE UPDATE ON consent_ledger
  BEGIN SELECT RAISE(ABORT, 'consent_ledger is append-only'); END;
CREATE TRIGGER consent_ledger_no_delete BEFORE DELETE ON consent_ledger
  BEGIN SELECT RAISE(ABORT, 'consent_ledger is append-only'); END;

CREATE TABLE consent_ledger_context (
  event_id     INTEGER PRIMARY KEY REFERENCES consent_ledger(id),
  subject_id   TEXT NOT NULL,
  ip_hash      TEXT,
  ip_enc       TEXT,
  user_agent   TEXT,
  contact_hash TEXT,
  contact_enc  TEXT
);
CREATE INDEX consent_ledger_context_subject ON consent_ledger_context (subject_id);

CREATE TABLE consent_erasures (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id    TEXT NOT NULL,
  erased_at     TEXT NOT NULL,
  scrubbed_rows INTEGER NOT NULL DEFAULT 0,
  reason        TEXT
);
CREATE INDEX consent_erasures_subject ON consent_erasures (subject_id);

CREATE TRIGGER consent_erasures_no_update BEFORE UPDATE ON consent_erasures
  BEGIN SELECT RAISE(ABORT, 'consent_erasures is append-only'); END;
CREATE TRIGGER consent_erasures_no_delete BEFORE DELETE ON consent_erasures
  BEGIN SELECT RAISE(ABORT, 'consent_erasures is append-only'); END;

