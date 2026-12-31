-- Separately approved, additive D1 migration for the existing tenant DB.
-- No writes or triggers on the publication, PM, experiment or lead tables.
CREATE TABLE IF NOT EXISTS ei_source (
  source TEXT PRIMARY KEY CHECK(length(source)=40),
  schema_version INTEGER NOT NULL CHECK(schema_version=1),
  digest TEXT NOT NULL CHECK(length(digest)=64),
  committed_at TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot) AND length(snapshot)<=524288
    AND json_extract(snapshot,'$.source')=source AND json_extract(snapshot,'$.schema')=schema_version)
) STRICT;
CREATE INDEX IF NOT EXISTS ei_latest ON ei_source(committed_at DESC,source);
CREATE TABLE IF NOT EXISTS ei_receipt (
  event_id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK(length(source)=40),
  recorded_at TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload) AND length(payload)<=16384 AND json_extract(payload,'$.schema')=1)
) STRICT;
CREATE INDEX IF NOT EXISTS ei_history ON ei_receipt(recorded_at DESC,event_id);
CREATE INDEX IF NOT EXISTS ei_revision ON ei_receipt(source,recorded_at DESC);
CREATE TRIGGER IF NOT EXISTS ei_source_locked BEFORE UPDATE ON ei_source
BEGIN SELECT RAISE(ABORT,'immutable EI source'); END;
CREATE TRIGGER IF NOT EXISTS ei_receipt_locked BEFORE UPDATE ON ei_receipt
BEGIN SELECT RAISE(ABORT,'immutable EI receipt'); END;
CREATE TRIGGER IF NOT EXISTS ei_source_keep BEFORE DELETE ON ei_source
BEGIN SELECT RAISE(ABORT,'immutable EI source'); END;
CREATE TRIGGER IF NOT EXISTS ei_receipt_keep BEFORE DELETE ON ei_receipt
BEGIN SELECT RAISE(ABORT,'immutable EI receipt'); END;
