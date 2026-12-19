-- Immutable versioned Builder manifests per tenant (supports instant rollback).
-- Backwards-compatible extension of services/leads migrations 0001..0022 (ADR 0012).
CREATE TABLE IF NOT EXISTS tenant_site_configs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id       INTEGER NOT NULL REFERENCES tenants (id),
  version         INTEGER NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
  schema_version  INTEGER NOT NULL DEFAULT 1,
  manifest_json   TEXT NOT NULL,          -- Validated SiteManifest JSON (zero secrets/PII)
  manifest_sha256 TEXT NOT NULL,          -- Deterministic content hash / ETag
  published_at    TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (tenant_id, version)
);

CREATE INDEX IF NOT EXISTS tenant_site_configs_active
  ON tenant_site_configs (tenant_id, status, version DESC);

-- Hostname-to-tenant routing table (apex, www, private.*, <slug>.greenput.com).
CREATE TABLE IF NOT EXISTS tenant_hostnames (
  hostname        TEXT PRIMARY KEY,       -- lowercased FQDN, e.g. example.com, private.example.com
  tenant_id       INTEGER NOT NULL REFERENCES tenants (id),
  role            TEXT NOT NULL CHECK (role IN ('public_apex', 'public_www', 'private_owner', 'subdomain')),
  cf_hostname_id  TEXT,                   -- Cloudflare for SaaS custom hostname ID (nullable for *.greenput.com)
  ssl_status      TEXT NOT NULL DEFAULT 'pending', -- pending | active | failed
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS tenant_hostnames_tenant
  ON tenant_hostnames (tenant_id, role);
