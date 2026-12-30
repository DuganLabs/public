// Versioned field and ownership review for the isolated synthetic export.
// Live disclosure and retention decisions do not come from this SQL map.
const maxRows = 500;
const own = 'x.consumer_id=?';
const customer = `EXISTS (SELECT 1 FROM consumer_provider_links l JOIN customers c
  ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
  WHERE l.consumer_id=? AND l.workspace_id=x.workspace_id AND l.customer_id=x.customer_id)`;
const job = `EXISTS (SELECT 1 FROM jobs j JOIN consumer_provider_links l
  ON l.workspace_id=j.workspace_id AND l.customer_id=j.customer_id JOIN customers c
  ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
  WHERE l.consumer_id=? AND j.id=x.job_id AND j.workspace_id=x.workspace_id)`;
const grant = 'EXISTS (SELECT 1 FROM consumer_data_grants g WHERE g.id=x.grant_id AND g.consumer_id=?)';
const request = 'EXISTS (SELECT 1 FROM consumer_data_requests r WHERE r.request_uid=x.request_uid AND r.consumer_id=?)';
const customerJob = `${customer} AND (x.job_id IS NULL OR EXISTS (SELECT 1 FROM jobs j
  WHERE j.id=x.job_id AND j.workspace_id=x.workspace_id AND j.customer_id=x.customer_id))`;
const quote = alias => `(EXISTS (SELECT 1 FROM consumer_service_requests s JOIN consumer_data_grants g ON g.id=s.grant_id
  JOIN consumer_provider_links l ON l.id=g.link_id AND l.consumer_id=g.consumer_id AND l.workspace_id=g.workspace_id
  JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
  WHERE l.consumer_id=?1 AND s.customer_id=l.customer_id AND s.session_id=${alias}.id AND l.workspace_id=${alias}.workspace_id)
  OR EXISTS (SELECT 1 FROM estimates e JOIN consumer_provider_links l
    ON l.customer_id=e.customer_id AND l.workspace_id=e.workspace_id
    JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
    WHERE l.consumer_id=?1 AND l.workspace_id=${alias}.workspace_id AND e.quote_session_id=${alias}.id))`;

