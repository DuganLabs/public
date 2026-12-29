import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { assertUnbound } from './isolated-binding-check.mjs';
import { fresh, kv } from './isolated-product-stage.mjs';
import { authorizeRolePreflight, checkRolePreflight } from './isolated-role-preflight.mjs';
import { verifyRoleStoreBaseline } from './isolated-role-stores.mjs';
import { account, targets } from './schema-rehearsal.mjs';

const root = resolve('dist/isolated-role');
const treasury = 'gp-role-proof-treasury';
const tenant = 'gp-role-proof-tenant';
const game = 'gp-role-proof-game';
const runner = 'gp-role-proof-runner';
const workflow = 'gp-isolated-role-proof';
const stageNames = [treasury, tenant, game, runner];
const [[, gameId, gameDb], [, householdId, householdDb], [, treasuryId, treasuryDb]] = fresh;
const [[, ogId], [, sessionsId]] = kv;
const [site, accounts] = targets;
const databases = [...fresh.map(([, id]) => id), site.id, accounts.id];
const storage = [...databases, ogId, sessionsId];
const d1 = (binding, database_id, database_name) => ({ binding, database_id, database_name });
const session = binding => ({ binding, id: sessionsId });
const service = (binding, service, entrypoint) => ({ binding, service, entrypoint });
const tenantService = service('TENANT', tenant, 'IsolatedTenant');
const gameService = service('GAME', game, 'IsolatedGame');
const cli = resolve('node_modules/wrangler/bin/wrangler.js');
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function stageConfigs(instance) {
  assert.match(instance, /^role-proof-[0-9]+$/);
  const layout = {
    [treasury]: { d1_databases: [d1('DB', treasuryId, treasuryDb)] },
    [tenant]: {
      d1_databases: [d1('SITE_DB', site.id, site.name), d1('ACCOUNT_DB', accounts.id, accounts.name),
        d1('GAME_DB', gameId, gameDb), d1('HOUSEHOLD_DB', householdId, householdDb)],
      kv_namespaces: [session('SESSIONS')],
      services: [service('TREASURY', treasury, 'IsolatedTreasury')],
    },
    [game]: { d1_databases: [d1('DB', gameId, gameDb)], services: [tenantService] },
    [runner]: {
      d1_databases: [d1('FIXTURE_SITE', site.id, site.name), d1('FIXTURE_ACCOUNT', accounts.id, accounts.name)],
      kv_namespaces: [session('FIXTURE_SESSIONS')],
      services: [tenantService, gameService],
      vars: { EXPECTED_RUN: instance },
      workflows: [{ binding: 'ROLE_PROOF', name: workflow, class_name: 'IsolatedRoleProof' }],
    },
  };
  return Object.fromEntries(stageNames.map(name => [name, {
    name, main: 'isolated-role-runtime.mjs', compatibility_date: '2026-11-01',
    compatibility_flags: ['nodejs_compat'],
    workers_dev: false, preview_urls: false, routes: [],
    observability: { enabled: false },
    no_bundle: true, find_additional_modules: true,
    rules: [{ type: 'ESModule', globs: ['*.mjs'], fallthrough: true },
      { type: 'CompiledWasm', globs: ['*.wasm'], fallthrough: true }],
    ...layout[name],
  }]));
}

const order = (a, b) => a[0].localeCompare(b[0]);

