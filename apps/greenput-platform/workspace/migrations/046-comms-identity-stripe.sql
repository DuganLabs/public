-- @apply: per-statement
-- 046 — browser-native comms, identity (passkey metadata, OAuth, Twilio Verify),
-- Web Push subscriptions, and Stripe Test Mode invoices & disputes.
-- Every statement is one line because per-statement mode splits on newlines.
ALTER TABLE users ADD COLUMN verified_phone TEXT;
ALTER TABLE users ADD COLUMN phone_verified_at TEXT;
ALTER TABLE users ADD COLUMN sms_otp_consent_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_verified_phone ON users(verified_phone) WHERE verified_phone IS NOT NULL;
ALTER TABLE webauthn_credentials ADD COLUMN aaguid TEXT;
ALTER TABLE webauthn_credentials ADD COLUMN name TEXT;
ALTER TABLE webauthn_credentials ADD COLUMN last_used_at TEXT;
CREATE TABLE IF NOT EXISTS oauth_identities (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL CHECK(provider IN ('google','apple')), provider_subject TEXT NOT NULL, email TEXT NOT NULL, is_private_relay INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(provider, provider_subject));
CREATE INDEX IF NOT EXISTS idx_oauth_identities_user ON oauth_identities(user_id);
CREATE TABLE IF NOT EXISTS comms_events (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, seq INTEGER NOT NULL, client_id TEXT NOT NULL, sender_id TEXT NOT NULL, sender_name TEXT NOT NULL, event_type TEXT NOT NULL DEFAULT 'message', payload TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(room_id, seq), UNIQUE(room_id, client_id));
CREATE INDEX IF NOT EXISTS idx_comms_events_room_seq ON comms_events(room_id, seq);
CREATE INDEX IF NOT EXISTS idx_comms_events_workspace_seq ON comms_events(workspace_id, seq);
CREATE TABLE IF NOT EXISTS comms_cursors (room_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, last_acked_seq INTEGER NOT NULL DEFAULT 0, last_digest_sent_seq INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(room_id, user_id));
CREATE TABLE IF NOT EXISTS push_subscriptions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, declarative_supported INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_workspace ON push_subscriptions(workspace_id);
CREATE TABLE IF NOT EXISTS stripe_invoices (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, stripe_invoice_id TEXT NOT NULL UNIQUE, stripe_customer_id TEXT NOT NULL, amount_due_cents INTEGER NOT NULL, amount_paid_cents INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'usd', status TEXT NOT NULL, hosted_invoice_url TEXT, invoice_pdf TEXT, paid_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_stripe_invoices_workspace ON stripe_invoices(workspace_id, created_at);
CREATE TABLE IF NOT EXISTS stripe_disputes (id TEXT PRIMARY KEY, workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL, stripe_dispute_id TEXT NOT NULL UNIQUE, stripe_charge_id TEXT NOT NULL, amount_cents INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'usd', reason TEXT, status TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_stripe_disputes_workspace ON stripe_disputes(workspace_id, created_at);
