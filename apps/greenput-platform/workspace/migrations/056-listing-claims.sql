-- External evidence is provisioned only by a trusted reviewer. No raw
-- identities, verification material or permissions are created here.
CREATE TABLE IF NOT EXISTS listing_claim_reviews (
  review_id TEXT PRIMARY KEY NOT NULL CHECK (substr(review_id,1,7)='review_'
    AND length(review_id) BETWEEN 23 AND 71 AND substr(review_id,8) NOT GLOB '*[^0-9a-f]*'),
  site_id TEXT NOT NULL CHECK (site_id='visitnorthwood'),
  tenant_id INTEGER NOT NULL CHECK (tenant_id>0),
  listing_slug TEXT NOT NULL CHECK (length(listing_slug) BETWEEN 1 AND 72 AND listing_slug NOT GLOB '*[^a-z0-9-]*'),
  release_version INTEGER NOT NULL CHECK (release_version>0),
  manifest_sha256 TEXT NOT NULL CHECK (length(manifest_sha256)=64 AND manifest_sha256 NOT GLOB '*[^0-9a-f]*'),
  claimant_ref TEXT NOT NULL CHECK (substr(claimant_ref,1,9)='claimant_'
    AND length(claimant_ref) BETWEEN 25 AND 73 AND substr(claimant_ref,10) NOT GLOB '*[^0-9a-f]*'),
  approved_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at>approved_at),
  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at>=approved_at)
);
CREATE INDEX IF NOT EXISTS listing_reviews_by_release
  ON listing_claim_reviews(tenant_id,release_version,approved_at);

-- Each reviewed reference can support one decision only. Preserve the
-- reviewed scope and the owner and time of both decisions. Withdrawal
-- permits another claim only with new evidence and a new owner decision.
CREATE TABLE IF NOT EXISTS listing_claims (
  claim_id TEXT PRIMARY KEY,
  review_id TEXT NOT NULL UNIQUE REFERENCES listing_claim_reviews(review_id),
  site_id TEXT NOT NULL CHECK (site_id='visitnorthwood'),
  tenant_id INTEGER NOT NULL CHECK (tenant_id>0),
  listing_slug TEXT NOT NULL,
  release_version INTEGER NOT NULL CHECK (release_version>0),
  manifest_sha256 TEXT NOT NULL CHECK (length(manifest_sha256)=64),
  claimant_ref TEXT NOT NULL,
  approved_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at>approved_at),
  recorded_at INTEGER NOT NULL CHECK (recorded_at>=approved_at AND recorded_at<expires_at),
  recorded_by TEXT NOT NULL,
  withdrawn_at INTEGER CHECK (withdrawn_at IS NULL OR withdrawn_at>=recorded_at),
  withdrawn_by TEXT,
  CHECK ((withdrawn_at IS NULL)=(withdrawn_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS listing_claim_current
  ON listing_claims(site_id,tenant_id,listing_slug) WHERE withdrawn_at IS NULL;
CREATE INDEX IF NOT EXISTS listing_claim_history
  ON listing_claims(site_id,tenant_id,listing_slug);
