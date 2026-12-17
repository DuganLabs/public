-- 0007_credentials_rp_id.sql — tag every existing passkey with its WebAuthn rpId
-- (brief F5, card pendingbusiness/T7: one sign-in, the shared /owner login).
--
-- Every credential in this table was registered by this app with
-- RP_ID = "pendingbusiness.com" (the apex; wrangler.toml [vars]). The shared
-- /owner login on private.pendingbusiness.com uses the same apex rpId and reads
-- these rows through the APP service binding (/internal/owner-passkeys), so the
-- keys keep working unchanged: no key material, counter, user or row moves.
-- This migration only records the rpId the keys are bound to, so the shared
-- login offers them for that rpId alone.
--
-- Additive and data-preserving. Rollback (docs/SHARED-LOGIN.md):
--   ALTER TABLE credentials DROP COLUMN rp_id;
-- and redeploy the previous Worker; nothing else depends on the column.
ALTER TABLE credentials ADD COLUMN rp_id TEXT;
UPDATE credentials SET rp_id = 'pendingbusiness.com' WHERE rp_id IS NULL OR trim(rp_id) = '';
