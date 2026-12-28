-- Single-use tenant handoffs, bound to both authorized site and exact host.
-- No global cookie, one-time proof or local cookie is stored in plaintext.
CREATE TABLE IF NOT EXISTS tenant_handoffs (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  hostname TEXT NOT NULL,
  sealed_session TEXT,
  proof_hash TEXT UNIQUE,
  session_hash TEXT UNIQUE,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  claimed_at INTEGER,
  closed_at INTEGER,
  CHECK (expires_at > issued_at),
  CHECK (
    (closed_at IS NOT NULL AND sealed_session IS NULL AND proof_hash IS NULL AND session_hash IS NULL)
    OR (closed_at IS NULL AND sealed_session IS NOT NULL AND (
      (claimed_at IS NULL AND proof_hash IS NOT NULL AND session_hash IS NULL)
      OR (claimed_at IS NOT NULL AND proof_hash IS NULL AND session_hash IS NOT NULL)
    ))
  )
);
CREATE INDEX IF NOT EXISTS tenant_handoff_expiry
  ON tenant_handoffs(expires_at) WHERE closed_at IS NULL;
