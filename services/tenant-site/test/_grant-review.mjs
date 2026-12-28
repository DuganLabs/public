import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';

export const path = 'admin.greenput.com/grant-review';
// Exact columns read from authored 049-consumer-governance.sql. This private
// aggregate fixture intentionally creates no consumer accounts or grants.
const schema = `CREATE TABLE consumer_data_businesses (workspace_id TEXT PRIMARY KEY, tenant_id INTEGER NOT NULL,
  contractor_id INTEGER NOT NULL, source TEXT NOT NULL, access_limit_per_minute INTEGER NOT NULL, suspended_at INTEGER);
CREATE TABLE consumer_data_events (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, grant_id TEXT, actor_id TEXT NOT NULL,
  action TEXT NOT NULL, fields_json TEXT, occurred_at INTEGER NOT NULL);`;

export async function fixture(t) {
  const { db: leads, DB } = d1();
  leads.exec(buildSeedSql());
  const data = new DatabaseSync(':memory:');
  data.exec(schema);
  t.after(() => { data.close(); leads.close(); });
  const scope = data.prepare('INSERT INTO consumer_data_businesses VALUES (?,?,?,?,?,NULL)');
  scope.run('north',1,1,'hipowerinc',10);
  scope.run('south',2,2,'external',10);
  const projected = [];
  let queries=0, serviceCalls=0;
  const binding={ prepare(sql) {
    queries++;
    assert.match(sql,/^WITH requested/);
    assert.doesNotMatch(sql,/fields_json|actor_id|consumer_id|consumer_accounts|consumer_data_grants|SELECT \*/i);
    return { bind: (...args) => ({ first: async () => {
      const row=data.prepare(sql).get(...args); projected.push(row); return row;
    } }) };
  } };
  const env={ DB, GREENPUT_DB: binding, TENANT_WORKSPACES: { hipowerinc:'north' },
    GREENPUT_GRANT_REVIEW_ENABLED:'true', GREENPUT_OWNER_ID:crypto.randomUUID(), OWNER_AUTH_SECRET:crypto.randomUUID(),
    OWNER_EMAILS:'owner@example.test,other@example.test', TEST_OWNER_EMAILS:'reader@example.test',
    LEADS:{ fetch() { serviceCalls++; throw new Error('unexpected service call'); } } };
  t.mock.method(globalThis,'fetch',()=>assert.fail('no external requests'));
  const worker = process.env.TENANT_WORKER_PATH ? (await import(pathToFileURL(process.env.TENANT_WORKER_PATH).href)).default : createTenantSiteWorker();
  const signed = async email => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email,env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.test');
  const run = (url,init) => worker.fetch(new Request('https://'+url,init),env);
  const get = (url=path,cookie=owner) => run(url,{headers:{cookie}});
  const insert=data.prepare('INSERT INTO consumer_data_events VALUES(?,?,?,?,?,?,?)');
  const event=(action,occurredAt,grantId='private-grant-marker',workspace='north')=>insert.run(crypto.randomUUID(),workspace,grantId,'private-actor-marker',action,'["private-field-marker"]',occurredAt);
  return { env, data, projected, binding, get, run, owner, signed, event, queries:()=>queries, serviceCalls:()=>serviceCalls };
}

