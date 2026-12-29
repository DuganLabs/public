-- @apply: per-statement
-- Legacy network opt-ins and offers have no evidence for a named recipient.
-- Leave them unset. Only an independently verified grant can authorize a move.
ALTER TABLE consent_records ADD COLUMN reroute_to_workspace_id TEXT REFERENCES workspaces(id);
ALTER TABLE consent_records ADD COLUMN reroute_verified_at TEXT;
ALTER TABLE consent_records ADD COLUMN reroute_expires_at TEXT;
ALTER TABLE consent_records ADD COLUMN reroute_lead_version TEXT;
ALTER TABLE consent_records ADD COLUMN reroute_wording_version TEXT;
ALTER TABLE lead_offers ADD COLUMN origin_consent_id TEXT REFERENCES consent_records(id);
ALTER TABLE lead_offers ADD COLUMN origin_consent_digest TEXT;
ALTER TABLE lead_transfers ADD COLUMN origin_consent_id TEXT REFERENCES consent_records(id);
-- The receiver grant is inserted later in the same atomic acceptance batch.
ALTER TABLE lead_transfers ADD COLUMN receiver_consent_id TEXT REFERENCES consent_records(id) DEFERRABLE INITIALLY DEFERRED;
CREATE TRIGGER IF NOT EXISTS trg_pool_offer_binding BEFORE UPDATE OF origin_consent_id,origin_consent_digest ON lead_offers BEGIN SELECT RAISE(ABORT,'immutable pool offer binding'); END;
CREATE TRIGGER IF NOT EXISTS trg_pool_transfer_receipt BEFORE UPDATE ON lead_transfers BEGIN SELECT RAISE(ABORT,'immutable pool transfer receipt'); END;
