-- Record the WebAuthn rpId a passkey was created under or first succeeded on.
-- Untagged rows stay usable on every site until a successful login tags them.
ALTER TABLE owner_passkeys ADD COLUMN rp_id TEXT;
CREATE INDEX IF NOT EXISTS idx_owner_passkeys_rp_id ON owner_passkeys(rp_id);
