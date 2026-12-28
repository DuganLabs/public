import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { recordReviewedHold } from '../src/hold-audit.js';
import { registrationDb } from './registration-d1.mjs';

const platform = new URL('../../../apps/greenput-platform/workspace/', import.meta.url);
const sql = path => readFileSync(new URL(path, platform), 'utf8');
const start = Date.parse('2026-01-01T12:00:00Z');
const ref = prefix => prefix + '_' + crypto.randomUUID().replaceAll('-', '');

function setup(t) {
  const { db, DB } = registrationDb(t, ['049-consumer-governance', '057-consumer-hold-events']);
  db.exec(sql('schema.sql'));
  db.exec(`INSERT INTO workspaces (id,name) VALUES ('north','North'),('south','South');
    INSERT INTO consumer_data_businesses VALUES ('north',1,1,'synthetic',10,NULL),('south',2,2,'synthetic',10,NULL);`);
  db.prepare(`INSERT INTO consumer_data_policies
    (id,workspace_id,version,purpose,explanation,mode,fields_json,access_ms,retention_ms,retention_trigger,approved_at)
    VALUES ('keep','north','v1','transaction','Synthetic policy','grant_keep','["firstName"]',10000,120000,'granted',?)`).run(start);
  db.prepare(`INSERT INTO consumer_data_policies
    (id,workspace_id,version,purpose,explanation,mode,fields_json,access_ms,approved_at)
    VALUES ('ordinary','north','v1','quote','Synthetic policy','grant','["firstName"]',10000,?)`).run(start);
  db.prepare(`INSERT INTO consumer_data_grants
    (id,consumer_id,link_id,workspace_id,tenant_id,contractor_id,policy_id,version,explanation,purpose,mode,
      fields_json,granted_at,expires_at,revoked_at,retention_trigger,trigger_at,retain_until,snapshot_json)
    VALUES ('kept','member','link','north',1,1,'keep','v1','Synthetic policy','transaction','grant_keep',
      '["firstName"]',?,?,?,?,?,?,?)`).run(start,start+10000,start,'granted',start,start+120000,'{"firstName":"Synthetic"}');
  db.prepare(`INSERT INTO consumer_data_grants
    (id,consumer_id,link_id,workspace_id,tenant_id,contractor_id,policy_id,version,explanation,purpose,mode,fields_json,granted_at,expires_at)
    VALUES ('ordinary','member','link','north',1,1,'ordinary','v1','Synthetic policy','quote','grant','["firstName"]',?,?)`).run(start,start+10000);
  let now = start;
  const reviews = new Map();
  const review = (fields = {}) => {
    const reviewId = ref('review');
    const item = { approved: true, reviewId, actorId: ref('operator'), action: 'place', holdId: ref('hold'),
      grantId: 'kept', workspaceId: 'north', tenantId: 1, contractorId: 1, jurisdiction: 'fixture',
      policyVersion: 'v1', trigger: 'fixture', retainUntil: null, reviewedAt: now, expiresAt: now + 10000, ...fields };
    reviews.set(reviewId, item);
    return item;
  };
  const release = (place, fields = {}) => review({ action: 'release', holdId: place.holdId,
    placementReviewId: place.reviewId, retainUntil: place.retainUntil, ...fields });
  const save = item => recordReviewedHold({ db: DB, resolveHoldReview: key => reviews.get(key), now: () => now }, item.reviewId);
  return { db, DB, review, release, save, advance: n => { now += n; },
    events: () => db.prepare('SELECT * FROM consumer_data_hold_events ORDER BY rowid').all(),
    obligations: () => db.prepare('SELECT * FROM consumer_data_obligations ORDER BY rowid').all() };
}

test('additive hold receipts start empty and remain immutable in both migration and fresh schema paths', t => {
  const migration = sql('migrations/057-consumer-hold-events.sql');
  assert.ok(sql('schema.sql').replaceAll('\r\n','\n').includes(migration.replaceAll('\r\n','\n')));
  const fresh = new DatabaseSync(':memory:');
  t.after(() => fresh.close());
  fresh.exec(sql('schema.sql'));
  const migrated = registrationDb(t, ['049-consumer-governance', '057-consumer-hold-events']).db;
  migrated.exec(migration);
  for (const db of [fresh, migrated]) {
    assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND tbl_name='consumer_data_hold_events'").get().n, 2);
    for (const table of ['consumer_data_hold_events','consumer_data_obligations','consumer_data_policies']) {
      assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 0);
    }
  }
});

