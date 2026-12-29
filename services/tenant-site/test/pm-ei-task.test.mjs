import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { buildHiPowerFixture } from '../../../libs/greenput/scripts/experience-learning-fixture.mjs';
import { HIPOWER_EXPERIMENT as plan } from '../../../libs/greenput/src/experience-learning.js';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { createD1TenantConfigStore } from '../src/index.js';
import { engineeringBoardsFor } from '../src/private-hosts.js';
import { comparePmMirror, importPmMirror } from '../src/pm-mirror.js';
import { openSyntheticEiTask } from '../src/pm-ei-task.js';

function regression() {
  const batch = buildHiPowerFixture();
  // Keep the treatment keyboard issue while removing the baseline issue.
  batch.events = batch.events.filter(e => e.kind !== 'accessibilityIssue' || e.revision !== plan.baseline);
  return batch;
}

async function fixture(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  db.exec(buildSeedSql());
  for (const name of ['0001-authority', '0002-synthetic-ei']) {
    db.exec(readFileSync(new URL('../migrations/pm/' + name + '.sql', import.meta.url), 'utf8'));
  }
  const tenant = TENANT_EXPERIENCES.duganlabs;
  const entry = await createD1TenantConfigStore(DB).getActiveByHostname(tenant.domain);
  const ownerId = 'synthetic-owner';
  const principal = { verified: true, owner: true, subject: ownerId,
    memberships: [{ siteId: tenant.siteId, role: 'owner', active: true }] };
  const context = { tenant, entry, principal, ownerId, boards: engineeringBoardsFor(tenant, principal, ownerId) };
  let time = 1_000;
  const open = (worker, scope = context) =>
    openSyntheticEiTask(DB, scope, { enabled: true, worker, clock: () => time });
  const seed = () => importPmMirror(DB, context, { sourceSha: 'a'.repeat(40), expectedVersion: 0 });
  return { db, DB, context, open, seed, at: value => { time = value; } };
}

test('one synthetic EI task, one winner per lease and one immutable execution receipt', async t => {
  const { db, DB, context, seed, open, at } = await fixture(t);
  await seed();
  const [a, b] = await Promise.all([open('synthetic-a'), open('synthetic-b')]);
  assert.equal(await a.observe(buildHiPowerFixture()), null);
  assert.equal(await a.current(), null);
  const batch = regression();
  const observed = await Promise.all([a.observe(batch), b.observe(batch), a.observe({ ...batch, measuredAt: batch.measuredAt + 1 })]);
  assert.equal(observed.filter(Boolean).length, 1);
  const queued = await a.current();
  assert.equal(queued.task_key, 'hipowerinc/hipower-intake-01/variant-01/accessibility-regression');
  assert.equal(queued.fence, 0);
  assert.equal(queued.import_version, 1);
  assert.equal(db.prepare('SELECT count(*) n FROM pm_ei_task').get().n, 1);

  at(1_007);
  const claims = await Promise.all([a.claim(0), b.claim(0)]);
  assert.equal(claims.filter(Boolean).length, 1);
  const first = claims.find(Boolean);
  const [winner, other] = claims[0] ? [a, b] : [b, a];
  assert.equal(first.fence, 1);
  assert.equal(first.claimed_at - queued.queued_at, 7);
  assert.equal(first.lease_until - first.claimed_at, 30_000);
  assert.throws(() => db.exec('DELETE FROM pm_ei_task'), /immutable/);
  assert.equal(await other.complete(first.fence), null);
  at(first.lease_until - 1);
  assert.equal(await other.claim(first.fence), null);
  at(first.lease_until);
  assert.equal(await winner.complete(first.fence), null);
  assert.equal(await other.claim(0), null);
  const second = await other.claim(first.fence);
  assert.equal(second.fence, 2);
  assert.notEqual(second.worker, first.worker);
  assert.equal(await winner.complete(first.fence), null);

  at(second.claimed_at + 4);
  const completions = await Promise.all([other.complete(2), other.complete(2)]);
  assert.equal(completions.filter(Boolean).length, 1);
  const closed = completions.find(Boolean);
  assert.equal(closed.receipt, 'retain-baseline');
  assert.equal(closed.completed_at, second.claimed_at + 4);
  at(second.lease_until + 1);
  assert.equal(await a.observe(batch), null);
  assert.equal(await winner.claim(2), null);
  assert.equal(await other.complete(2), null);
  assert.throws(() => db.exec('UPDATE pm_ei_task SET receipt = NULL'), /immutable/);
  assert.throws(() => db.exec('DELETE FROM pm_ei_task'), /immutable/);
  db.exec(`INSERT OR REPLACE INTO pm_ei_task (tenant_id, task_key, import_version, queued_at)
    SELECT tenant_id, task_key, import_version, queued_at FROM pm_ei_task`);
  assert.deepEqual(await a.current(), closed);
  assert.equal(db.prepare('SELECT count(*) n FROM pm_ei_task WHERE receipt IS NOT NULL').get().n, 1);
  assert.equal((await comparePmMirror(DB, context)).state, 'matching');
  assert.equal(db.prepare('SELECT count(*) n FROM pm_task_event').get().n, 1);
  t.diagnostic(JSON.stringify({ deliveries: observed.length, created: observed.filter(Boolean).length,
    contenders: claims.length, firstClaims: claims.filter(Boolean).length, simulatedPickupMs: first.claimed_at - queued.queued_at,
    reclaims: second.fence - first.fence, closeAttempts: completions.length, receipts: completions.filter(Boolean).length }));
});

