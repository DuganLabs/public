-- One explicit request per reviewed disclosure grant and service release.
-- Commerce and grant receipts stay in their original stores. No contact
-- information, booking capabilities or profile snapshots are copied here.
CREATE TABLE IF NOT EXISTS consumer_service_requests (
  id TEXT NOT NULL PRIMARY KEY,
  grant_id TEXT NOT NULL REFERENCES consumer_data_grants(id),
  session_id TEXT NOT NULL UNIQUE REFERENCES pricing_quote_sessions(id),
  consent_id TEXT NOT NULL UNIQUE REFERENCES consent_records(id),
  revision_id TEXT NOT NULL REFERENCES workspace_service_revisions(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  created_at TEXT NOT NULL,
  UNIQUE (grant_id, revision_id)
);

-- The primary key also guards two concurrent bookings for different times.
-- Write this receipt in the existing job, capacity and receiver fee batch.
CREATE TABLE IF NOT EXISTS consumer_service_bookings (
  request_id TEXT NOT NULL PRIMARY KEY REFERENCES consumer_service_requests(id),
  job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id),
  booked_at TEXT NOT NULL,
  time_zone TEXT NOT NULL CHECK (length(time_zone) BETWEEN 1 AND 128)
);
