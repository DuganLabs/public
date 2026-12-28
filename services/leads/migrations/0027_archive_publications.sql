-- Per-revision decisions for already-reviewed public media. The object store
-- holds the source bytes and rights records, never this publishing database.
CREATE TABLE IF NOT EXISTS tenant_archive_decisions (
  id INTEGER PRIMARY KEY,
  tenant_id INTEGER NOT NULL,
  version INTEGER NOT NULL,
  slug TEXT NOT NULL CHECK(length(slug) BETWEEN 1 AND 72 AND slug NOT GLOB '*[^a-z0-9-]*'),
  manifest_sha256 TEXT NOT NULL CHECK(length(manifest_sha256)=64),
  record_sha256 TEXT NOT NULL CHECK(length(record_sha256)=64),
  action TEXT NOT NULL CHECK(action IN ('release','withdraw','supersede')),
  actor TEXT NOT NULL CHECK((actor='primary_owner' AND action IN ('release','withdraw'))
    OR (actor='publication' AND action='supersede')),
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY(tenant_id,version) REFERENCES tenant_site_configs(tenant_id,version)
);
CREATE INDEX IF NOT EXISTS tenant_archive_recent ON tenant_archive_decisions(tenant_id,slug,id DESC);
CREATE TRIGGER IF NOT EXISTS tenant_archive_no_change BEFORE UPDATE ON tenant_archive_decisions
BEGIN
  SELECT RAISE(ABORT,'archive decisions are append-only');
END;
CREATE TRIGGER IF NOT EXISTS tenant_archive_no_delete BEFORE DELETE ON tenant_archive_decisions
BEGIN
  SELECT RAISE(ABORT,'archive decisions are append-only');
END;

-- A rollback must not silently reactivate previous publication rights. A
-- draft-only edit has no effect. Record the visibility change atomically.
CREATE TRIGGER IF NOT EXISTS tenant_archive_visibility AFTER UPDATE OF coming_soon, marketing_version ON tenants
WHEN OLD.coming_soon IS NOT NEW.coming_soon OR OLD.marketing_version IS NOT NEW.marketing_version
BEGIN
  INSERT INTO tenant_archive_decisions(tenant_id,version,slug,manifest_sha256,record_sha256,action,actor)
    SELECT tenant_id,version,slug,manifest_sha256,record_sha256,'supersede','publication'
    FROM tenant_archive_decisions
    WHERE tenant_id=NEW.id AND action='release' AND id IN (
      SELECT MAX(id) FROM tenant_archive_decisions WHERE tenant_id=NEW.id GROUP BY slug
    );
END;
