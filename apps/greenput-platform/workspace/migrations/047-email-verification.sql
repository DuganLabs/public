-- @apply: per-statement
-- 047 — email validation & verification tokens (users + customers) via Twilio SendGrid.
ALTER TABLE users ADD COLUMN email_verified_at TEXT;
ALTER TABLE customers ADD COLUMN email_verified_at TEXT;
CREATE TABLE IF NOT EXISTS email_verification_tokens (id TEXT PRIMARY KEY, subject_type TEXT NOT NULL CHECK(subject_type IN ('user','customer','consumer')), subject_id TEXT NOT NULL, email TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_subject ON email_verification_tokens(subject_type, subject_id);
