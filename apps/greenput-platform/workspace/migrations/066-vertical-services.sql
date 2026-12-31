-- Subscriptions are opt in. Do not infer grants from a global template, a
-- service slug, a local definition or an existing quote. New terms require
-- withdrawal and a new approval. Keep both receipts for pinned sessions.
CREATE TABLE IF NOT EXISTS vertical_service_subscriptions (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  fsm_id TEXT NOT NULL REFERENCES pricing_fsms(id),
  fsm_version_id TEXT NOT NULL REFERENCES pricing_fsm_versions(id),
  rate_card_version_id TEXT NOT NULL REFERENCES rate_card_versions(id),
  service_zips TEXT NOT NULL CHECK (json_valid(service_zips) AND json_type(service_zips)='array'),
  qualified_until TEXT NOT NULL,
  approved_by TEXT NOT NULL REFERENCES users(id),
  approved_at TEXT NOT NULL DEFAULT (datetime('now')),
  withdrawn_by TEXT REFERENCES users(id),
  withdrawn_at TEXT,
  CHECK ((withdrawn_by IS NULL) = (withdrawn_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vertical_service_current
  ON vertical_service_subscriptions(workspace_id, fsm_id) WHERE withdrawn_at IS NULL;