export function verifyBindings(settings, config) {
  const expected = [
    ...(config.d1_databases ?? []).map(b => [b.binding, 'd1', b.database_id]),
    ...(config.kv_namespaces ?? []).map(b => [b.binding, 'kv_namespace', b.id]),
    ...(config.services ?? []).map(b => [b.binding, 'service', b.service, b.entrypoint]),
    ...(config.workflows ?? []).map(b => [b.binding, 'workflow', b.name, b.class_name, config.name]),
    ...Object.entries(config.vars ?? {}).map(([name, value]) => [name, 'plain_text', value]),
  ].sort(order);
  const actual = settings.bindings.map(b => {
    switch (b.type) {
      case 'd1':
        assert.ok(!b.database_id || !b.id || b.database_id === b.id, 'Inconsistent D1 binding metadata');
        return [b.name, b.type, b.database_id ?? b.id];
      case 'kv_namespace': return [b.name, b.type, b.namespace_id];
      case 'service':
        assert.ok(b.environment === undefined || b.environment === 'production', 'Unexpected service environment');
        return [b.name, b.type, b.service, b.entrypoint];
      case 'workflow': return [b.name, b.type, b.workflow_name, b.class_name, b.script_name ?? config.name];
      case 'plain_text': return [b.name, b.type, b.text];
      default: throw new Error('Unexpected stage binding type');
    }
  }).sort(order);
  assert.deepEqual(actual, expected);
}

async function prepareConfigs(configs) {
  const { buildSeedSql, loadAllDomainConfigs } = await import('../greenput/seed-all-domains.mjs');
  const staged = new Set(['greenput', 't4bs', 'theduganhouse', 'pendingbusiness']);
  const chosen = loadAllDomainConfigs().filter(site => staged.has(site.slug));
  assert.equal(chosen.length, staged.size);
  const statements = buildSeedSql(chosen).split('\n').filter(line => line.startsWith('INSERT OR IGNORE INTO '))
    .map(line => line.slice(0, -1));
  assert.ok(statements.length > 0);
  writeFileSync(resolve(root, 'isolated-role-site-fixtures.mjs'), 'export default ' + JSON.stringify(statements) + '\n');
  for (const file of ['isolated-role-runtime.mjs', 'isolated-role-journey.mjs']) {
    copyFileSync(new URL(file, import.meta.url), resolve(root, file));
  }
  copyFileSync('libs/basenative/src/auth/webauthn.js', resolve(root, 'isolated-role-owner.mjs'));
  for (const [name, config] of Object.entries(configs)) {
    writeFileSync(resolve(root, name + '.json'), JSON.stringify(config, null, 2));
  }
}

function wrangler(name, dry = false) {
  assert.ok(stageNames.includes(name));
  execFileSync(process.execPath, [cli, 'deploy', '--config', resolve(root, name + '.json'), '--no-bundle',
    ...(dry ? ['--dry-run', '--outdir', resolve('dist', name + '-dry')] : [])],
  { cwd: root, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, timeout: 90_000 });
}

async function api(path, method = 'GET', body) {
  const response = await fetch('https://api.cloudflare.com/client/v4' + path, {
    method, headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(25_000),
  });
  assert.ok(response.ok, 'Stage request failed with HTTP ' + response.status);
  const json = await response.json();
  assert.equal(json.success, true, 'Stage request was not confirmed');
  return json;
}

const path = '/accounts/' + account;
const get = resource => api(path + resource);

async function assertNoRoutes() {
  const { result: zones, result_info: info } = await api('/zones?account.id=' + account + '&per_page=50&page=1');
  assert.ok(zones.length > 0 && (info?.total_pages === 1 || info?.total_count === zones.length));
  for (const { id } of zones) {
    assert.match(id, /^[a-f0-9]{32}$/);
    const { result: routes } = await api('/zones/' + id + '/workers/routes');
    assert.ok(Array.isArray(routes) && !routes.some(route => stageNames.includes(route.script)), 'Stage Worker route exists');
  }
  for (const name of stageNames) {
    const { result } = await get('/workers/domains?service=' + name);
    assert.deepEqual(result, [], 'Stage Worker custom domain exists');
  }
}

