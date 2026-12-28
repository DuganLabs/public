import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { d1 } from './_d1.mjs';
import { TENANT_EXPERIENCES } from '../../../libs/greenput/src/experiences.js';

const endpoint = 'https://leads.internal/lead-summary';
const send = (env, query = '?source=t4bs', method = 'GET') =>
  worker.fetch(new Request(endpoint + query, { method }), env);
const day = 86400000;
const at = Date.parse('2026-03-04T14:15:16.250Z');
const iso = delta => new Date(at + delta).toISOString();

function fixture(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  t.mock.method(Date, 'now', () => at);
  let i = 0;
  const insert = db.prepare(`INSERT INTO leads (source,email,name,consent_version,status,created_at,confirmed_at)
    VALUES (?,?,'Synthetic entry','test',?,?,?)`);
  const add = (created, source = 't4bs', status = 'confirmed') =>
    insert.run(source, 'sample-' + ++i + '@example.com', status, created, iso(0));
  return { db, DB, add };
}

test('one internal aggregate counts only confirmed leads by creation time for the exact site', async t => {
  const { db, DB, add } = fixture(t);
  for (const delta of [-day * 8, -day * 7, -day * 7 + 1, -day, -day + 1, 0, 1]) add(iso(delta));
  add('2026-03-04T09:15:16.251-05:00'); // Future despite earlier local clock time.
  add('2026-03-04T09:15:16.249-05:00');
  for (const state of ['pending','unsubscribed','suppressed','spam']) add(iso(-5), 't4bs', state);
  add(iso(-5), 'greenput');
  add(iso(-5), 't4bs-secondary');
  const before = db.prepare('SELECT total_changes() AS n').get().n;
  const seen = [];
  const response = await send({ DB: { prepare(sql) {
    seen.push(sql);
    return DB.prepare(sql);
  } } });
  assert.equal(seen.length, 1);
  assert.doesNotMatch(seen[0], /email|name|phone|suppression|member|confirmed_at|SELECT\s+\*|LIMIT/i);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await response.json(), { source: 't4bs', total: 9, last1: 3, last7: 5 });
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n, before);
  assert.deepEqual(await (await send({ DB }, '?source=greenput')).json(),
    { source: 'greenput', total: 1, last1: 1, last7: 1 });
});

test('every first-party site returns an empty result without fallback, and counts have no row limit', async t => {
  const { DB, add } = fixture(t);
  for (let i = 0; i < 501; i++) add(iso(-1), 'hipowerinc');
  for (const source of Object.keys(TENANT_EXPERIENCES)) {
    const expected = source === 'hipowerinc' ? 501 : 0;
    const result = await send({ DB }, '?source=' + source);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { source, total: expected, last1: expected, last7: expected });
  }
});

test('only one literal first-party source on binding GET is eligible for a lookup', async () => {
  let calls = 0;
  const env = { DB: { prepare() { calls++; throw new Error('unexpected lookup'); } } };
  for (const query of ['', '?source=', '?source=all', '?source=T4BS', '?source=t4bs.com', '?source= t4bs',
    '?source=example', '?source=t4bs&source=t4bs', '?source=t4bs&source=greenput', '?source=t4bs&format=csv',
    '?source=t4bs&q=', '?source=t4bs&page=2', '?source=t4bs&extra', '?tenant=t4bs', '?source=t4bs%20']) {
    assert.equal((await send(env, query)).status, 400, query);
  }
  for (const method of ['HEAD','POST','PUT']) assert.equal((await send(env, '?source=t4bs', method)).status, 404);
  for (const origin of ['https://greenput.com','https://admin.t4bs.com','http://leads.internal','https://leads.internal:8443']) {
    const request = new Request(origin + '/lead-summary?source=t4bs');
    assert.equal((await worker.fetch(request, env)).status, 404);
  }
  assert.equal(calls, 0);
});

test('missing storage, failed queries or inconsistent results remain unavailable without raw errors', async () => {
  const binding = row => ({ prepare: () => ({ bind: () => ({ first: async () => row }) }) });
  for (const DB of [undefined, { prepare() { throw new Error('synthetic private error'); } },
    binding(null), binding({}), binding({ total: 2, last1: -1, last7: 1 }),
    binding({ total: 2, last1: 2, last7: 1 }), binding({ total: 2, last1: 1, last7: 3 }),
    binding({ total: '2', last1: 1, last7: 2 })]) {
    const response = await send({ DB });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'summary-unavailable' });
  }
  const DB = binding({ total: 1, last1: 0, last7: 1, source: 'other', email: 'sample@example.com' });
  assert.deepEqual(await (await send({ DB })).json(), { source: 't4bs', total: 1, last1: 0, last7: 1 });
});
