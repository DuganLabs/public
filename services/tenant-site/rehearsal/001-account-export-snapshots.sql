-- Create only on the disposable or independently verified synthetic account
-- database. This schema is outside all serving migrations.
CREATE TABLE account_export_snapshots (
  id TEXT PRIMARY KEY NOT NULL,
  release_id TEXT NOT NULL UNIQUE,
  request_uid TEXT NOT NULL REFERENCES consumer_data_requests(request_uid),
  consumer_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  account_check TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  request_type TEXT NOT NULL CHECK (request_type IN ('access','export')),
  review_id TEXT NOT NULL,
  approved_at INTEGER NOT NULL,
  map_version TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  digest TEXT NOT NULL,
  iv BLOB,
  ciphertext BLOB,
  CHECK ((iv IS NULL AND ciphertext IS NULL) OR
    (iv IS NOT NULL AND ciphertext IS NOT NULL AND length(iv)=12 AND length(ciphertext)>16))
) STRICT;
