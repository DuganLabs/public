-- Bilateral booking confirmation, one fee per committed booking, invoice mirror, dedup.
-- No contact details or Stripe ids live in this file; stripe_customer_id stays NULL until set.

-- Tenant billing config. lead_fee_cents is the per-committed-booking fee (pilot rate $1 = 100).
-- infra_lines: JSON array of pass-through lines added at commit, [{"label":"SMS alerts","unit_amount_cents":5}].
-- dedup_days: a lead with the same phone or email inside this window links to the original, no second fee.
ALTER TABLE tenants ADD COLUMN stripe_customer_id TEXT;
ALTER TABLE tenants ADD COLUMN lead_fee_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tenants ADD COLUMN infra_lines TEXT NOT NULL DEFAULT '[]';
ALTER TABLE tenants ADD COLUMN dedup_days INTEGER NOT NULL DEFAULT 30;
-- Live Stripe keys are allowed only when this is 1 AND the tenant slug is hipowerinc.
-- Left 0 for every tenant, including hipowerinc; flip it with a one-off D1 update after the $1 self-test.
ALTER TABLE tenants ADD COLUMN stripe_live_allowed INTEGER NOT NULL DEFAULT 0;
UPDATE tenants SET lead_fee_cents = 100 WHERE slug = 'hipowerinc';

ALTER TABLE leads ADD COLUMN duplicate_of INTEGER;

-- One booking per routed lead. committed = both sides confirmed. Status is the source of truth for fees.
CREATE TABLE IF NOT EXISTS bookings (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id                 INTEGER NOT NULL UNIQUE REFERENCES leads (id),
  tenant_id               INTEGER NOT NULL REFERENCES tenants (id),
  contractor_id           INTEGER REFERENCES contractors (id),
  status                  TEXT NOT NULL DEFAULT 'open',   -- open | committed | cancelled | spam
  contractor_confirmed_at TEXT,
  homeowner_confirmed_at  TEXT,
  committed_at            TEXT,
  cancelled_at            TEXT,
  cancelled_by            TEXT,                           -- contractor | homeowner
  created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS bookings_tenant_status ON bookings (tenant_id, status);

-- Ledger: signed amounts (qty * unit_amount_cents). Kinds: lead_fee, lead_fee_reversal, infra:<label>.
-- UNIQUE (lead_id, kind) makes a fee, its reversal and each infra line exactly-once per lead.
ALTER TABLE usage_ledger ADD COLUMN description TEXT;
ALTER TABLE usage_ledger ADD COLUMN stripe_item_id TEXT;   -- NULL = not yet pushed to Stripe
CREATE UNIQUE INDEX IF NOT EXISTS usage_ledger_lead_kind ON usage_ledger (lead_id, kind) WHERE lead_id IS NOT NULL;

-- Mirror of Stripe invoices, written only by the webhook.
CREATE TABLE IF NOT EXISTS invoices (
  stripe_invoice_id TEXT PRIMARY KEY,
  tenant_id         INTEGER REFERENCES tenants (id),
  status            TEXT NOT NULL,           -- paid | void | payment_failed
  hosted_invoice_url TEXT,
  amount_cents      INTEGER NOT NULL,        -- invoice total
  amount_paid_cents INTEGER NOT NULL DEFAULT 0,
  period_start      TEXT,
  period_end        TEXT,
  last_event_at     INTEGER NOT NULL,        -- Stripe event.created; older events never overwrite newer
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS invoices_tenant ON invoices (tenant_id, period_start);
