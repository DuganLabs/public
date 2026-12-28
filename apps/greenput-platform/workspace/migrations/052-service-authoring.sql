-- A workspace must explicitly publish one immutable FSM and rate card pair.
-- An old quote keeps its original pair even after a new revision supersedes it.
-- Nothing here authorizes an existing template or changes a fee.
CREATE TABLE IF NOT EXISTS workspace_service_revisions (
  id TEXT PRIMARY KEY REFERENCES pricing_fsm_versions(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  rate_card_version_id TEXT NOT NULL REFERENCES rate_card_versions(id),
  definition_json TEXT NOT NULL CHECK (json_valid(definition_json)),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  publication_id TEXT UNIQUE,
  published_at TEXT,
  published_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  withdrawn_at TEXT,
  withdrawn_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  CHECK ((publication_id IS NULL) = (published_at IS NULL)),
  CHECK (withdrawn_at IS NULL OR published_at IS NOT NULL),
  UNIQUE (workspace_id, slug, revision)
);
CREATE INDEX IF NOT EXISTS idx_service_revisions_published
  ON workspace_service_revisions(workspace_id, slug)
  WHERE published_at IS NOT NULL AND withdrawn_at IS NULL;
