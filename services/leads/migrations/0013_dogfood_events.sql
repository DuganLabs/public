-- greenput T418923 (duganlabs F25, greenput F29): unsubscribe failure and Sev-1 incident counters for GET /scorecard.
-- Additive only (one new table, nothing altered). Counters only: no address, name, hash or free text is stored.
-- domain is the apex domain (or source tag) for an unsubscribe failure, '' when it could not be attributed or for Sev-1.
CREATE TABLE dogfood_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  domain     TEXT NOT NULL DEFAULT '',
  kind       TEXT NOT NULL CHECK (kind IN ('unsubscribe_failure', 'sev1')),
  created_at TEXT NOT NULL
);
CREATE INDEX dogfood_events_kind_domain ON dogfood_events (kind, domain);
