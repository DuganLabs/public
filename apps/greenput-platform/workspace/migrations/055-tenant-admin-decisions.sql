-- Historical decisions are independent of the current, replaceable role.
-- No email addresses, challenge values, or raw session information.
CREATE TABLE IF NOT EXISTS tenant_admin_decisions (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  consumer_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('grant','revoke')),
  occurred_at INTEGER NOT NULL,
  grant_epoch INTEGER NOT NULL,
  UNIQUE (site_id, consumer_id, grant_epoch, decision),
  CHECK (grant_epoch <= occurred_at)
);
CREATE INDEX IF NOT EXISTS tenant_admin_history ON tenant_admin_decisions(site_id, occurred_at DESC);
