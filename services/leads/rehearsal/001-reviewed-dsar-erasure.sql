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
  revoked_at TEXT,
  policy_version TEXT,
  account_check TEXT,
  CHECK ((policy_version IS NULL AND account_check IS NULL) OR
    (policy_version IS NOT NULL AND account_check IS NOT NULL AND length(account_check)=64))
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

-- A whole-account case stays in progress until this receipt and the F11
-- account-completion audit commit together on Leads.
CREATE TABLE dsar_account_erasure_receipts (
  request_id INTEGER PRIMARY KEY NOT NULL REFERENCES dsar_erasure_commits(request_id),
  account_commit_id TEXT NOT NULL UNIQUE,
  review_id TEXT NOT NULL REFERENCES dsar_erasure_reviews(review_id),
  actor_id TEXT NOT NULL,
  recorded_at TEXT NOT NULL
) WITHOUT ROWID;

CREATE TRIGGER dsar_account_erasure_receipts_no_update BEFORE UPDATE ON dsar_account_erasure_receipts
  BEGIN SELECT RAISE(ABORT,'account erasure evidence is append-only'); END;
CREATE TRIGGER dsar_account_erasure_receipts_no_delete BEFORE DELETE ON dsar_account_erasure_receipts
  BEGIN SELECT RAISE(ABORT,'account erasure evidence is append-only'); END;
CREATE TRIGGER dsar_erasure_commits_no_update BEFORE UPDATE ON dsar_erasure_commits
  BEGIN SELECT RAISE(ABORT,'Leads erasure evidence is append-only'); END;
CREATE TRIGGER dsar_erasure_commits_no_delete BEFORE DELETE ON dsar_erasure_commits
  BEGIN SELECT RAISE(ABORT,'Leads erasure evidence is append-only'); END;
