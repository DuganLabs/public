-- F15 remains the verification and deadline authority. The receipt binds an
-- account-originated request to its verified identity at intake. No codes,
-- addresses, names, correction payloads or export files are stored here.
CREATE TABLE IF NOT EXISTS consumer_data_requests (
  request_uid TEXT PRIMARY KEY,
  consumer_id TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  account_check TEXT NOT NULL,
  request_type TEXT NOT NULL CHECK (request_type IN ('access','export','correction','erasure')),
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_consumer_requests
  ON consumer_data_requests(consumer_id, received_at DESC);

-- Single-use operations. Only an owner review can authorize a download.
-- Review evidence references are opaque. The underlying case stays private.
CREATE TABLE IF NOT EXISTS consumer_data_request_events (
  id TEXT PRIMARY KEY,
  request_uid TEXT NOT NULL REFERENCES consumer_data_requests(request_uid),
  action TEXT NOT NULL CHECK (action IN ('link','release','download','correct','erase')),
  actor_id TEXT NOT NULL,
  review_id TEXT,
  occurred_at INTEGER NOT NULL,
  expires_at INTEGER,
  UNIQUE (request_uid, action),
  CHECK ((action = 'download' AND actor_id = 'self' AND review_id IS NULL)
    OR (action <> 'download' AND review_id IS NOT NULL)),
  CHECK ((action = 'release' AND expires_at IS NOT NULL AND expires_at > occurred_at)
    OR (action <> 'release' AND expires_at IS NULL))
);
