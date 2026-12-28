import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, start } from './governance-fixture.mjs';

const selection = { policyId: 'keep', version: 'v1', fields: ['firstName'], jobId: 'job' };

// Commit an intervening job edit after the eligibility read, just before
// the grant and its receipt enter the real SQLite transaction.
function beforeGrant(t, change) {
  const { db, env, account } = fixture(t);
  const batch = env.GREENPUT_DB.batch;
  env.GREENPUT_DB.batch = statements => {
    env.GREENPUT_DB.batch = batch;
    db.exec(change);
    return batch(statements);
  };
  return { db, account };
}

for (const [reason, change] of [
  ['customer', "UPDATE jobs SET customer_id='customer-b' WHERE id='job'"],
  ['workspace', "UPDATE jobs SET workspace_id='south' WHERE id='job'"],
  ['status', "UPDATE jobs SET status='in_progress' WHERE id='job'"],
  ['completion', "UPDATE jobs SET actual_end='2026-01-01T11:59:10Z' WHERE id='job'"],
  ['relinked customer', `INSERT INTO customers(id,workspace_id,first_name,last_name,created_by)
    VALUES ('new','north','New','Customer','north-admin');
    UPDATE consumer_provider_links SET customer_id='new' WHERE id='link-n';
    UPDATE jobs SET customer_id='new' WHERE id='job';`],
]) test('a change to the job ' + reason + ' blocks the snapshot and receipt', async t => {
  const { db, account } = beforeGrant(t, change);
  await assert.rejects(account.grant(selection), /forbidden/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM consumer_data_grants').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM consumer_data_events').get().n, 0);
});

test('a paid job with unchanged completion and an ordinary grant remain eligible', async t => {
  const { db, account } = beforeGrant(t, "UPDATE jobs SET status='paid' WHERE id='job'");
  const { grantId } = await account.grant(selection);
  const job = db.prepare('SELECT job_id, trigger_at FROM consumer_data_grants WHERE id=?').get(grantId);
  assert.equal(job.job_id, 'job');
  assert.equal(job.trigger_at, start - 60000);
  await account.grant({ policyId: 'quote', version: 'v1', fields: ['firstName'] });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM consumer_data_events').get().n, 2);
});
