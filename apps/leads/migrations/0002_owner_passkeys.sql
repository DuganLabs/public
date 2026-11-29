-- Self-hosted WebAuthn Passkey credentials and short-lived challenges
-- shared across all DuganLabs coming-soon / private sites via dl-leads.

CREATE TABLE IF NOT EXISTS owner_passkeys (
  credential_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  public_key_spki TEXT NOT NULL,
  alg INTEGER NOT NULL DEFAULT -7,
  counter INTEGER NOT NULL DEFAULT 0,
  label TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_owner_passkeys_email ON owner_passkeys(email);

CREATE TABLE IF NOT EXISTS auth_challenges (
  challenge TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK(purpose IN ('login', 'register')),
  email TEXT,
  rp_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
