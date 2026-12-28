import { providerFixture, actorId } from './_provider-grants.mjs';
import { consentFields, consentText } from '../src/service-request-store.js';

export const host = 'admin.hipowerinc.com';
export const jobs = host + '/jobs';

export async function jobFixture(t) {
  const site = await providerFixture(t);
  const { env, data: { db } } = site;
  const tenant = site.db.prepare("SELECT id FROM tenants WHERE slug='hipowerinc'").get().id;
  db.prepare("UPDATE consumer_data_businesses SET tenant_id=? WHERE workspace_id='north'").run(tenant);
  db.prepare("UPDATE users SET role='owner' WHERE id=?").run(actorId);
  db.prepare("UPDATE jobs SET job_number='#1000', status='completed' WHERE id='job'").run();
  env.HIPOWER_JOBS_ENABLED = 'true';
  const calls = [];
  env.LEADS = { fetch() { calls.push('lead binding'); throw new Error('Not authorized'); } };
  t.mock.method(globalThis, 'fetch', () => { calls.push('external'); throw new Error('Offline'); });
  t.after(() => { if (calls.length) throw new Error('Unexpected external work'); });

  function add(number, status, start, end, tech = null) {
    db.prepare(`INSERT INTO jobs(id,workspace_id,opportunity_id,customer_id,job_number,title,street,
      notes,invoice_token,status,scheduled_start,scheduled_end,created_by,assigned_to,total)
      VALUES (?,'north','op','customer-a',?,'Undisclosed title','Undisclosed location',
        'Undisclosed notes',?,?,?,?, 'north-admin',?,78901234)`)
      .run('internal-' + number, '#' + number, 'restricted-' + number, status, start, end, tech);
  }
  function pay(number, status, workspace = 'north', customer = 'customer-a') {
    db.prepare(`INSERT INTO payments(id,workspace_id,job_id,customer_id,amount,status,description,receipt_url)
      VALUES (?,?,?,?,45678912,?,'Undisclosed description','https://example.org/private-receipt')`)
      .run(crypto.randomUUID(), workspace, 'internal-' + number, customer, status);
  }
  // Two distinct successful records fall outside the three most recent
  // attempts. The statuses alone cannot establish how much was settled.
  function paymentAttempts(number, phase = 'all') {
    const insert = db.prepare(`INSERT INTO payments(id,workspace_id,job_id,customer_id,amount,status,created_at)
      VALUES (?,'north',?,'customer-a',?,?,?)`);
    for (const [index,status] of ['succeeded','succeeded','failed','failed','failed'].entries()) {
      if (phase !== 'all' && phase !== status) continue;
      insert.run(crypto.randomUUID(), 'internal-' + number, index < 2 ? 15001 : 30002, status,
        '2025-01-02T11:0' + index + ':00Z');
    }
  }
  function sample() {
    add(1001, 'in_progress', '2026-11-01T01:30:00-04:00', '2026-11-01T01:30:00-05:00', 'north-tech');
    add(1002, 'scheduled', '2026-11-02T23:15:00Z', '2026-11-03T01:45:00Z');
    add(1003, 'paid', '2026-10-10T10:00:00Z', '2026-10-10T11:00:00Z');
    add(1004, 'cancelled', '2026-02-30T10:00:00Z', '2026-02-30T11:00:00Z');
    db.prepare(`UPDATE jobs SET invoiced_at='2026-10-10T13:00:00Z',paid_at='2026-10-10T14:15:00Z'
      WHERE id='internal-1003'`).run();
    pay(1001, 'processing');
    pay(1003, 'succeeded');
    pay(1003, 'refunded');
  }

  // The two visits start at the same local clock reading on opposite
  // sides of the autumn offset change. Their printed job numbers match.
  function repeatedNumbers() {
    add(3101, 'invoiced', '2025-11-02T01:30:00-04:00', '2025-11-02T01:50:00-04:00');
    add(3102, 'invoiced', '2025-11-02T01:30:00-05:00', '2025-11-02T01:50:00-05:00');
    db.exec(`UPDATE jobs SET total=2000,invoiced_at='2025-11-02T06:00:00Z' WHERE id='internal-3101';
      UPDATE jobs SET job_number='3101',total=2100,invoiced_at='2025-11-02T07:00:00Z' WHERE id='internal-3102';
      INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total) VALUES
        ('early','internal-3101','Undisclosed early work',1,2000,2000),
        ('late','internal-3102','Undisclosed late work',1,2100,2100);`);
  }
  return { ...site, business: db, add, pay, paymentAttempts, sample, repeatedNumbers };
}

