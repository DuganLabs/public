import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFactoryInventory, FACTORY_ENVIRONMENTS } from '../src/factory-inventory.js';

const snapshot = (environment, routes = [], bindings = [], options = {}) => ({
  environment, observedOn: '2026-12-28', routesComplete: true, coveredZones: ['t4bs.com', 'greenput.com', 'boxsized.com'], bindingsComplete: true,
  routes, bindings, ...options,
});
const getTenant = (inventory, siteId) => inventory.tenants.find((tenant) => tenant.siteId === siteId);
const getHost = (inventory, hostname) => inventory.tenants.flatMap((tenant) => tenant.canonicalHosts)
  .find((row) => row.hostname === hostname);
const getEnv = (inventory, env) => inventory.environments.find(({ environment }) => environment === env);
const route = (pattern, kind = 'worker-route', target = 'synthetic-site') => ({ pattern, kind, target });
const binding = (target, resourceRef, kind = 'd1', name = 'DB') => ({ target, resourceRef, kind, binding: name });
const identity = (siteId, tenantId, extra = {}) => ({
  siteId, environment: 'production', tenantId, status: 'reviewed', revision: 1, reviewRef: 'synthetic-review', ...extra,
});
const workspaceId = '00000000-0000-4000-8000-000000000001';

test('portfolio projects one canonical set of 73 intended hosts and five environments, with no inferred evidence', () => {
  const inventory = buildFactoryInventory();
  assert.equal(inventory.tenants.length, 11);
  assert.equal(inventory.tenants.flatMap((tenant) => tenant.canonicalHosts).length, 73);
  assert.deepEqual(inventory.environments.map(({ environment }) => environment), FACTORY_ENVIRONMENTS);
  assert.deepEqual(getHost(inventory, 'play.t4bs.com').roles, ['owner', 'player']);
  assert.deepEqual(getHost(inventory, 'private.boxsized.com').roles, ['owner']);
  assert.deepEqual(getHost(inventory, 'admin.boxsized.com').roles, ['owner', 'admin']);
  assert.equal(getHost(inventory, 'account.basenative.com').edgeObservation.status, 'unknown');
  assert.equal(getTenant(inventory, 'hipowerinc').identities[0].status, 'unmapped');
  assert.equal(getEnv(inventory, 'preview').bindingComparison, 'unknown');
});

test('distinguishes an exact mapping, private path exception, wildcard and absent canonical mapping', () => {
  const inventory = buildFactoryInventory({ observations: [
    snapshot('production', [
      route('*.greenput.com/*', 'worker-route', 'synthetic-microsites'),
      route('boxsized.greenput.com/*'),
      route('private.t4bs.com/owner/*'),
      route('t4bs.com', 'worker-custom-domain'),
      route('t4bs.com', 'pages-domain', 'synthetic-game'),
    ]),
    snapshot('staging', [route('stage.example.test', 'provider-host', 'synthetic-stage')]),
  ] });
  const statuses = Object.fromEntries(['boxsized.greenput.com', 'private.t4bs.com', 'admin.greenput.com',
    'admin.t4bs.com', 'play.t4bs.com', 't4bs.com'].map((hostname) => [hostname, getHost(inventory, hostname).edgeObservation.status]));
  assert.deepEqual(statuses, {
    'boxsized.greenput.com': 'exact-mapping-observed', 'private.t4bs.com': 'path-only',
    'admin.greenput.com': 'wildcard-only', 'admin.t4bs.com': 'no-explicit-mapping',
    'play.t4bs.com': 'no-explicit-mapping', 't4bs.com': 'exact-mapping-observed',
  });
  assert.equal(getHost(inventory, 't4bs.com').edgeObservation.candidates.length, 2);
  assert.equal(getEnv(inventory, 'staging').providerMappings[0].exactIntentHostname, false);
  assert.equal(getHost(inventory, 'admin.t4bs.com').access, 'roles');
  // An observed stage host cannot satisfy missing production evidence.
  const stageOnly = buildFactoryInventory({ observations: [snapshot('staging', [route('play.t4bs.com')])] });
  assert.equal(getHost(stageOnly, 'play.t4bs.com').edgeObservation.status, 'unknown');
  const incomplete = buildFactoryInventory({ observations: [snapshot('production', [], [], { routesComplete: false })] });
  assert.equal(getHost(incomplete, 'play.t4bs.com').edgeObservation.status, 'unknown');
  assert.equal(getHost(inventory, 'admin.basenative.com').edgeObservation.status, 'unknown');
  assert.throws(() => buildFactoryInventory({ observations: [snapshot('production', [], [], { coveredZones: [] })] }), /zone scope/);
});

test('detects cross-project production resource reuse even with partial observation, without disclosing resource ids', () => {
  const production = snapshot('production', [], [binding('synthetic-game', 'resource-1')]);
  const stage = snapshot('staging', [], [binding('synthetic-stage', 'resource-2')]);
  const preview = snapshot('preview', [], [
    binding('synthetic-game-preview', 'resource-1', 'd1', 'GAME_DB'),
    binding('synthetic-other', 'resource-1', 'kv'),
  ], { bindingsComplete: false });
  const inventory = buildFactoryInventory({ observations: [preview, stage, production] });
  assert.deepEqual(getEnv(inventory, 'preview').sharedBindings, [{ kind: 'd1', target: 'synthetic-game-preview', binding: 'GAME_DB' }]);
  assert.equal(getEnv(inventory, 'preview').bindingComparison, 'shared-with-production');
  assert.equal(getEnv(inventory, 'staging').bindingComparison, 'no-shared-binding-observed');
  assert.equal(getEnv(inventory, 'qa').bindingComparison, 'unknown');
  assert.doesNotMatch(JSON.stringify(inventory), /resource-[12]/);
  const partial = buildFactoryInventory({ observations: [stage, { ...production, bindingsComplete: false }] });
  assert.equal(getEnv(partial, 'staging').bindingComparison, 'unknown');
});

