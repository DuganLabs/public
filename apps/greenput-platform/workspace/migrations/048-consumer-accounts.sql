-- @apply: per-statement
-- 048 — first-class global consumer accounts (decoupled from provider CRM customers).
-- consumer_accounts is the identity; consumer_provider_links stitches one global
-- consumer to many provider workspaces' CRM customers rows.
CREATE TABLE IF NOT EXISTS consumer_accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, first_name TEXT NOT NULL, last_name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', verified_phone TEXT, phone_verified_at TEXT, email_verified_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), last_seen_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_consumer_accounts_verified_phone ON consumer_accounts(verified_phone) WHERE verified_phone IS NOT NULL;
CREATE TABLE IF NOT EXISTS consumer_passkeys (id TEXT PRIMARY KEY, consumer_id TEXT NOT NULL REFERENCES consumer_accounts(id) ON DELETE CASCADE, credential_id TEXT NOT NULL UNIQUE, public_key TEXT NOT NULL, counter INTEGER NOT NULL DEFAULT 0, device_type TEXT NOT NULL DEFAULT 'singleDevice', backed_up INTEGER NOT NULL DEFAULT 0, transports TEXT, aaguid TEXT, name TEXT, last_used_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_consumer_passkeys_consumer ON consumer_passkeys(consumer_id);
CREATE TABLE IF NOT EXISTS consumer_oauth_identities (id TEXT PRIMARY KEY, consumer_id TEXT NOT NULL REFERENCES consumer_accounts(id) ON DELETE CASCADE, provider TEXT NOT NULL CHECK(provider IN ('google','apple')), provider_subject TEXT NOT NULL, email TEXT NOT NULL, is_private_relay INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(provider, provider_subject));
CREATE INDEX IF NOT EXISTS idx_consumer_oauth_consumer ON consumer_oauth_identities(consumer_id);
CREATE TABLE IF NOT EXISTS consumer_provider_links (id TEXT PRIMARY KEY, consumer_id TEXT NOT NULL REFERENCES consumer_accounts(id) ON DELETE CASCADE, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(consumer_id, workspace_id), UNIQUE(consumer_id, customer_id));
CREATE INDEX IF NOT EXISTS idx_consumer_links_consumer ON consumer_provider_links(consumer_id);
CREATE INDEX IF NOT EXISTS idx_consumer_links_workspace ON consumer_provider_links(workspace_id);
