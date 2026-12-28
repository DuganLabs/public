import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createGovernance } from '../src/governance.js';
import { acceptCurrentTerms, d1 } from '../../../services/leads/test/_d1.mjs';
import leadsWorker from '../../../services/leads/src/index.js';

const platform = new URL('../../../apps/greenput-platform/workspace/', import.meta.url);
export const sql = (file) => readFileSync(new URL(file, platform), 'utf8');
export const start = Date.parse('2026-01-01T12:00:00Z');
export const consumerId = 'member';
export const workspaceId = 'north';
export function d1Adapter(db) {
  const query = (statement, values = []) => ({
    bind: (...args) => query(statement, args),
    first: async () => db.prepare(statement).get(...values) ?? null,
    all: async () => ({ results: db.prepare(statement).all(...values) }),
    run: async () => ({ meta: db.prepare(statement).run(...values) }),
    execute: () => {
      const prepared = db.prepare(statement);
      return prepared.columns().length
        ? { results: prepared.all(...values) } : { meta: prepared.run(...values) };
    },
  });
  return {
    prepare: query,
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const result = statements.map((s) => s.execute());
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

// Real GreenPut schema and dl-leads handler in separate, synthetic databases.
// No network, real credentials, outgoing verification, payment or messaging.
export function fixture(t) {
  const db = new DatabaseSync(':memory:');
  const ledger = d1();
  t.after(() => { db.close(); ledger.db.close(); });
  db.exec(sql('schema.sql'));
  db.exec(`
    INSERT INTO consumer_accounts (id, email, first_name, last_name, phone, email_verified_at)
    VALUES ('member', 'member@example.com', 'First', 'Last', 'pending', '2026-01-01T00:00:00Z'),
           ('other', 'other@example.com', 'Other', 'Account', '', '2026-01-01T00:00:00Z');
    INSERT INTO workspaces (id,name) VALUES ('north','North'),('south','South');
    INSERT INTO users (id,workspace_id,first_name,last_name,email,role,password_hash)
    VALUES ('north-admin','north','A','N','north@example.com','admin',''),
           ('north-tech','north','T','N','tech@example.com','tech',''),
           ('south-admin','south','A','S','south@example.com','admin','');
    INSERT INTO customers (id,workspace_id,first_name,last_name,created_by)
    VALUES ('customer-a','north','First','Last','north-admin'),
           ('customer-b','south','First','Last','south-admin');
    INSERT INTO consumer_provider_links (id,consumer_id,workspace_id,customer_id)
    VALUES ('link-n','member','north','customer-a'),('link-s','member','south','customer-b');
    INSERT INTO leads (id,workspace_id,first_name,last_name,created_by)
    VALUES ('lead','north','First','Last','north-admin');
    INSERT INTO opportunities (id,workspace_id,lead_id,customer_id,title,created_by)
    VALUES ('op','north','lead','customer-a','Synthetic job','north-admin');
    INSERT INTO jobs (id,workspace_id,opportunity_id,customer_id,job_number,title,status,
      scheduled_start,scheduled_end,actual_end,created_by)
    VALUES ('job','north','op','customer-a','1','Synthetic job','completed',
      '2026-01-01T10:00:00Z','2026-01-01T12:00:00Z','2026-01-01T11:59:00Z','north-admin');
    INSERT INTO consumer_data_businesses (workspace_id,tenant_id,contractor_id,source,access_limit_per_minute)
    VALUES ('north',1,1,'basenative',10), ('south',2,2,'south',10);
    INSERT INTO consumer_data_policies
      (id,workspace_id,version,purpose,explanation,mode,fields_json,access_ms,retention_ms,retention_trigger,approved_at)
    VALUES ('quote','north','v1','quote','Prepare a quote','grant','["firstName","email","phone"]',90000,NULL,NULL,1),
           ('keep','north','v1','transaction','Record a job','grant_keep','["firstName","phone"]',90000,180000,'job_completed',1),
           ('pending','north','v1','service','Pending review','grant','["email"]',90000,NULL,NULL,NULL),
           ('other-policy','south','v1','quote','South quote','grant','["firstName"]',90000,NULL,NULL,1);
  `);
  acceptCurrentTerms(ledger.db);
  ledger.db.exec('UPDATE contractors SET active=1 WHERE id=1');
  const leadsEnv = {
    DB: ledger.DB,
    DSAR_SIGNING_SECRET: crypto.randomUUID(),
    CONSENT_ENC_KEY: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),
  };
  const env = {
    GREENPUT_DB: d1Adapter(db),
    LEADS: { fetch: (url, init) => leadsWorker.fetch(new Request(url, init), leadsEnv) },
  };
  let clock = start;
  const service = createGovernance({ db: env.GREENPUT_DB, leads: env.LEADS, now: () => clock });
  const account = service.account({ consumerId, workspaceId });
  return { db, env, account, ledger: ledger.db, leadsEnv, service, tick: (n) => { clock += n; } };
}

export const scope = (id = 'greenput') => ({
  domain: id + '.com', workspaceId: id === 'greenput' ? undefined : workspaceId,
  identity: {
    verified: true, owner: true, subject: consumerId,
    memberships: [{ siteId: id, role: 'owner', active: true }],
  },
  nonce: 'synthetic', manifest: {
    siteId: id, siteName: 'GreenPut',
    brand: { primary: '#0b6b45', mark: id, description: 'Synthetic account verification.' },
  },
});

// The same account knows both companies. A retention decision still belongs
// to exactly one of them and must use that company's completed work.
export function seedAccountJobs(t, db) {
  t.mock.timers.enable({ apis:['Date'], now: Date.parse('2096-03-02T10:45:30Z') });
  db.exec(`
    INSERT INTO leads(id,workspace_id,first_name,last_name,created_by)
    VALUES ('lead-s','south','First','Last','south-admin');
    INSERT INTO opportunities(id,workspace_id,lead_id,customer_id,title,created_by)
    VALUES ('op-s','south','lead-s','customer-b','Synthetic job','south-admin');
  `);
  const now = Date.now();
  const insert = db.prepare(`INSERT INTO jobs
    (id,workspace_id,opportunity_id,customer_id,job_number,title,status,scheduled_start,scheduled_end,actual_end,created_by)
    VALUES (?,?,?,?,?,'Synthetic job',?,?,?,?,?)`);
  for (const [id, number, status, offset, south] of [
    ['recent', '101', 'completed', -10000], ['settled', '102', 'paid', -70000],
    ['foreign', '103', 'invoiced', -30000, true], ['upcoming', '104', 'scheduled', 10000],
    ['future', '105', 'completed', 3600000], ['elapsed', '106', 'completed', -180000],
  ]) {
    const end = new Date(now + offset).toISOString();
    insert.run(id, south ? 'south' : 'north', south ? 'op-s' : 'op', south ? 'customer-b' : 'customer-a',
      number, status, new Date(now + offset - 3600000).toISOString(), end,
      status === 'scheduled' ? null : end, south ? 'south-admin' : 'north-admin');
  }
}
