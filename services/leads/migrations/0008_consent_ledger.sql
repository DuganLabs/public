-- Consent ledger v2 (Warren's Dec 14 consent/verification rework; greenput F7/F19). Legal proof of consent:
-- * consent_events becomes append-only: triggers reject every UPDATE and DELETE (also of the rows copied below).
-- * lead_id becomes nullable, because a checkbox submit is recorded even when no lead row exists (failed Turnstile,
--   suppressed address). SQLite cannot drop NOT NULL in place, so the table is rebuilt: every existing row is copied
--   with its id, the indexes are recreated, and AUTOINCREMENT continues after the highest copied id.
-- * consent_texts keeps every consent wording ever shown, keyed by the SHA-256 of the exact rendered text.
-- * leads gains the per-lead consent text hash and the hashed 6-digit verification code (never stored in clear).
-- Retention: docs/adr/0008-basenative-greenput-boundary.md (consent records outlive unsubscribe and erasure of the lead).
CREATE TABLE consent_events_v2 (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id         INTEGER,              -- NULL when no lead row exists (Turnstile failed, suppressed address)
  event           TEXT NOT NULL,        -- submit | request | resend | confirm | code_fail | expire | unsubscribe | suppress
  nonce           TEXT,
  source          TEXT NOT NULL,        -- tenant source tag
  consent_version TEXT,                 -- CONSENT_VERSION the visitor saw
  page_url        TEXT,
  ip_hash         TEXT,                 -- salted hash (rate limits); the address itself only encrypted in ip_enc
  user_agent      TEXT,
  created_at      TEXT NOT NULL,        -- server UTC timestamp
  email_hash      TEXT,                 -- salted SHA-256 of the address (same hash as suppressions)
  email_enc       TEXT,                 -- AES-256-GCM ciphertext of the address (key CONSENT_ENC_KEY, Doppler duganlabs only)
  ip_enc          TEXT,                 -- AES-256-GCM ciphertext of the client IP
  domain          TEXT,                 -- host the form was served on
  text_hash       TEXT,                 -- consent_texts.text_hash of the exact rendered consent text
  checkbox        INTEGER,              -- consent checkbox state on submit (1 = ticked)
  turnstile       TEXT,                 -- pass | fail (submit events)
  method          TEXT,                 -- link | code (confirm events)
  ref_event_id    INTEGER               -- the submit event a confirm / unsubscribe belongs to
);
INSERT INTO consent_events_v2 (id, lead_id, event, nonce, source, consent_version, page_url, ip_hash, user_agent, created_at)
  SELECT id, lead_id, event, nonce, source, consent_version, page_url, ip_hash, user_agent, created_at FROM consent_events;
DROP TABLE consent_events;
ALTER TABLE consent_events_v2 RENAME TO consent_events;
CREATE UNIQUE INDEX consent_events_once ON consent_events (lead_id, event, nonce) WHERE nonce IS NOT NULL;
CREATE INDEX consent_events_ip ON consent_events (ip_hash, created_at);
CREATE INDEX consent_events_lead ON consent_events (lead_id, id);

CREATE TABLE consent_texts (
  text_hash  TEXT PRIMARY KEY,         -- SHA-256 hex of text
  version    TEXT NOT NULL,            -- CONSENT_VERSION
  text       TEXT NOT NULL,            -- the exact rendered consent statement
  created_at TEXT NOT NULL
);

CREATE TRIGGER consent_events_no_update BEFORE UPDATE ON consent_events BEGIN SELECT RAISE(ABORT, 'consent_events is append-only'); END;
CREATE TRIGGER consent_events_no_delete BEFORE DELETE ON consent_events BEGIN SELECT RAISE(ABORT, 'consent_events is append-only'); END;
CREATE TRIGGER consent_texts_no_update BEFORE UPDATE ON consent_texts BEGIN SELECT RAISE(ABORT, 'consent_texts is append-only'); END;
CREATE TRIGGER consent_texts_no_delete BEFORE DELETE ON consent_texts BEGIN SELECT RAISE(ABORT, 'consent_texts is append-only'); END;

ALTER TABLE leads ADD COLUMN consent_text_hash TEXT;
ALTER TABLE leads ADD COLUMN doi_code_hash TEXT;                          -- SHA-256 over secret, nonce and code; cleared on use
ALTER TABLE leads ADD COLUMN doi_code_expires_at TEXT;
ALTER TABLE leads ADD COLUMN doi_code_attempts INTEGER NOT NULL DEFAULT 0; -- wrong guesses on the live code (cap 5)
