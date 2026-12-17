-- T27 (greenput F25): the Stripe invoice issued for a committed booking, so a retry never issues a second one.
-- Additive only (two new columns on bookings).
ALTER TABLE bookings ADD COLUMN stripe_invoice_id TEXT;   -- Stripe invoice created at commit (test mode while stripe_live_allowed = 0)
ALTER TABLE bookings ADD COLUMN hosted_invoice_url TEXT;  -- hosted Stripe invoice link for the pilot operator
