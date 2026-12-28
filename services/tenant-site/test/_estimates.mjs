import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { compileServiceDefinition } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/service-definition.ts';
import { fixture } from './_studio-fixture.mjs';

export const home = 'admin.hipowerinc.com';
export const origin = 'https://' + home;
export const service = 'ev-charger-install';
export const path = '/services/' + service;

// A later publication is independently valid but has no site approval yet.
export function replaceEstimate(db) {
  const { definition_json } = db.prepare("SELECT definition_json FROM workspace_service_revisions WHERE id='version'").get();
  const definition = { ...JSON.parse(definition_json), name: 'Replacement offer', hourlyRateCents: 20000 };
  const { machine, rateCard } = compileServiceDefinition(definition);
  db.prepare("INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status) VALUES ('next-fsm','fsm',2,?,'published')")
    .run(JSON.stringify(machine));
  db.prepare("INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status) VALUES ('next-rate','card',2,?,'published')")
    .run(JSON.stringify(rateCard));
  db.prepare(`INSERT INTO workspace_service_revisions(id,workspace_id,slug,revision,rate_card_version_id,definition_json,
    publication_id,published_at,published_by) VALUES ('next-fsm','test-business',?,2,'next-rate',?,'next-publication',datetime('now'),'tester')`)
    .run(service, JSON.stringify(definition));
  db.prepare("UPDATE pricing_fsms SET name=?,current_version_id='next-fsm' WHERE id='fsm'").run(definition.name);
}

// The specific slug exercises a supported engine lookup. No service,
// rate, customer or publication is added to any site or seed file.
export async function estimateFixture(t, { durationMinutes = 90, worker } = {}) {
  const site = await fixture(worker);
  const refused = [];
  const refuse = () => {
    refused.push('outside call');
    throw new Error('unexpected outbound request');
  };
  t.mock.method(globalThis, 'fetch', refuse);
  t.after(() => assert.deepEqual(refused, []));
  t.after(() => site.db.close());
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(
    readFileSync(new URL('../../../apps/greenput-platform/workspace/schema.sql', import.meta.url), 'utf8'),
  );
  const statement = (sql, values = []) => ({
    bind: (...params) => statement(sql, params),
    first: () => db.prepare(sql).get(...values) ?? null,
    all: () => ({ results: db.prepare(sql).all(...values) }),
  });
  const { env } = site;
  delete env.TENANT_PUBLICATION_SITE;
  delete env.TENANT_LAUNCH_SITE;
  delete env.GREENPUT_ENGINEERING_ENABLED;
  delete env.STUDIO_OPERATIONS_ENABLED;
  env.LEADS = { fetch: refuse };
  env.GREENPUT_DB = { prepare: (sql) => statement(sql) };
  env.TENANT_WORKSPACES = { hipowerinc: 'test-business' };
  env.HIPOWER_ESTIMATES_ENABLED = 'true';
  env.HIPOWER_SERVICE_RELEASES = { workspaceId: 'test-business', publications: { [service]: 'release-test' } };
  const definition = {
    slug: service,
    name: 'Sample service',
    description: 'Synthetic estimate for local review.',
    qualification: [
      {
        question: 'Is the site accessible?',
        why: 'Access is required for this example.',
        qualifiesWhen: 'yes',
      },
      {
        question: 'Is a separate inspection needed?',
        why: 'An inspection needs a review.',
        qualifiesWhen: 'no',
      },
    ],
    durationMinutes,
    hourlyRateCents: 10000,
    spreadPercent: 10,
  };
  const { machine, rateCard } = compileServiceDefinition(definition);
  const tenantId = site.db.prepare("SELECT id FROM tenants WHERE slug='hipowerinc'").get().id;
  db.exec(`INSERT INTO workspaces (id,name,billing_status,stripe_customer_id,lead_fee_override_usd,timezone)
    VALUES ('test-business','Fixture','active','fixture',5,'America/Chicago');
    INSERT INTO users(id,workspace_id,email,role,password_hash,first_name,last_name,email_verified_at)
    VALUES('tester','test-business','review@example.com','owner','','','','2026-01-02');
    INSERT INTO workspace_availability(id,workspace_id,weekday,is_open,opens_at,closes_at)
    VALUES('day','test-business',1,1,'09:00','12:00');
    INSERT INTO rate_cards(id,workspace_id,name) VALUES ('card','test-business','Fixture');`);
  db.prepare(
    "INSERT INTO consumer_data_businesses (workspace_id,tenant_id,contractor_id,source,access_limit_per_minute) VALUES ('test-business',?,1,'hipowerinc',3)",
  ).run(tenantId);
  db.prepare(
    "INSERT INTO pricing_fsms (id,workspace_id,slug,vertical,name,description,current_version_id) VALUES ('fsm','test-business',?,?,?,?,'version')",
  ).run(service, machine.vertical, definition.name, definition.description);
  db.prepare(
    "INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status) VALUES ('version','fsm',1,?,'published')",
  ).run(JSON.stringify(machine));
  db.prepare(
    "INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status) VALUES ('rate','card',1,?,'published')",
  ).run(JSON.stringify(rateCard));
  db.prepare(
    `INSERT INTO workspace_service_revisions(id,workspace_id,slug,revision,rate_card_version_id,definition_json,publication_id,published_at,published_by)
    VALUES('version','test-business',?,1,'rate',?,'release-test',datetime('now'),'tester')`,
  ).run(service, JSON.stringify(definition));
  const visit = (suffix = path, cookie = site.owner) => site.get(home + suffix, cookie);
  const post = (values, from = origin, cookie = site.owner) => site.run(home + path, {
    method: 'POST', headers: { cookie, origin: from }, body: new URLSearchParams(values),
  });
  const changes = () => [db, site.db].map(d => d.prepare('SELECT total_changes() AS n').get().n);
  return { ...site, portal: db, visit, post, changes };
}
