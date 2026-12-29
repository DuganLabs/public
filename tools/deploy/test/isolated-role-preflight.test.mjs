import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeRolePreflight, checkRolePreflight } from '../isolated-role-preflight.mjs';
import { fresh, kv } from '../isolated-product-stage.mjs';
import { targets } from '../schema-rehearsal.mjs';

const workers = '/workers/scripts?per_page=100&page=1';
const settings = '/workers/scripts/example/settings';
const pages = '/pages/projects?per_page=10&page=1';
const d1Path = id => '/d1/database/' + id;
const kvPath = id => '/storage/kv/namespaces/' + id;
const fixture = () => new Map([
  [workers, { result: [{ id: 'example' }] }],
  [settings, { result: { bindings: [] } }],
  [pages, { result: [{ name: 'sample', deployment_configs: { production: {}, preview: {} } }] }],
  ...fresh.map(([, id, name]) => [d1Path(id), { result: { uuid: id, name } }]),
  ...targets.map(({ id, name }) => [d1Path(id), { result: { uuid: id, name } }]),
  ...kv.map(([, id, title]) => [kvPath(id), { result: { id, title } }]),
]);
const source = 'e'.repeat(40);
const context = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'DuganLabs/public', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main', GITHUB_ACTOR_ID: '23459839', GITHUB_RUN_ATTEMPT: '1',
  GITHUB_SHA: source, STAGE_SOURCE: source,
};

test('requires the owner dispatch of this exact main revision on the first attempt', () => {
  assert.doesNotThrow(() => authorizeRolePreflight(context, source));
  for (const key of Object.keys(context)) {
    assert.throws(() => authorizeRolePreflight({ ...context, [key]: 'unexpected' }, source),
      /Unexpected role preflight context/);
  }
  assert.throws(() => authorizeRolePreflight(context, source.slice(0, 7)));
});

test('verifies metadata only and leaves hosted acceptance pending', async () => {
  const replies = fixture();
  const calls = [];
  const receipt = await checkRolePreflight(async path => { calls.push(path); return replies.get(path); });
  assert.deepEqual(calls, [...replies.keys()]);
  assert.equal(receipt.scope, 'isolated-role-metadata-only');
  assert.equal(receipt.hostedProof, 'pending');
  assert.equal(receipt.preparedD1.length, 3);
  assert.equal(receipt.schemaOnlyD1.length, 2);
  assert.equal(receipt.dedicatedKV.length, 2);
  assert.ok(receipt.missing.some(item => item.includes('account and site')));
});

test('stops for existing targets, either Pages binding, storage drift, and missing inventory', async () => {
  const [, gameId] = fresh[0];
  const [, kvId] = kv[0];
  const { id: accountSchemaId } = targets[1];
  const cases = [
    [workers, { result: [{ id: 'gp-role-proof-runner' }] }],
    [workers, { result: [] }],
    [settings, { result: { bindings: [{ type: 'd1', id: accountSchemaId }] } }],
    [pages, { result: [{ name: 'gp-role-proof-game', deployment_configs: { production: {}, preview: {} } }] }],
    ...['preview', 'production'].map(env => [pages, { result: [{ name: 'sample', deployment_configs: {
      production: {}, preview: {}, [env]: { d1_databases: { GAME_DB: { id: gameId } } },
    } }] }]),
    [d1Path(gameId), { result: { uuid: gameId, name: 'unreviewed' } }],
    [kvPath(kvId), { result: { id: kvId, title: 'unreviewed' } }],
    [d1Path(gameId), { ...fixture().get(d1Path(gameId)), success: false }],
  ];
  for (const [path, reply] of cases) {
    const replies = fixture().set(path, reply);
    await assert.rejects(checkRolePreflight(async request => replies.get(request)));
  }
});
