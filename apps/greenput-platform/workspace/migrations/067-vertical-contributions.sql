-- No release or reviewer access is granted by this migration.
CREATE TABLE IF NOT EXISTS vertical_service_proposals (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  submitted_by TEXT NOT NULL REFERENCES users(id),
  slug TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision>0),
  base_version_id TEXT NOT NULL REFERENCES pricing_fsm_versions(id),
  template_id TEXT NOT NULL REFERENCES rate_card_versions(id),
  proposal_json TEXT NOT NULL CHECK (json_valid(proposal_json)),
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  simulated_by TEXT REFERENCES admin_users(id),
  simulated_at TEXT,
  fixtures_json TEXT CHECK (fixtures_json IS NULL OR json_valid(fixtures_json)),
  decision TEXT CHECK (decision IN ('approved','declined')),
  decided_by TEXT REFERENCES admin_users(id),
  decided_at TEXT,
  published_version_id TEXT UNIQUE REFERENCES pricing_fsm_versions(id),
  UNIQUE (workspace_id,slug,revision)
);

-- The highest sequence wins for new opt-ins. Legacy current_version_id and
-- existing subscriptions are deliberately unaffected. Rollback appends a row.
CREATE TABLE IF NOT EXISTS vertical_service_releases (
  id TEXT NOT NULL PRIMARY KEY,
  fsm_id TEXT NOT NULL REFERENCES pricing_fsms(id),
  sequence INTEGER NOT NULL CHECK (sequence>0),
  proposal_id TEXT NOT NULL REFERENCES vertical_service_proposals(id),
  action TEXT NOT NULL CHECK (action IN ('publish','rollback')),
  fsm_version_id TEXT REFERENCES pricing_fsm_versions(id),
  previous_version_id TEXT REFERENCES pricing_fsm_versions(id),
  actor_id TEXT NOT NULL REFERENCES admin_users(id),
  released_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (fsm_id,sequence)
);
