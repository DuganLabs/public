// Approved product defaults for isolated synthetic rehearsal. Contract
// retention periods and the policy for live fixtures are supplied elsewhere.
export const ACCOUNT_ERASURE_VERSION = 'synthetic-account-erasure-v1';

export const platformErasurePolicy = Object.freeze({
  erase: ['consumer_passkeys', 'consumer_oauth_identities', 'consumer_provider_links', 'consumer_data_subject_links',
    'consumer_reader_choices', 'portal_tokens', 'email_verification_tokens'],
  pseudonymize: ['consumer_accounts', 'consumer_data_grants'],
  revoke: ['tenant_memberships'],
  retain: ['consumer_data_requests', 'consumer_data_request_events', 'consumer_data_obligations', 'consumer_data_hold_events',
    'consumer_data_events', 'tenant_admin_decisions', 'customers', 'jobs', 'estimates', 'opportunities', 'leads',
    'pricing_quote_sessions', 'pricing_quote_events', 'review_requests', 'job_slots', 'job_line_items', 'change_orders',
    'change_order_events', 'consumer_service_requests', 'consumer_service_bookings', 'deposits', 'payments',
    'asset_assignments', 'inventory_transactions', 'reviews'],
  defer: ['consent_records', 'consumers', 'lead_offers', 'lead_transfers', 'lead_deliveries', 'pricing_photo_reviews'],
});

export const leadsErasurePolicy = Object.freeze({
  pseudonymize: ['leads', 'project_inquiries', 'opt_out_review_queue'],
  revoke: ['preferences_link_requests'],
  retain: ['lead_events', 'bookings', 'consent_ledger', 'consent_disclosures', 'consent_events', 'suppressions',
    'internal_dnc', 'precontact_decisions', 'compliance_audit_log', 'contractors', 'contractor_notices',
    'dsar_requests', 'consumer_preferences', 'revocation_propagations'],
});
