-- Existing 0023 published manifests are the launch signups. Pin that version
-- on first edit. The existing read path still sees exactly the public surface.
ALTER TABLE tenants ADD COLUMN site_generation INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tenants ADD COLUMN signup_version INTEGER;
ALTER TABLE tenants ADD COLUMN draft_version INTEGER;
ALTER TABLE tenants ADD COLUMN marketing_version INTEGER;
ALTER TABLE tenants ADD COLUMN coming_soon INTEGER NOT NULL DEFAULT 1 CHECK (coming_soon IN (0,1));

-- Saving, advancing the pointer and invalidating stale forms are one statement.
CREATE TRIGGER site_save AFTER INSERT ON tenant_site_configs WHEN NEW.status = 'draft'
BEGIN
  UPDATE tenants SET
    signup_version = COALESCE(signup_version, (SELECT MAX(version) FROM tenant_site_configs
      WHERE tenant_id = NEW.tenant_id AND status = 'published')),
    draft_version = NEW.version,
    site_generation = site_generation + 1
  WHERE id = NEW.tenant_id;
  SELECT RAISE(ABORT, 'missing launch page') WHERE
    (SELECT signup_version FROM tenants WHERE id = NEW.tenant_id) IS NULL;
END;

-- A marketing revision can have a publication timestamp even while the
-- signup is visible. A never-published draft has no such timestamp.
CREATE TRIGGER site_promote AFTER UPDATE OF marketing_version, coming_soon ON tenants
BEGIN
  SELECT RAISE(ABORT, 'missing publication') WHERE NEW.signup_version IS NULL OR
    NEW.marketing_version IS NULL OR NOT EXISTS (SELECT 1 FROM tenant_site_configs
      WHERE tenant_id = NEW.id AND version = NEW.marketing_version
      AND version <> NEW.signup_version AND (version = NEW.draft_version OR published_at IS NOT NULL));
  UPDATE tenant_site_configs SET status = 'archived'
    WHERE tenant_id = NEW.id AND status = 'published';
  UPDATE tenant_site_configs SET
    published_at = COALESCE(published_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    status = CASE WHEN NEW.coming_soon = 0 THEN 'published' ELSE 'archived' END
    WHERE tenant_id = NEW.id AND version = NEW.marketing_version;
  UPDATE tenant_site_configs SET status = 'published'
    WHERE tenant_id = NEW.id AND version = NEW.signup_version AND NEW.coming_soon = 1;
END;

CREATE TRIGGER site_immutable BEFORE UPDATE OF tenant_id, version, schema_version,
  manifest_json, manifest_sha256 ON tenant_site_configs
BEGIN
  SELECT RAISE(ABORT, 'save a new site revision');
END;
