-- Pilot routing: tenants, contractors, routing rules, per-lead events and a usage ledger.
-- No contact details live in this file (public repo). The pilot contractor row is seeded
-- INACTIVE with NULL notify_email / notify_phone; services/leads/scripts/set-contractor.mjs
-- fills them from env (Doppler) and flips active = 1.

ALTER TABLE leads ADD COLUMN tenant_id INTEGER;
ALTER TABLE leads ADD COLUMN phone TEXT;               -- E.164 (+1 and ten digits)
ALTER TABLE leads ADD COLUMN service TEXT;
ALTER TABLE leads ADD COLUMN zip TEXT;
ALTER TABLE leads ADD COLUMN consent_at TEXT;          -- when the general consent box was ticked (server clock)
ALTER TABLE leads ADD COLUMN sms_consent INTEGER NOT NULL DEFAULT 0;   -- explicit TCPA SMS opt-in (separate checkbox)
ALTER TABLE leads ADD COLUMN sms_consent_version TEXT; -- version of the SMS consent text the visitor saw
ALTER TABLE leads ADD COLUMN sms_consent_at TEXT;
CREATE INDEX IF NOT EXISTS leads_tenant_created ON leads (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tenants (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  slug       TEXT NOT NULL UNIQUE,   -- matches the lead source tag set by the site Worker
  domain     TEXT,                   -- apex host, matched against the lead host (www. and private. stripped)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS contractors (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id    INTEGER NOT NULL REFERENCES tenants (id),
  name         TEXT NOT NULL,
  notify_email TEXT,
  notify_phone TEXT,
  active       INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS contractors_tenant ON contractors (tenant_id, active);

-- service NULL = any service. zip_pattern: '*' = anywhere, 'NNNNN' = exact ZIP, 'NNN*' = ZIP prefix.
-- Lowest priority number wins.
CREATE TABLE IF NOT EXISTS routing_rules (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id     INTEGER NOT NULL REFERENCES tenants (id),
  contractor_id INTEGER NOT NULL REFERENCES contractors (id),
  service       TEXT,
  zip_pattern   TEXT NOT NULL DEFAULT '*',
  priority      INTEGER NOT NULL DEFAULT 100
);
CREATE INDEX IF NOT EXISTS routing_rules_tenant ON routing_rules (tenant_id, priority);

CREATE TABLE IF NOT EXISTS lead_events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id   INTEGER NOT NULL REFERENCES leads (id),
  tenant_id INTEGER,
  type      TEXT NOT NULL,           -- created | routed | unrouted | notified | notify_failed
  at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  meta      TEXT                     -- JSON, never contact details
);
CREATE INDEX IF NOT EXISTS lead_events_lead ON lead_events (lead_id, at);

-- Billing record per tenant. Written by the booking/billing path (apps/api), not by routing.
CREATE TABLE IF NOT EXISTS usage_ledger (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id         INTEGER NOT NULL REFERENCES tenants (id),
  lead_id           INTEGER REFERENCES leads (id),
  kind              TEXT NOT NULL,   -- e.g. lead_fee
  qty               INTEGER NOT NULL DEFAULT 1,
  unit_amount_cents INTEGER NOT NULL,
  at                TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS usage_ledger_tenant ON usage_ledger (tenant_id, at);

-- HiPowerInc pilot tenant, one inactive contractor placeholder and a catch-all rule.
INSERT INTO tenants (name, slug, domain) VALUES ('HiPowerInc', 'hipowerinc', 'hipowerinc.com');
INSERT INTO contractors (tenant_id, name, notify_email, notify_phone, active)
  VALUES ((SELECT id FROM tenants WHERE slug = 'hipowerinc'), 'Pilot contractor', NULL, NULL, 0);
INSERT INTO routing_rules (tenant_id, contractor_id, service, zip_pattern, priority)
  VALUES ((SELECT id FROM tenants WHERE slug = 'hipowerinc'), (SELECT MAX(id) FROM contractors), NULL, '*', 100);
