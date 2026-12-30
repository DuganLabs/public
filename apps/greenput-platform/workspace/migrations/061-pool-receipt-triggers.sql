-- Apply as a whole file. Splitting at semicolons breaks compound trigger bodies.
CREATE TRIGGER IF NOT EXISTS trg_pool_offer_binding
BEFORE UPDATE OF origin_consent_id,origin_consent_digest ON lead_offers
BEGIN
  SELECT RAISE(ABORT,'immutable pool offer binding');
END;

CREATE TRIGGER IF NOT EXISTS trg_pool_transfer_receipt
BEFORE UPDATE ON lead_transfers
BEGIN
  SELECT RAISE(ABORT,'immutable pool transfer receipt');
END;
