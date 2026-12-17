-- t4bs/T7 (brief pendingbusiness/F5): the game's existing passkeys sign in on the
-- shared /owner passkey login that the dl-t4bs Worker serves on private.t4bs.com.
--
-- Tag every credential with the WebAuthn rpId it was created under. Every key in this
-- table was registered under rpId "t4bs.com" (wrangler.toml RP_ID; valid for
-- https://private.t4bs.com), so the backfill is the apex. The shared login offers a
-- tagged key only for its own rpId; a NULL or blank rp_id would be offered everywhere.
-- Lazily tagged keys follow the same rule (dl-t4bs bumps the counter and fills rp_id
-- only when it is still empty).
--
-- Additive only: no row or column is dropped or rewritten except rp_id itself.
-- Rollback (docs/SHARED-LOGIN.md): ALTER TABLE credentials DROP COLUMN rp_id;
ALTER TABLE credentials ADD COLUMN rp_id TEXT;
UPDATE credentials SET rp_id = 't4bs.com' WHERE rp_id IS NULL OR TRIM(rp_id) = '';
