-- duganlabs T26 (F24): existing email signups that are 'confirmed' only because migration 0006 defaulted every
-- pre-double-opt-in row to 'confirmed' become 'pending' (unconfirmed). A pending row is not a lead: listLeads, stats,
-- CSV and the leads view skip it, and nothing is mailed to it until the address confirms through double opt-in.
-- This migration never sets any row to 'confirmed' and sends nothing.
-- Left as they are:
--   * rows confirmed through double opt-in (confirmed_at set, or a 'confirm' row in the consent ledger);
--   * pilot requests (phone, service or ZIP), which keep their own flow and routing;
--   * unsubscribed and suppressed rows.
-- A migrated row has no live confirmation token (doi_nonce stays NULL), so it cannot be confirmed by an old link; the
-- address starts double opt-in again by signing up on its site, which mails a fresh code (src/doi.js requestDoi).
-- Idempotent: a second run matches no rows. Applied by tools/deploy/deploy.sh like every dl-leads migration.
-- Dry run (counts only): node services/leads/scripts/t26-legacy-pending.mjs --db <sqlite file>
UPDATE leads
   SET status = 'pending'
 WHERE status = 'confirmed'
   AND confirmed_at IS NULL
   AND phone IS NULL AND service IS NULL AND zip IS NULL
   AND NOT EXISTS (SELECT 1 FROM consent_events e WHERE e.lead_id = leads.id AND e.event = 'confirm');
