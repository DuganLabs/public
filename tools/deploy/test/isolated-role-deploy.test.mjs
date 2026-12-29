import assert from 'node:assert/strict';
import test from 'node:test';
import { stageConfigs, verifyBindings } from '../isolated-role-deploy.mjs';
import { fresh, kv } from '../isolated-product-stage.mjs';
import { targets } from '../schema-rehearsal.mjs';

test('isolates product bindings and exposes no route on the proof Workers', () => {
  const configs = stageConfigs('role-proof-123');
  const instances = Object.values(configs);
  assert.equal(instances.length, 4);
  assert.ok(instances.every(config => !config.workers_dev && !config.preview_urls && !config.routes.length));
  const [site, accounts] = targets;
  const d1 = instances.flatMap(config => config.d1_databases.map(binding => binding.database_id));
  assert.deepEqual(new Set(d1), new Set([...fresh.map(([, id]) => id), site.id, accounts.id]));
  const game = configs['gp-role-proof-game'];
  const tenant = configs['gp-role-proof-tenant'];
  assert.equal(game.d1_databases[0].database_id, tenant.d1_databases.find(b => b.binding === 'GAME_DB').database_id);
  const bindingNames = instances.flatMap(config => (config.kv_namespaces ?? []).map(binding => binding.id));
  assert.deepEqual(bindingNames, [kv[1][1], kv[1][1]]);
  assert.ok(instances.every(config => (config.services ?? []).every(binding => Object.hasOwn(configs, binding.service))));
  assert.throws(() => stageConfigs('unapproved-instance'));
});

test('rejects aliasing, inherited bindings and redirecting the game owner adapter', () => {
  const config = stageConfigs('role-proof-123')['gp-role-proof-game'];
  const bindings = [
    { type: 'd1', name: 'DB', id: config.d1_databases[0].database_id },
    { type: 'service', name: 'TENANT', service: 'gp-role-proof-tenant', entrypoint: 'IsolatedTenant' },
  ];
  assert.doesNotThrow(() => verifyBindings({ bindings }, config));
  assert.throws(() => verifyBindings({ bindings: [...bindings, { name: 'EMAIL', type: 'send_email' }] }, config));
  assert.throws(() => verifyBindings({ bindings: [bindings[0], { ...bindings[1], service: 'gp-tenant-site' }] }, config));
  assert.throws(() => verifyBindings({ bindings: [bindings[0], { ...bindings[1], entrypoint: 'unexpected' }] }, config));
  assert.throws(() => verifyBindings({ bindings: [{ ...bindings[0], database_id: targets[0].id }, bindings[1]] }, config));
});
