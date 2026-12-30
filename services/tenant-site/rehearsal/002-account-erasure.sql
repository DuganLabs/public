-- Dedicated synthetic account database only. Reviews are provisioned by the
-- isolated caller using the exact verified account, case and operator.
CREATE TABLE account_erasure_reviews (
  review_id TEXT PRIMARY KEY NOT NULL,
  request_uid TEXT NOT NULL REFERENCES consumer_data_requests(request_uid),
  consumer_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  account_check TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  approved_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at>approved_at),
  revoked_at INTEGER
) STRICT;

CREATE TABLE account_erasure_commits (
  request_uid TEXT PRIMARY KEY NOT NULL REFERENCES consumer_data_requests(request_uid),
  id TEXT NOT NULL UNIQUE,
  review_id TEXT NOT NULL REFERENCES account_erasure_reviews(review_id),
  actor_id TEXT NOT NULL,
  consumer_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  account_check TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  leads_committed_at TEXT NOT NULL,
  committed_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TRIGGER account_erasure_commits_no_update BEFORE UPDATE ON account_erasure_commits
  BEGIN SELECT RAISE(ABORT,'account erasure evidence is append-only'); END;
CREATE TRIGGER account_erasure_commits_no_delete BEFORE DELETE ON account_erasure_commits
  BEGIN SELECT RAISE(ABORT,'account erasure evidence is append-only'); END;
