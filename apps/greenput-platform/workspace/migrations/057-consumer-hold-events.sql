-- Restricted operator receipts. The external review reference points to
-- the approved reason. Keep personal details, case notes and documents out.
CREATE TABLE IF NOT EXISTS consumer_data_hold_events (
  id TEXT PRIMARY KEY NOT NULL,
  hold_id TEXT NOT NULL,
  grant_id TEXT NOT NULL REFERENCES consumer_data_grants(id),
  action TEXT NOT NULL CHECK (action IN ('place','release')),
  actor_id TEXT NOT NULL CHECK (substr(actor_id,1,9)='operator_'
    AND length(actor_id) BETWEEN 25 AND 73 AND substr(actor_id,10) NOT GLOB '*[^0-9a-f]*'),
  review_id TEXT NOT NULL UNIQUE CHECK (substr(review_id,1,7)='review_'
    AND length(review_id) BETWEEN 23 AND 71 AND substr(review_id,8) NOT GLOB '*[^0-9a-f]*'),
  reviewed_at INTEGER NOT NULL,
  occurred_at INTEGER NOT NULL CHECK (occurred_at>=reviewed_at),
  UNIQUE (hold_id, action)
);
CREATE INDEX IF NOT EXISTS idx_consumer_hold_events_grant
  ON consumer_data_hold_events(grant_id, occurred_at DESC);

-- Receipts remain append-only on migrated and fresh databases alike.
CREATE TRIGGER IF NOT EXISTS trg_consumer_hold_events_update
BEFORE UPDATE ON consumer_data_hold_events
BEGIN
  SELECT RAISE(ABORT, 'hold decisions are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_consumer_hold_events_delete
BEFORE DELETE ON consumer_data_hold_events
BEGIN
  SELECT RAISE(ABORT, 'hold decisions are append-only');
END;
