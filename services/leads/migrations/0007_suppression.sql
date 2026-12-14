-- T23 (greenput F21): global suppression list and soft-bounce counter. Additive only (two new tables, nothing altered).
-- Addresses are stored as a salted SHA-256 only, so suppression keeps working after an erasure request deletes the lead row (F15).
CREATE TABLE suppressions (
  email_hash TEXT PRIMARY KEY,
  reason     TEXT NOT NULL,   -- hard_bounce | complaint | soft_bounce_limit
  source     TEXT,            -- the site whose mail produced the event, when known
  created_at TEXT NOT NULL
);
CREATE TABLE soft_bounces (
  email_hash TEXT PRIMARY KEY,
  n          INTEGER NOT NULL DEFAULT 0,
  last_at    TEXT NOT NULL
);
