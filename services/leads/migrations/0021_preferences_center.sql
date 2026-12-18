-- greenput T16 (brief F14): Privacy and communication preferences center.
-- Strictly additive. Zero raw PII stored in either table:
--   * consumer_preferences holds pseudonymous subject_id + privacy/cookie/resubscribe-pending state.
--   * preferences_link_requests holds short-lived signed-link metadata (salted contact_hash, masked display
--     contact, random nonce, issuance/expiry/use timestamps) for rate-limiting and replay/revocation checks.

CREATE TABLE IF NOT EXISTS consumer_preferences (
  subject_id TEXT PRIMARY KEY,
  sale_share_opt_out INTEGER NOT NULL DEFAULT 0,
  limit_sensitive_data INTEGER NOT NULL DEFAULT 0,
  cookie_analytics INTEGER NOT NULL DEFAULT 0,
  cookie_advertising INTEGER NOT NULL DEFAULT 0,
  cookie_personalization INTEGER NOT NULL DEFAULT 0,
  resubscribe_pending_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS preferences_link_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id TEXT NOT NULL,
  contact_hash TEXT NOT NULL,
  contact_channel TEXT NOT NULL,
  contact_masked TEXT NOT NULL,
  nonce TEXT NOT NULL UNIQUE,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_pref_links_contact_issued
  ON preferences_link_requests (contact_hash, issued_at);
CREATE INDEX IF NOT EXISTS idx_pref_links_subject_issued
  ON preferences_link_requests (subject_id, issued_at);
