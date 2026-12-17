-- T25 (greenput F23): store the server-side Turnstile result with each lead row. Additive only (two new columns).
-- dl-leads writes a lead only after Cloudflare siteverify returned success, so every new row records 'pass' and the
-- server UTC time of that check. Rows written before this migration stay NULL (result not recorded).
ALTER TABLE leads ADD COLUMN turnstile TEXT;             -- pass (server-side siteverify succeeded before the write)
ALTER TABLE leads ADD COLUMN turnstile_verified_at TEXT; -- server UTC time of that verification
