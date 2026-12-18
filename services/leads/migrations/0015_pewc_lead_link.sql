-- greenput T10 (brief F8): backend PEWC foundation on top of T9 (#344, migration 0012).
-- Strictly additive: two new nullable/defaulted columns on leads and one index. Nothing is dropped or rewritten.
--
-- * leads.consent_record_id: the consent_ledger.id of the PEWC grant this lead references (NULL = no PEWC record).
--   No foreign key on purpose: consent_ledger is append-only and DSAR erasure never deletes ledger stubs.
-- * leads.marketing_outbound: 'blocked' (default: "no marketing calls/texts") or 'allowed'. Every existing lead and
--   every new lead without a valid PEWC stays 'blocked'. Only the PEWC capture path sets 'allowed', and the outbound
--   gate (src/pewc.js) re-derives validity from the append-only ledger on every check, so a later revoke wins.
ALTER TABLE leads ADD COLUMN consent_record_id INTEGER;
ALTER TABLE leads ADD COLUMN marketing_outbound TEXT NOT NULL DEFAULT 'blocked';
CREATE INDEX IF NOT EXISTS leads_consent_record ON leads (consent_record_id);
