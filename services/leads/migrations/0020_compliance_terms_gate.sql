-- greenput T19 (brief F17): contractor terms-version acceptance gate and subprocessor change notices.
-- Strictly additive. Zero raw PII: accepted_by_actor holds an opaque actor id only.

CREATE TABLE IF NOT EXISTS contractor_terms_acceptances (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  contractor_id        INTEGER NOT NULL REFERENCES contractors (id),
  tenant_id            INTEGER NOT NULL REFERENCES tenants (id),
  terms_version        TEXT NOT NULL,
  dpa_version          TEXT,
  subprocessor_version TEXT,
  accepted_by_actor    TEXT NOT NULL,
  accepted_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  acceptance_method    TEXT NOT NULL DEFAULT 'clickwrap',
  tcpa_gate_ack        INTEGER NOT NULL DEFAULT 1,
  revocation_ack       INTEGER NOT NULL DEFAULT 1,
  audit_entry_id       INTEGER
);
CREATE INDEX IF NOT EXISTS contractor_terms_contractor_ver
  ON contractor_terms_acceptances (contractor_id, terms_version, accepted_at DESC);
CREATE INDEX IF NOT EXISTS contractor_terms_tenant
  ON contractor_terms_acceptances (tenant_id, accepted_at DESC);

CREATE TABLE IF NOT EXISTS subprocessor_change_notices (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  registry_version TEXT NOT NULL,
  contractor_id    INTEGER NOT NULL REFERENCES contractors (id),
  tenant_id        INTEGER NOT NULL REFERENCES tenants (id),
  change_summary   TEXT NOT NULL,
  notified_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  acknowledged_at  TEXT,
  audit_entry_id   INTEGER
);
CREATE INDEX IF NOT EXISTS subprocessor_notices_ver
  ON subprocessor_change_notices (registry_version, contractor_id);