test('the database assigns pickup time without a fixture clock', async t => {
  const { DB, context, seed } = await fixture(t);
  await seed();
  const task = await openSyntheticEiTask(DB, context, { enabled: true, worker: 'synthetic-db' });
  const queued = await task.observe(regression());
  const claim = await task.claim(queued.fence);
  assert.ok(Number.isSafeInteger(claim.claimed_at) && claim.claimed_at >= queued.queued_at);
  assert.equal(claim.lease_until - claim.claimed_at, 30_000);
  assert.equal(await task.claim(claim.fence), null);
  assert.equal((await task.complete(claim.fence)).receipt, 'retain-baseline');
});

test('same worker cannot complete with an old fence or an obsolete mirror handle', async t => {
  const { DB, context, open, seed, at } = await fixture(t);
  await seed();
  const old = await open('synthetic-a');
  await old.observe(regression());
  const first = await old.claim(0);
  at(first.lease_until);
  const second = await old.claim(1);
  assert.equal(await old.complete(1), null);
  assert.equal(second.fence, 2);
  await importPmMirror(DB, context, { sourceSha: 'b'.repeat(40), expectedVersion: 1 });
  assert.equal(await old.complete(2), null);
  const fresh = await open('synthetic-a');
  assert.equal(await fresh.complete(2), null);
  assert.equal(await fresh.observe(regression()), null);
  at(second.lease_until);
  assert.equal(await old.claim(2), null);
  const third = await fresh.claim(2);
  assert.equal(third.claim_version, 2);
  assert.equal(third.import_version, 1);
  assert.equal((await fresh.complete(third.fence)).receipt, 'retain-baseline');
});

test('disabled, untrusted, mismatched and malformed input cannot create or claim work', async t => {
  const { db, DB, context, open, seed, at } = await fixture(t);
  await assert.rejects(openSyntheticEiTask(DB, context), /disabled/);
  await assert.rejects(open('synthetic-a'), /Matching EI board/);
  await seed();
  const changes = () => db.prepare('SELECT total_changes() n').get().n;
  const before = changes();
  await assert.rejects(open('real'), /Synthetic worker/);
  await assert.rejects(open('synthetic-a', { ...context, principal: { ...context.principal, memberships: [] } }), /owner required/);
  await assert.rejects(open('synthetic-a', { ...context, entry: { ...context.entry, slug: 'greenput' } }), /tenant scope/);
  const stale = structuredClone(context);
  stale.boards[0].pm.project.backlog[0].title += ' stale';
  await assert.rejects(open('synthetic-a', stale), /Matching EI board/);
  const task = await open('synthetic-a');
  for (const override of [{ mode: 'production' }, { tenant: 'greenput' }, { raw: 'unrecognized' }]) {
    await assert.rejects(task.observe({ ...regression(), ...override }), /scope|fields/);
  }
  await assert.rejects(task.claim(-1), /Invalid fence/);
  await assert.rejects(task.complete('1'), /Invalid fence/);
  at(Number.MAX_SAFE_INTEGER);
  await assert.rejects(task.observe(regression()), /clock/);
  assert.equal(changes(), before);
});
