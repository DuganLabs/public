import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertUnbound } from '../isolated-binding-check.mjs';

const d1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const kv = 'b'.repeat(32);
const ids = [d1, kv];
const first = '/workers/scripts?per_page=100&page=1';
const settings = '/workers/scripts/example/settings';
const pages = '/pages/projects?per_page=10&page=1';
const fixture = () => ({
  [first]: { result: [{ id: 'example' }] },
  [settings]: { result: { bindings: [
    { type: 'd1', id: d1.replaceAll('a', 'c') }, { type: 'kv_namespace', namespace_id: 'd'.repeat(32) },
    { type: 'secret_text' }, { type: 'service' }, { type: 'durable_object_namespace', namespace_id: 'e'.repeat(32) },
  ] } },
  [pages]: { result: [{ name: 'sample', deployment_configs: { production: {}, preview: {} } }] },
});
const run = data => assertUnbound(async path => data[path], ids);

test('checks current Worker settings and both Pages environments with account-relative reads', async () => {
  const data = fixture();
  const calls = [];
  const actual = await assertUnbound(async path => { calls.push(path); return data[path]; }, new Set(ids));
  assert.deepEqual(actual, { workers: 1, pages: 1 });
  assert.deepEqual(calls, [first, settings, pages]);
  assert.deepEqual(await assertUnbound(async () => ({ result: [], result_info: { total_pages: 0 } }), [d1]),
    { workers: 0, pages: 0 });
});

test('accepts unpaged Workers and counted Pages while requiring every settings response', async () => {
  const data = fixture();
  const unrelated = d1.replaceAll('a', 'e');
  data[first].result = Array.from({ length: 14 }, (_, n) => ({ id: 'worker-' + n }));
  for (const { id } of data[first].result) {
    data['/workers/scripts/' + id + '/settings'] = { result: { bindings: [{ type: 'd1', database_id: unrelated, id: unrelated }] } };
  }
  data[pages] = {
    result: Array.from({ length: 7 }, (_, n) => ({ name: 'p-' + n, deployment_configs: { production: {}, preview: {} } })),
    result_info: { page: 1, per_page: 10, count: 7, total_count: 7, total_pages: 1 },
  };
  assert.deepEqual(await run(data), { workers: 14, pages: 7 });
  delete data['/workers/scripts/worker-13/settings'];
  await assert.rejects(run(data), /invalid binding inventory/);
});

test('fails on either ID spelling in Worker settings, including the second page', async () => {
  for (const binding of [
    { type: 'd1', id: d1.toUpperCase() }, { type: 'd1', database_id: d1 },
    { type: 'kv_namespace', namespace_id: kv }, { type: 'kv_namespace', id: kv },
  ]) {
    const data = fixture();
    data[first].result_info = { page: 1, total_pages: 2, total_count: 2 };
    data[first.replace(/1$/, '2')] = { result: [{ name: 'next' }], result_info: { page: 2, total_pages: 2 } };
    data['/workers/scripts/next/settings'] = { result: { bindings: [binding] } };
    await assert.rejects(run(data), /already bound/);
  }
});

test('checks Pages KV and D1 maps in production and preview on later pages', async () => {
  for (const env of ['preview', 'production']) {
    for (const config of [{ d1_databases: { DB: { id: d1 } } }, { kv_namespaces: { CACHE: { namespace_id: kv } } }]) {
      const data = fixture();
      data[pages].result_info = { total_count: 2, count: 1 };
      data[pages.replace(/1$/, '2')] = { result: [{ name: 'other', deployment_configs: { production: {}, preview: {}, [env]: config } }] };
      await assert.rejects(run(data), /already bound/);
    }
  }
});

test('rejects missing, ambiguous, unsuccessful or unsafe metadata without echoing payloads', async () => {
  for (const [path, reply] of [
    [first, { result: [{ id: '../unsafe' }] }], [first, { success: false, result: [] }],
    [first, { result: null }], [settings, { result: {} }], [settings, { result: { bindings: [null] } }],
    ...[{ type: 'inherit' }, { type: 'd1' }, { type: 'kv_namespace', namespace_id: 'invalid' },
      { type: 'd1', id: d1.replaceAll('a', 'e'), database_id: d1 }].map(b => [settings, { result: { bindings: [b] } }]),
    [pages, { result: [{ name: 'p' }] }],
    [pages, { result: [{ name: 'p', deployment_configs: { production: {} } }] }],
    [pages, { result: [{ name: 'p', deployment_configs: { production: {}, preview: { kv_namespaces: [] } } }] }],
  ]) await assert.rejects(run({ ...fixture(), [path]: reply }), /invalid binding inventory/);
  await assert.rejects(assertUnbound(async () => { throw new Error('unexpected payload'); }, ids),
    { message: 'Binding inventory request failed' });
  for (const invalid of [[], new Set(), null, [''], [kv, 'not-an-id']]) {
    await assert.rejects(assertUnbound(() => assert.fail('invalid input reached transport'), invalid), /isolation target/);
  }
});

test('fails closed on inconsistent, duplicate, incomplete or unbounded inventories', async () => {
  for (const info of [{ page: 2 }, { total_pages: 100000 }, { total_pages: 0 }, { total_count: 0 },
    { count: 7 }, { cursor: 'next' }, { total_pages: 1, total_count: 2 }]) {
    const data = fixture();
    data[first].result_info = info;
    await assert.rejects(run(data), /invalid binding inventory/);
  }
  for (const result of [[], [{ id: 'example' }]]) {
    const data = fixture();
    data[first].result_info = { total_pages: 2 };
    data[first.replace(/1$/, '2')] = { result, result_info: { total_pages: 2 } };
    await assert.rejects(run(data), /invalid binding inventory/);
  }
  let calls = 0;
  await assert.rejects(assertUnbound(async path => {
    calls++;
    return path.endsWith('/settings') ? { result: { bindings: [] } }
      : { result: Array.from({ length: 100 }, (_, i) => ({ id: 'w-' + calls + '-' + i })), result_info: { total_pages: 3 } };
  }, ids), /request limit/);
  assert.equal(calls, 300);
});
