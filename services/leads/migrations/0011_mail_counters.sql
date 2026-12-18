-- T32 (greenput F29): dogfood counters for the scorecard. Additive only (one new table, nothing altered).
-- One row per real mail or flow event, counters and timings only: no address, name, hash or free text is stored.
-- domain is the apex domain (lower case, www. / private. stripped) when the site sent its host, else the source tag.
CREATE TABLE mail_counters (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  domain     TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('sent', 'flow_error', 'hard_bounce', 'soft_bounce', 'complaint', 'intake', 'unsubscribe')),
  ms         INTEGER,             -- latency in ms for intake / unsubscribe rows, NULL otherwise
  created_at TEXT NOT NULL
);
CREATE INDEX mail_counters_domain_kind ON mail_counters (domain, kind);
