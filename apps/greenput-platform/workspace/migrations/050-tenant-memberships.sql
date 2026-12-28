-- An existing verified consumer identity can hold multiple independent roles.
-- No administrator, business relationship or marketing consent is seeded.
CREATE TABLE IF NOT EXISTS tenant_memberships (
  site_id TEXT NOT NULL,
  consumer_id TEXT NOT NULL REFERENCES consumer_accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','employee','contributor','developer','consumer','player')),
  source TEXT NOT NULL CHECK (source IN ('open','invitation','assignment')),
  granted_at INTEGER NOT NULL,
  granted_by TEXT NOT NULL,
  revoked_at INTEGER,
  revoked_by TEXT,
  PRIMARY KEY (site_id, consumer_id, role),
  CHECK (source = 'assignment' OR role IN ('player','consumer','developer')),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

-- Only tenant-keyed recipient proofs and digests of outstanding tokens are
-- persisted. Each decision retains its own time and opaque actor identifier.
CREATE TABLE IF NOT EXISTS tenant_invitations (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('player','consumer','developer')),
  recipient_hash TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('waitlist','import')),
  lead_id INTEGER,
  status TEXT NOT NULL CHECK (status IN ('review','approved','accepted','revoked','expired')),
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  approved_at INTEGER,
  approved_by TEXT,
  expires_at INTEGER,
  token_hash TEXT UNIQUE,
  accepted_at INTEGER,
  accepted_by TEXT,
  claim_id TEXT UNIQUE,
  revoked_at INTEGER,
  revoked_by TEXT,
  CHECK ((source = 'waitlist') = (lead_id IS NOT NULL)),
  CHECK ((status = 'approved') = (token_hash IS NOT NULL)),
  CHECK (status IN ('review','revoked') OR
    (approved_at IS NOT NULL AND approved_by IS NOT NULL AND expires_at IS NOT NULL AND expires_at > approved_at)),
  CHECK (status <> 'accepted' OR
    (accepted_at IS NOT NULL AND accepted_at < expires_at AND accepted_by IS NOT NULL AND claim_id IS NOT NULL)),
  CHECK (status <> 'revoked' OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS tenant_invitation_outstanding
  ON tenant_invitations(site_id, recipient_hash) WHERE status IN ('review','approved');
CREATE INDEX IF NOT EXISTS tenant_invitation_history
  ON tenant_invitations(site_id, created_at DESC);
