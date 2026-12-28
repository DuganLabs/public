-- A prospective business must not resolve in either the lead router or
-- the public hostname resolver. Keep staged versions out of both sources.
CREATE TABLE IF NOT EXISTS tenant_site_preparations (
  slug TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  domain TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  prepared_by TEXT,
  prepared_at INTEGER,
  PRIMARY KEY (slug, revision),
  CHECK ((prepared_by IS NULL) = (prepared_at IS NULL))
);
CREATE INDEX IF NOT EXISTS tenant_site_preparation_domain ON tenant_site_preparations(domain);
