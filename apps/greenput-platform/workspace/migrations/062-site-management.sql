-- Separate management rights from commercial mappings and consumer roles.
-- Only an independently reviewed operation may insert or revoke these rows.
CREATE TABLE IF NOT EXISTS site_management_grants (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  tenant_id INTEGER NOT NULL CHECK(tenant_id > 0),
  site_id TEXT NOT NULL,
  apex_host TEXT NOT NULL,
  owner_subject TEXT NOT NULL CHECK(length(owner_subject)=43),
  can_plan_dns INTEGER NOT NULL DEFAULT 0 CHECK(can_plan_dns IN (0,1)),
  reviewed_at INTEGER NOT NULL CHECK(reviewed_at > 0),
  expires_at INTEGER NOT NULL CHECK(expires_at > reviewed_at),
  revoked_at INTEGER CHECK(revoked_at >= reviewed_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS site_management_current
  ON site_management_grants(workspace_id,user_id,site_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS site_management_subject
  ON site_management_grants(tenant_id,owner_subject) WHERE revoked_at IS NULL;

-- Inert, reviewable intent only. There is no DNS or certificate writer here.
CREATE TABLE IF NOT EXISTS site_hostname_plans (
  grant_id TEXT PRIMARY KEY NOT NULL REFERENCES site_management_grants(id),
  hostname TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  updated_at INTEGER NOT NULL
);
