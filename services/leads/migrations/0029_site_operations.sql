-- Empty by default. Reviewed owner, host readiness and module entitlements
-- are operator inputs. Neither a proposal nor a grant can populate them.
ALTER TABLE tenants ADD COLUMN site_review TEXT CHECK(site_review IS NULL OR json_valid(site_review));
ALTER TABLE tenants ADD COLUMN site_private INTEGER NOT NULL DEFAULT 0 CHECK(site_private IN (0,1));
ALTER TABLE tenants ADD COLUMN site_managed INTEGER NOT NULL DEFAULT 0 CHECK(site_managed IN (0,1));
CREATE TABLE tenant_site_receipts (
  tenant_id INTEGER NOT NULL REFERENCES tenants(id),
  generation INTEGER NOT NULL,
  review TEXT,
  draft INTEGER,
  marketing INTEGER,
  approved INTEGER NOT NULL,
  visibility TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, generation)
);
ALTER TABLE tenant_site_preparations ADD COLUMN site_purpose TEXT;

-- Capture every generation, including changes from the legacy private editor.
CREATE TRIGGER site_receipt AFTER UPDATE OF site_generation ON tenants
WHEN NEW.site_generation <> OLD.site_generation AND NEW.site_review IS NOT NULL
BEGIN
  INSERT INTO tenant_site_receipts(tenant_id,generation,review,draft,marketing,approved,visibility,recorded_at)
  VALUES(NEW.id,NEW.site_generation,json_extract(NEW.site_review,'$.receipt'),
    NEW.draft_version,NEW.marketing_version,NEW.approved_draft_generation IS NEW.site_generation,
    CASE WHEN NEW.site_private=1 THEN 'private' WHEN NEW.coming_soon=1 THEN 'coming-soon' ELSE 'public' END,
    strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