async function auditStages(configs) {
  await assertNoRoutes();
  const checked = new Map();
  const versions = {};
  for (const [name, config] of Object.entries(configs)) {
    const script = '/workers/scripts/' + name;
    const { result: settings } = await get(script + '/settings');
    verifyBindings(settings, config);
    assert.equal(settings.compatibility_date, config.compatibility_date, 'Unexpected stage runtime date');
    assert.deepEqual(settings.compatibility_flags, config.compatibility_flags, 'Unexpected stage runtime flags');
    checked.set(script + '/settings', true);
    const { result: ingress } = await get(script + '/subdomain');
    assert.ok(ingress.enabled === false && ingress.previews_enabled === false, 'Unexpected stage ingress');
    const { result: triggers } = await get(script + '/schedules');
    assert.deepEqual(triggers.schedules, [], 'Unexpected stage scheduled triggers');
    const { result } = await get(script + '/deployments');
    const active = result.deployments?.[0]?.versions;
    assert.ok(active?.length === 1 && active[0].percentage === 100);
    assert.match(active[0].version_id, uuid);
    versions[name] = active[0].version_id;
  }
  // Only the exact stage settings verified above can hold these resources.
  const inventory = await assertUnbound(resource => checked.has(resource)
    ? Promise.resolve({ result: { bindings: [] } }) : get(resource), storage);
  return { inventory, versions };
}

async function run(instance, configs, receipt) {
  receipt.state = 'verifying isolation';
  receipt.preflight = await checkRolePreflight(get);
  await assertNoRoutes();
  receipt.baseline = await verifyRoleStoreBaseline(async (id, sql) => {
    assert.ok(databases.includes(id) && sql.startsWith('SELECT ') && !sql.includes(';'));
    const { result } = await api(path + '/d1/database/' + id + '/query', 'POST', { sql });
    assert.ok(result.length === 1 && result[0].success && Array.isArray(result[0].results));
    return result[0].results;
  });
  receipt.uploads = [];
  for (const name of stageNames) {
    receipt.state = 'uploading isolated Worker ' + name;
    wrangler(name);
    receipt.uploads.push(name);
  }
  receipt.state = 'verifying stage versions and bindings';
  receipt.active = await auditStages(configs);
  const endpoint = path + '/workflows/' + workflow + '/instances';
  receipt.state = 'starting synthetic role checks';
  const { result } = await api(endpoint, 'POST', { instance_id: instance, params: '{}' });
  assert.equal(result.id, instance, 'Unexpected Workflow instance');
  for (let i = 0; i < 30; i++) {
    const { result: report } = await api(endpoint + '/' + instance);
    if (report.status === 'complete') {
      assert.ok(report.success && Object.keys(report.output ?? {}).sort().join(',') === 'household,pendingBusiness,shared,t4bs');
      receipt.roles = report.output;
      assert.deepEqual(await auditStages(configs), receipt.active, 'Stage version or inventory changed during proof');
      receipt.state = 'hosted synthetic role checks passed';
      return;
    }
    assert.ok(['queued', 'running', 'waiting'].includes(report.status), 'Synthetic Workflow did not complete');
    await delay(4000);
  }
  throw new Error('Synthetic Workflow timed out. Reconcile the existing instance before deciding recovery.');
}

async function main() {
  const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const instance = 'role-proof-' + process.env.GITHUB_RUN_ID;
  const configs = stageConfigs(instance);
  if (process.argv[2] === '--prepare') {
    await prepareConfigs(configs);
    for (const name of stageNames) wrangler(name, true);
    return;
  }
  authorizeRolePreflight(process.env, source);
  assert.equal(process.env.STAGE_SCOPE, 'first-synthetic-role-proof');
  assert.equal(process.env.CLOUDFLARE_ACCOUNT_ID, account);
  assert.ok(process.env.CLOUDFLARE_API_TOKEN, 'Missing approved Cloudflare stage credential');
  for (const [name, config] of Object.entries(configs)) {
    assert.deepEqual(JSON.parse(readFileSync(resolve(root, name + '.json'))), config);
  }
  const receipt = { version: 1, source, instance, state: 'authorized for isolated synthetic proof' };
  try {
    await run(instance, configs, receipt);
  } catch {
    console.error('Isolated hosted role proof stopped in ' + receipt.state);
    process.exitCode = 1;
  } finally {
    writeFileSync('isolated-hosted-role-receipt.json', JSON.stringify(receipt, null, 2) + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
