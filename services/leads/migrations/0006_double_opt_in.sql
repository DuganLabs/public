-- T21 (greenput F19): email double opt-in. Additive only: every existing row stays 'confirmed', so the
-- leads view, stats, CSV and pilot routing behave exactly as before. New signups from a tenant with
-- signup.doubleOptIn.enabled are stored 'pending' and only count as leads once the emailed link is used.
-- States: pending | confirmed | unsubscribed | suppressed (submitted is transient, never stored).
ALTER TABLE leads ADD COLUMN status TEXT NOT NULL DEFAULT 'confirmed';
ALTER TABLE leads ADD COLUMN confirmed_at TEXT;
ALTER TABLE leads ADD COLUMN doi_nonce TEXT;                       -- the one live confirmation token; cleared on use
ALTER TABLE leads ADD COLUMN doi_sends INTEGER NOT NULL DEFAULT 0;  -- confirmation emails issued (resend cap)
ALTER TABLE leads ADD COLUMN doi_last_sent_at TEXT;                 -- resend throttle

-- Consent ledger stand-in until greenput F7 ships its own: one row per request / resend / confirm / expire.
CREATE TABLE consent_events (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id         INTEGER NOT NULL,
  event           TEXT NOT NULL,        -- request | resend | confirm | expire
  nonce           TEXT,
  source          TEXT NOT NULL,        -- the site
  consent_version TEXT,                 -- disclosure version the visitor saw
  page_url        TEXT,
  ip_hash         TEXT,                 -- salted hash, never the raw IP (same as leads.ip_hash)
  user_agent      TEXT,
  created_at      TEXT NOT NULL
);
CREATE UNIQUE INDEX consent_events_once ON consent_events (lead_id, event, nonce) WHERE nonce IS NOT NULL;
CREATE INDEX consent_events_ip ON consent_events (ip_hash, created_at);
