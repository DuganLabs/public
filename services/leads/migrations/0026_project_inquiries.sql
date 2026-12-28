-- A private inquiry is independent of leads, subscriptions and contractor routing.
-- An erased stub carries no address, question, subject identifier or network hash.
CREATE TABLE IF NOT EXISTS project_inquiries (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  source            TEXT NOT NULL CHECK (source = 'warrendugan'),
  tenant_id         INTEGER NOT NULL REFERENCES tenants(id),
  project_slug      TEXT NOT NULL,
  release_version   INTEGER NOT NULL,
  manifest_sha256   TEXT NOT NULL,
  purpose           TEXT NOT NULL CHECK (purpose = 'project_inquiry'),
  consent_version   TEXT NOT NULL,
  consent_text_hash TEXT NOT NULL REFERENCES consent_texts(text_hash),
  consent_at        TEXT NOT NULL,
  subject_id        TEXT,
  email_enc         TEXT,
  question_enc      TEXT,
  ip_hash           TEXT,
  submission_hash   TEXT UNIQUE,
  held_at           TEXT,
  reviewed_at       TEXT,
  erased_at         TEXT,
  legal_hold        INTEGER NOT NULL DEFAULT 0 CHECK (legal_hold IN (0,1)),
  CHECK (
    (erased_at IS NULL AND subject_id IS NOT NULL AND email_enc IS NOT NULL
      AND question_enc IS NOT NULL AND ip_hash IS NOT NULL AND submission_hash IS NOT NULL)
    OR (erased_at IS NOT NULL AND subject_id IS NULL AND email_enc IS NULL
      AND question_enc IS NULL AND ip_hash IS NULL AND submission_hash IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS project_inquiries_review ON project_inquiries (tenant_id, reviewed_at, id);
CREATE INDEX IF NOT EXISTS project_inquiries_subject ON project_inquiries (subject_id);
CREATE INDEX IF NOT EXISTS project_inquiries_rate ON project_inquiries (ip_hash, consent_at);