// Existing records only. Use the real request and booking tables without
// submitting a lead, contacting a customer, booking a slot or charging a fee.
export async function linkedJobFixture(t) {
  const x = await jobFixture(t);
  const db = x.business;
  x.env.HIPOWER_REQUESTS_ENABLED = 'true';
  const id = crypto.randomUUID();
  db.exec(`
    INSERT INTO rate_cards(id,workspace_id,name) VALUES ('card','north','Fixture');
    INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status)
      VALUES ('rate','card',1,'{}','published');
    INSERT INTO pricing_fsms(id,workspace_id,slug,vertical,name,current_version_id)
      VALUES ('fsm','north','repair','electrical','Sample repair','revision');
    INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status)
      VALUES ('revision','fsm',1,'{}','published');
    INSERT INTO workspace_service_revisions(id,workspace_id,slug,revision,rate_card_version_id,definition_json,
        publication_id,published_at,published_by)
      VALUES ('revision','north','repair',1,'rate','{"name":"Sample repair"}','release','2025-01-01','north-admin');
    INSERT INTO pricing_quote_sessions(id,workspace_id,fsm_id,fsm_version_id,rate_card_version_id,lead_id,status,answers)
      VALUES ('account_fixture','north','fsm','revision','rate','lead','completed','{"notes":"Undisclosed"}');
    INSERT INTO consumer_data_policies(id,workspace_id,version,purpose,explanation,mode,fields_json,
        access_ms,retention_ms,retention_trigger,approved_at)
      VALUES ('policy','north','v1','quote','Fixture','grant_keep','["firstName","email"]',90000,180000,'granted',1);
    INSERT INTO consumer_data_grants(id,consumer_id,link_id,workspace_id,tenant_id,contractor_id,policy_id,version,
        explanation,purpose,mode,fields_json,granted_at,expires_at,retain_until,snapshot_json)
      SELECT 'grant','member','link-n',workspace_id,tenant_id,contractor_id,'policy','v1','Fixture','quote',
        'grant_keep','["firstName","email"]',1,90001,180001,'{"firstName":"Undisclosed"}'
      FROM consumer_data_businesses WHERE workspace_id='north';
  `);
  db.prepare(`INSERT INTO consent_records(id,workspace_id,lead_id,fields,source,consent_text,granted_at)
    VALUES ('consent','north','lead',?,'intake_quote',?,'2025-11-01T12:00:00Z')`).run(consentFields, consentText);
  db.prepare(`INSERT INTO consumer_service_requests(id,grant_id,session_id,consent_id,revision_id,customer_id,created_at)
    VALUES (?,'grant','account_fixture','consent','revision','customer-a','2025-11-01T12:00:00Z')`).run(id);
  function link() {
    db.exec(`UPDATE leads SET converted_to_opportunity_id='op' WHERE id='lead';
      UPDATE opportunities SET converted_to_job_id='job' WHERE id='op';
      UPDATE jobs SET status='scheduled',scheduled_start='2025-11-02T05:30:00Z',
        scheduled_end='2025-11-02T06:30:00Z',actual_start=NULL,actual_end=NULL WHERE id='job'`);
    db.prepare(`INSERT INTO consumer_service_bookings(request_id,job_id,booked_at,time_zone)
      VALUES (?,'job','2025-11-01T12:01:00Z','America/New_York')`).run(id);
  }
  return { ...x, link, id };
}