test('binds reviewed identity explicitly to one site and environment without leaking ids', () => {
  const identities = [
    identity('boxsized', 101),
    identity('hipowerinc', 202, { workspaceId, contractorId: 5, revision: 4 }),
    identity('hipowerinc', 202, { environment: 'staging', status: 'revoked' }),
  ];
  const inventory = buildFactoryInventory({ identities });
  const merchant = getTenant(inventory, 'hipowerinc');
  assert.deepEqual(merchant.identities[0], {
    environment: 'production', status: 'reviewed', revision: 4, workspaceLinked: true, contractorLinked: true,
  });
  assert.equal(merchant.identities[1].status, 'revoked');
  assert.equal(merchant.identities[1].workspaceLinked, false);
  assert.equal(getTenant(inventory, 'boxsized').identities[0].workspaceLinked, false);
  assert.equal(getTenant(inventory, 'greenput').identities[0].status, 'unmapped');
  assert.doesNotMatch(JSON.stringify(inventory), /synthetic-review|00000000-0000-4000-8000-000000000001|contractorId|tenantId/);
});

test('rejects reassigned identities, malformed links and unknown records fail-closed', () => {
  assert.throws(() => buildFactoryInventory({ identities: [identity('unknown', 1)] }), /identity mapping/);
  assert.throws(() => buildFactoryInventory({ identities: [identity('boxsized', 1), identity('boxsized', 2)] }), /duplicate site/);
  assert.throws(() => buildFactoryInventory({ identities: [
    identity('boxsized', 1, { status: 'revoked' }), identity('hipowerinc', 1),
  ] }), /multiple sites/);
  assert.throws(() => buildFactoryInventory({ identities: [
    identity('boxsized', 1, { workspaceId }), identity('hipowerinc', 2, { workspaceId }),
  ] }), /workspace assigned/);
  assert.throws(() => buildFactoryInventory({ identities: [identity('boxsized', 1, { contractorId: 5 })] }), /identity mapping/);
  assert.throws(() => buildFactoryInventory({ identities: [identity('boxsized', 1, { reviewRef: undefined })] }), /identity mapping/);
  assert.throws(() => buildFactoryInventory({ identities: [identity('boxsized', 1, { email: 'not-collected' })] }), /fields/);
});

test('two unknown synthetic tenants can be represented by data, with no activation or inherited identity', () => {
  const additions = [
    { siteId: 'example-editor', domain: 'editor.example.test', capabilities: ['editorial'] },
    { siteId: 'example-shop', domain: 'shop.example.net', capabilities: ['booking'] },
  ];
  const result = buildFactoryInventory({ additions });
  assert.equal(result.tenants.length, 13);
  for (const { siteId, domain } of additions) {
    const tenant = getTenant(result, siteId);
    assert.equal(tenant.registration, 'owner-only');
    assert.equal(tenant.identities[0].status, 'unmapped');
    assert.equal(getHost(result, domain).publication, 'coming-soon');
    assert.equal(getHost(result, domain).edgeObservation.status, 'unknown');
  }
  assert.throws(() => buildFactoryInventory({ additions: [{ siteId: 'example', domain: 'new.greenput.com' }] }), /canonical domain/);
  assert.throws(() => buildFactoryInventory({ additions: [{ siteId: 'api', domain: 'api-other.test' }] }), /reserved site key/);
  assert.throws(() => buildFactoryInventory({ additions: [{ ...additions[0], domain: 'editor.example.test\n' }] }), TypeError);
  assert.throws(() => buildFactoryInventory({ additions: [{ ...additions[0], comingSoon: false }] }), /default-off/);
  assert.throws(() => buildFactoryInventory({ additions: [{ ...additions[0], registration: 'open' }] }), /default-off/);
  assert.throws(() => buildFactoryInventory({ additions: [{ ...additions[0], subdomains: [
    { label: 'admin', access: 'public', publication: 'published' },
  ] }] }), /reserved/);
});

test('rejects mixed sources, ambiguous pattern forms, bad dates and duplicate observation scope', () => {
  assert.throws(() => buildFactoryInventory({ observations: [snapshot('production'), snapshot('production')] }), /scope/);
  assert.throws(() => buildFactoryInventory({ observations: [snapshot('prod')] }), /scope/);
  assert.throws(() => buildFactoryInventory({ observations: [snapshot('production', [route('https://t4bs.com')])] }), /pattern/);
  assert.throws(() => buildFactoryInventory({ observations: [snapshot('production', [route('www.t4bs.com?token=none')])] }), /pattern/);
  assert.throws(() => buildFactoryInventory({ observations: [snapshot('production', [route('t4bs.com/*', 'pages-domain')])] }), /observation/);
  assert.throws(() => buildFactoryInventory({ observations: [snapshot('production', [route('t4bs.com/*'), route('t4bs.com/*')])] }), /duplicate route/);
  assert.throws(() => buildFactoryInventory({ observations: [snapshot('production', [], [], { observedOn: '2026-02-30' })] }), /date/);
});

test('inventory is deterministic for equivalent input observations', () => {
  const rows = [route('t4bs.com/*'), route('boxsized.com', 'worker-custom-domain')];
  const stage = snapshot('staging', [route('stage.example.test', 'provider-host')]);
  assert.equal(
    JSON.stringify(buildFactoryInventory({ observations: [snapshot('production', rows), stage] })),
    JSON.stringify(buildFactoryInventory({ observations: [stage, snapshot('production', rows.toReversed())] })),
  );
});
