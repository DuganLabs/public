import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { fresh } from '../isolated-product-stage.mjs';
import { roleStoreBaselinePlan, verifyRoleStoreBaseline } from '../isolated-role-stores.mjs';
import { plan, targets } from '../schema-rehearsal.mjs';
import { syntheticDDL } from '../synthetic-ddl.mjs';

test('reads verified fixture baselines and rejects changed seeds, records and schemas', async t => {
  const source = '262d902c84a2b91a9a40eece82703a2f93c3b3a2';
  const stores = new Map([
    ...targets.map(target => {
      const { baseline, candidates } = plan(target, source);
      return [target.id, [...baseline, ...candidates].map(({ sql }) => sql)];
    }),
    ...fresh.map(([key, id]) => [id, syntheticDDL(key)]),
  ].map(([id, ddl]) => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    for (const sql of ddl) db.exec(sql);
    return [id, db];
  }));
  const read = (id, sql) => {
    assert.match(sql, /^SELECT /);
    assert.ok(!sql.includes(';'));
    return stores.get(id).prepare(sql).all();
  };
  const expected = roleStoreBaselinePlan();
  assert.deepEqual(expected.map(({ tables }) => tables), [37, 102, 10, 3, 13]);
  const report = await verifyRoleStoreBaseline(read);
  assert.deepEqual(report.databases[targets[0].name].migrationSeedTables, ['contractors', 'routing_rules', 'tenants']);
  assert.equal(report.databases[targets[1].name].ledgerRows, 54);

  const site = stores.get(targets[0].id);
  site.exec("UPDATE contractors SET notify_email='unexpected@example.com'");
  await assert.rejects(verifyRoleStoreBaseline(read), /Unexpected baseline seed/);
  site.exec('UPDATE contractors SET notify_email=NULL');

  const accounts = stores.get(targets[1].id);
  accounts.exec("INSERT INTO consumer_accounts (id,email,first_name,last_name) VALUES ('fixture','fixture@example.com','','')");
  await assert.rejects(verifyRoleStoreBaseline(read), /Unexpected records in isolated store/);
  accounts.exec("DELETE FROM consumer_accounts WHERE id='fixture'");

  stores.get(fresh[0][1]).exec('CREATE TABLE unrelated (id INTEGER)');
  await assert.rejects(verifyRoleStoreBaseline(read), /Unexpected isolated schema/);
});
