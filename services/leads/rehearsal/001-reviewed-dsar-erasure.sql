-- Apply only to the dedicated synthetic rehearsal database. Live schema and
-- retention require their own review. This file creates no approvals or grants.
CREATE TABLE dsar_erasure_reviews (
  review_id TEXT PRIMARY KEY NOT NULL,
  request_id INTEGER NOT NULL REFERENCES dsar_requests(id),
  subject_id TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  expires_at TEXT NOT NULL CHECK (expires_at > approved_at),
  revoked_at TEXT
);

-- One request can commit once. The required request_id makes a stale
-- precondition abort the same transaction that applies the erasure and audit.
CREATE TABLE dsar_erasure_commits (
  request_id INTEGER PRIMARY KEY NOT NULL REFERENCES dsar_requests(id),
  review_id TEXT NOT NULL UNIQUE REFERENCES dsar_erasure_reviews(review_id),
  actor_id TEXT NOT NULL,
  committed_at TEXT NOT NULL,
  summary_json TEXT NOT NULL CHECK (json_valid(summary_json))
) WITHOUT ROWID;