const projections = {
  consumer_accounts: ['id,email,first_name,last_name,verified_phone,email_verified_at,created_at', 'x.id=?'],
  consumer_passkeys: ['name,device_type,backed_up,last_used_at,created_at', own],
  consumer_oauth_identities: ['provider,is_private_relay,created_at,updated_at', own],
  consumer_provider_links: ['workspace_id,customer_id,created_at', `x.consumer_id=? AND EXISTS (
    SELECT 1 FROM customers c WHERE c.id=x.customer_id AND c.workspace_id=x.workspace_id)`],
  consumer_reader_choices: ['site_id,kind,slug', own],
  consumer_data_subject_links: ['verified_at', own],
  consumer_data_requests: ['request_type,received_at,verified_at', own],
  consumer_data_request_events: ['action,occurred_at,expires_at', request],
  consumer_data_grants: ['id,workspace_id,version,purpose,mode,granted_at,expires_at,revoked_at,erased_at', own],
  consumer_data_obligations: ['kind,public_explanation,triggered_at,retain_until,released_at', grant],
  consumer_data_hold_events: ['action,reviewed_at,occurred_at', grant],
  consumer_data_events: ['action,occurred_at', `EXISTS (SELECT 1 FROM consumer_data_grants g
    WHERE g.id=x.grant_id AND g.workspace_id=x.workspace_id AND g.consumer_id=?)`],
  tenant_memberships: ['site_id,role,source,granted_at,revoked_at', own],
  tenant_admin_decisions: ['site_id,decision,occurred_at', own],
  customers: ['id,workspace_id,first_name,last_name,company,email,phone,street,city,state,zip,created_at',
    `EXISTS (SELECT 1 FROM consumer_provider_links l WHERE l.consumer_id=? AND l.workspace_id=x.workspace_id AND l.customer_id=x.id)`],
  jobs: ['id,workspace_id,job_number,title,status,scheduled_start,scheduled_end,actual_end,total,created_at', customer],
  estimates: ['id,workspace_id,estimate_number,title,status,subtotal,tax_amount,total,sent_at,accepted_at,rejected_at,created_at', customer],
  opportunities: ['id,workspace_id,title,status,value,service_type,proposal_sent_at,closed_at,created_at', customer],
  leads: ['id,workspace_id,first_name,last_name,email,phone,status,source,service_type,estimated_value,created_at',
    `EXISTS (SELECT 1 FROM opportunities o JOIN consumer_provider_links l
      ON l.customer_id=o.customer_id AND l.workspace_id=o.workspace_id
      JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
      WHERE l.consumer_id=?1 AND o.lead_id=x.id AND o.workspace_id=x.workspace_id)
    OR EXISTS (SELECT 1 FROM pricing_quote_sessions q WHERE q.lead_id=x.id AND q.workspace_id=x.workspace_id AND ${quote('q')})`],
  pricing_quote_sessions: ['id,workspace_id,status,quote_low,quote_high,started_at,completed_at', quote('x')],
  pricing_quote_events: ['session_id,workspace_id,seq,from_state_id,to_state_id,created_at', `EXISTS (SELECT 1 FROM pricing_quote_sessions q
    WHERE q.id=x.session_id AND q.workspace_id=x.workspace_id AND ${quote('q')})`],
  deposits: ['id,workspace_id,amount_cents,currency,status,confirmed_at,settled_at,created_at', customerJob],
  payments: ['id,workspace_id,amount,currency,status,payment_method_type,created_at', customerJob],
  portal_tokens: ['workspace_id,expires_at,used_at,created_at', customer],
  review_requests: ['id,workspace_id,channel,status,sent_at,completed_at', customerJob],
  job_slots: ['workspace_id,slot_start,lane,job_id', job],
  job_line_items: ['job_id,description,quantity,unit_price,total', `EXISTS (SELECT 1 FROM jobs j
    JOIN consumer_provider_links l ON l.workspace_id=j.workspace_id AND l.customer_id=j.customer_id
    JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id WHERE l.consumer_id=? AND j.id=x.job_id)`],
  change_orders: ['id,workspace_id,job_id,number,title,status,price_delta,total_before,decided_at,created_at', job],
  change_order_events: ['workspace_id,change_order_id,action,total_after,created_at', `EXISTS (SELECT 1
    FROM change_orders o JOIN jobs j ON j.id=o.job_id AND j.workspace_id=o.workspace_id
    JOIN consumer_provider_links l ON l.workspace_id=j.workspace_id AND l.customer_id=j.customer_id
    JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
    WHERE l.consumer_id=? AND o.id=x.change_order_id AND o.workspace_id=x.workspace_id)`],
  consumer_service_requests: ['id,grant_id,revision_id,created_at', `EXISTS (SELECT 1 FROM consumer_data_grants g
    JOIN consumer_provider_links l ON l.id=g.link_id AND l.consumer_id=g.consumer_id AND l.workspace_id=g.workspace_id
    JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
    WHERE g.consumer_id=? AND g.id=x.grant_id AND l.customer_id=x.customer_id)`],
  consumer_service_bookings: ['request_id,job_id,booked_at,time_zone', `EXISTS (SELECT 1 FROM consumer_service_requests s
    JOIN consumer_data_grants g ON g.id=s.grant_id JOIN jobs j ON j.id=x.job_id AND j.workspace_id=g.workspace_id
    JOIN consumer_provider_links l ON l.id=g.link_id AND l.consumer_id=g.consumer_id AND l.workspace_id=g.workspace_id
    JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
    WHERE g.consumer_id=? AND s.id=x.request_id AND s.customer_id=l.customer_id AND j.customer_id=l.customer_id)`],
};

// The synthetic release requires these tables to be empty. A populated
// legacy identity graph, staff record or challenge needs its own scope review.
const unresolved = ['asset_assignments', 'consent_records', 'consumers', 'email_verification_tokens',
  'inventory_transactions', 'lead_deliveries', 'lead_offers', 'lead_transfers', 'pricing_photo_reviews', 'reviews'];
export const platformExportTables = Object.freeze([...Object.keys(projections), ...unresolved].sort());

export async function readPlatformExport(db, consumerId, exactReview) {
  const entries = Object.entries(projections);
  const [scope, invalidLinks, ...results] = await db.batch([
    exactReview,
    db.prepare(`SELECT 1 FROM consumer_provider_links l LEFT JOIN customers c
      ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
      WHERE l.consumer_id=? AND c.id IS NULL LIMIT 1`).bind(consumerId),
    ...entries.map(([table, [fields, scope]]) => db.prepare(`SELECT ${fields} FROM ${table} x WHERE ${scope}
      ORDER BY ${fields} LIMIT ${maxRows + 1}`).bind(consumerId)),
    ...unresolved.map(table => db.prepare(`SELECT 1 FROM ${table} LIMIT 1`)),
  ]);
  if (scope.results?.length !== 1 || invalidLinks.results?.length !== 0
    || results.length !== platformExportTables.length || results.some((r, i) =>
    !Array.isArray(r.results) || r.results.length > (i < entries.length ? maxRows : 0))) return null;
  return Object.fromEntries([...entries.map(([table], i) => [table, results[i].results]),
    ...unresolved.map(table => [table, []])]);
}
