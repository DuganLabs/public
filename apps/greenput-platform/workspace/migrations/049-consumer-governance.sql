-- Governance for existing global consumer identities, independent of message consent.
-- No tenants, approved policies, retention periods or permissions are seeded.
CREATE TABLE IF NOT EXISTS consumer_data_businesses (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
  tenant_id INTEGER NOT NULL CHECK (tenant_id > 0),
  contractor_id INTEGER NOT NULL CHECK (contractor_id > 0),
  source TEXT NOT NULL,
  access_limit_per_minute INTEGER NOT NULL CHECK (access_limit_per_minute BETWEEN 1 AND 10000),
  suspended_at INTEGER,
  UNIQUE(tenant_id, contractor_id)
);

-- An explicit verified link to the dl-leads pseudonymous subject is needed to
-- read communication preferences. Reverification invalidates an old link.
CREATE TABLE IF NOT EXISTS consumer_data_subject_links (
  consumer_id TEXT PRIMARY KEY REFERENCES consumer_accounts(id) ON DELETE CASCADE,
  verified_at TEXT NOT NULL,
  subject_id TEXT NOT NULL UNIQUE
);

-- Each approved disclosure is a new revision. Withdraw an offer by setting
-- retired_at. Neither the consumer nor a tenant can approve policy terms.
CREATE TABLE IF NOT EXISTS consumer_data_policies (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES consumer_data_businesses(workspace_id),
  version TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('quote','booking','service','transaction','accounting','warranty')),
  explanation TEXT NOT NULL CHECK (length(trim(explanation)) BETWEEN 1 AND 600),
  mode TEXT NOT NULL CHECK (mode IN ('grant','grant_keep')),
  fields_json TEXT NOT NULL CHECK (json_valid(fields_json)),
  access_ms INTEGER NOT NULL CHECK (access_ms > 0),
  retention_ms INTEGER,
  retention_trigger TEXT,
  approved_at INTEGER,
  retired_at INTEGER,
  CHECK ((mode = 'grant' AND retention_ms IS NULL AND retention_trigger IS NULL)
    OR (mode = 'grant_keep' AND retention_ms IS NOT NULL AND retention_ms > 0
        AND retention_trigger IS NOT NULL AND retention_trigger IN ('granted','job_completed'))),
  UNIQUE (workspace_id, purpose, mode, version)
);

-- Profile values exist here only as a bounded Grant & Keep snapshot.
-- Use opaque account, workspace and link identifiers. Retention decisions
-- must survive removal of a customer link or the underlying account.
CREATE TABLE IF NOT EXISTS consumer_data_grants (
  id TEXT PRIMARY KEY,
  consumer_id TEXT NOT NULL,
  link_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  tenant_id INTEGER NOT NULL,
  contractor_id INTEGER NOT NULL,
  policy_id TEXT NOT NULL REFERENCES consumer_data_policies(id),
  version TEXT NOT NULL,
  explanation TEXT NOT NULL,
  purpose TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('grant','grant_keep')),
  fields_json TEXT NOT NULL CHECK (json_valid(fields_json)),
  granted_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > granted_at),
  revoked_at INTEGER,
  retention_trigger TEXT,
  trigger_at INTEGER,
  job_id TEXT,
  retain_until INTEGER,
  snapshot_json TEXT CHECK (snapshot_json IS NULL OR json_valid(snapshot_json)),
  erased_at INTEGER,
  CHECK ((mode = 'grant' AND snapshot_json IS NULL AND retain_until IS NULL)
    OR (mode = 'grant_keep' AND retain_until IS NOT NULL AND retain_until >= expires_at
      AND ((snapshot_json IS NOT NULL AND erased_at IS NULL) OR (snapshot_json IS NULL AND erased_at IS NOT NULL))))
);
CREATE INDEX IF NOT EXISTS idx_consumer_grants_scope ON consumer_data_grants(consumer_id, workspace_id, granted_at DESC);
CREATE INDEX IF NOT EXISTS idx_consumer_grants_purge ON consumer_data_grants(retain_until) WHERE snapshot_json IS NOT NULL;

-- Reviewed exceptions can delay erasure. They never enable profile reads.
CREATE TABLE IF NOT EXISTS consumer_data_obligations (
  id TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL REFERENCES consumer_data_grants(id),
  kind TEXT NOT NULL CHECK (kind IN ('mandatory','legal_hold')),
  justification TEXT NOT NULL CHECK (length(trim(justification)) > 0),
  jurisdiction TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  trigger TEXT NOT NULL,
  triggered_at INTEGER NOT NULL,
  retain_until INTEGER,
  released_at INTEGER,
  public_explanation TEXT,
  CHECK (kind = 'legal_hold' OR (retain_until IS NOT NULL AND retain_until > triggered_at))
);
CREATE INDEX IF NOT EXISTS idx_consumer_obligations_grant ON consumer_data_obligations(grant_id, released_at);

-- Append-only application log with no profile values, request bodies or tokens.
CREATE TABLE IF NOT EXISTS consumer_data_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  grant_id TEXT,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('grant','revoke','read','deny','rate_limit','erase','suspend','resume')),
  fields_json TEXT,
  occurred_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_consumer_events_grant ON consumer_data_events(grant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_consumer_events_rate ON consumer_data_events(workspace_id, occurred_at DESC);
