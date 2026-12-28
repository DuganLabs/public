-- GreenPut operational boards. Engineering project history stays in git.
CREATE TABLE IF NOT EXISTS business_projects (
  site_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  PRIMARY KEY (site_id, id)
);

-- Each edit inserts a new revision. The primary key arbitrates concurrent
-- changes and the composite foreign key scopes every card to a single tenant.
CREATE TABLE IF NOT EXISTS business_project_cards (
  site_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  status TEXT NOT NULL CHECK (status IN ('idea','proposed','accepted','in_progress','blocked','review','done','dropped')),
  priority TEXT NOT NULL CHECK (priority IN ('P0','P1','P2','P3')),
  assignee TEXT,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (site_id, project_id, id, version),
  FOREIGN KEY (site_id, project_id) REFERENCES business_projects(site_id, id)
);
CREATE INDEX IF NOT EXISTS business_project_assignments
  ON business_project_cards(site_id, assignee, project_id, id, version);