test('reviewed placement and release retain opaque receipts without altering a revoked grant', async t => {
  const { db, review, release, save, events, obligations, advance } = setup(t);
  const original = db.prepare("SELECT * FROM consumer_data_grants WHERE id='kept'").get();
  const place = review();
  advance(1);
  assert.deepEqual(await save(place), { action: 'place', occurredAt: start+1 });
  const end = release(place);
  advance(1);
  assert.deepEqual(await save(end), { action: 'release', occurredAt: start+2 });
  assert.equal(obligations()[0].released_at, start+2);
  assert.equal(obligations()[0].public_explanation, null);
  assert.deepEqual(events().map(x => [x.action,x.review_id,x.actor_id,x.occurred_at]), [
    ['place',place.reviewId,place.actorId,start+1], ['release',end.reviewId,end.actorId,start+2],
  ]);
  assert.doesNotMatch(JSON.stringify(events()), /Synthetic|member|example\.com|snapshot/);
  assert.throws(() => db.exec('UPDATE consumer_data_hold_events SET occurred_at=occurred_at+1'), /append-only/);
  assert.throws(() => db.exec('DELETE FROM consumer_data_hold_events'), /append-only/);
  assert.deepEqual(db.prepare("SELECT * FROM consumer_data_grants WHERE id='kept'").get(), original);
});

test('untrusted, expired, malformed or mismatched decisions fail without a receipt', async t => {
  const { DB, review, save, obligations, events } = setup(t);
  await assert.rejects(recordReviewedHold({ db: DB, now: () => start }, ref('review')), /review-required/);
  for (const fields of [{ approved: false }, { actorId: 'plain' }, { notes: 'extra' }, { expiresAt: start },
    { reviewedAt: start+1 }, { retainUntil: start }, { action: 'suspend' }, { action: 'release' }]) {
    await assert.rejects(save(review(fields)), /review-required/);
  }
  for (const fields of [{ workspaceId: 'south' }, { tenantId: 2 }, { contractorId: 2 }, { grantId: 'ordinary' }, { grantId: 'unknown' }]) {
    await assert.rejects(save(review(fields)), /hold-conflict/);
  }
  assert.deepEqual(events(), []);
  assert.deepEqual(obligations(), []);
});

test('concurrent and replayed reviews cannot modify the original hold or unrelated obligations', async t => {
  const { db, review, release, save, events, obligations, advance } = setup(t);
  const place = review();
  const competitor = review({ holdId: place.holdId });
  const results = await Promise.allSettled([save(place), save(competitor)]);
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
  const winner = events()[0].review_id === place.reviewId ? place : competitor;
  await assert.rejects(save(winner), /hold-conflict/);
  advance(5);
  for (const fields of [{ placementReviewId: ref('review') }, { holdId: ref('hold') }, { workspaceId: 'south' },
    { policyVersion: 'other' }, { jurisdiction: 'other' }, { retainUntil: start+60000 }]) {
    await assert.rejects(save(release(winner, fields)), /hold-conflict/);
  }
  const pending = release(winner);
  db.prepare('UPDATE consumer_data_obligations SET trigger=? WHERE id=?').run('changed', winner.holdId);
  await assert.rejects(save(pending), /hold-conflict/);
  assert.equal(obligations()[0].released_at, null);
  db.prepare('UPDATE consumer_data_obligations SET trigger=? WHERE id=?').run(winner.trigger, winner.holdId);
  await save(pending);
  await assert.rejects(save(release(winner)), /hold-conflict/);
  assert.equal(events().length, 2);
});

test('a failed obligation write rolls back its receipt without erasing prior decisions', async t => {
  const { db, review, release, save, events, obligations } = setup(t);
  const place = review();
  await save(place);
  db.exec(`CREATE TRIGGER fail_release BEFORE UPDATE ON consumer_data_obligations
    BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;`);
  await assert.rejects(save(release(place)), /fixture failure/);
  assert.equal(events().length, 1);
  assert.equal(obligations()[0].released_at, null);
});

test('a newly reviewed release can record an already elapsed hold without extending retention', async t => {
  const { db, review, release, save, events, obligations, advance } = setup(t);
  const placed = review({ retainUntil: start+10 });
  await save(placed);
  advance(20);
  await save(release(placed));
  assert.equal(obligations()[0].retain_until, start+10);
  assert.equal(obligations()[0].released_at, start+20);
  assert.equal(events().length, 2);
  assert.equal(db.prepare("SELECT revoked_at FROM consumer_data_grants WHERE id='kept'").get().revoked_at, start);
});
