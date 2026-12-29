import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { assertUnbound } from './isolated-binding-check.mjs';
import { verifyBindings } from './isolated-role-deploy.mjs';
import { authorizeRolePreflight } from './isolated-role-preflight.mjs';
import { account, ledgerQuery, plan, schemaQuery, targets } from './schema-rehearsal.mjs';

const dir = resolve('dist/isolated-reader');
const prefix = 'gp-reader-proof-';
const suffixes = ['site', 'account', 'leads'];
const name = part => prefix + part + '-db';
const workers = ['leads', 'tenant', 'runner'].map(part => prefix + part);
const [leads, tenant, runner] = workers;
const workflow = prefix + 'workflow';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha = value => createHash('sha256').update(value).digest('hex');
const require = createRequire(import.meta.url);
const cli = resolve('node_modules/wrangler/bin/wrangler.js');
const schemaSource = 'a20a7f298fe602b0871370699c7d15077f77997e';

export function readerConfigs(ids, run) {
  assert.deepEqual(Object.keys(ids).sort(), [...suffixes].sort());
  assert.ok(Object.values(ids).every(id => uuid.test(id)) && new Set(Object.values(ids)).size === 3, 'Reader stores must be distinct');
  assert.match(run, /^[0-9]+$/);
  const d1 = (binding, part) => ({ binding, database_id: ids[part], database_name: name(part) });
  const configs = {
    [leads]: { d1_databases: [d1('LEADS_DB', 'leads')] },
    [tenant]: { d1_databases: [d1('SITE_DB', 'site'), d1('ACCOUNT_DB', 'account')],
      services: [{ binding: 'READER_LEADS', service: leads, entrypoint: 'PrivateReaderLeads' }] },
    [runner]: { d1_databases: [d1('FIXTURE_ACCOUNT', 'account'), d1('FIXTURE_LEADS', 'leads')],
      services: [{ binding: 'READER_TENANT', service: tenant, entrypoint: 'PrivateReaderTenant' }],
      workflows: [{ binding: 'READER_PROOF', name: workflow, class_name: 'PrivateReaderProof' }],
      vars: { EXPECTED_RUN: run } },
  };
  return Object.fromEntries(workers.map(name => [name, {
    name, main: 'isolated-reader-runtime.mjs', compatibility_date: '2026-11-01',
    compatibility_flags: ['nodejs_compat'], workers_dev: false, preview_urls: false, routes: [],
    observability: { enabled: false }, no_bundle: true, find_additional_modules: true,
    rules: [{ type: 'ESModule', globs: ['*.mjs'], fallthrough: true }], ...configs[name],
  }]));
}

async function prepare() {
  const wrangler = dirname(require.resolve('wrangler'));
  const esbuild = require(require.resolve('esbuild', { paths: [wrangler] }));
  await esbuild.build({ entryPoints: ['tools/deploy/isolated-reader-fixtures.mjs'],
    bundle: true, format: 'esm', platform: 'node', target: 'es2022', outfile: resolve(dir, 'reader-fixtures.bundle.mjs') });
  for (const file of ['isolated-reader-runtime.mjs', 'isolated-reader-journey.mjs']) {
    copyFileSync(new URL(file, import.meta.url), resolve(dir, file));
  }
}

function deploy(config, dry = false) {
  assert.ok(workers.includes(config.name));
  const file = resolve(dir, config.name + '.json');
  writeFileSync(file, JSON.stringify(config, null, 2));
  execFileSync(process.execPath, [cli, 'deploy', '--config', file, '--no-bundle',
    ...(dry ? ['--dry-run', '--outdir', resolve('dist', config.name + '-dry')] : [])],
  { cwd: dir, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, timeout: 100_000 });
}

async function api(path, method = 'GET', body) {
  const response = await fetch('https://api.cloudflare.com/client/v4' + path, {
    method, headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(30_000),
  });
  assert.ok(response.ok, 'Staging request failed with HTTP ' + response.status);
  const json = await response.json();
  assert.equal(json.success, true, 'Staging request was not confirmed');
  return json;
}
const root = '/accounts/' + account;
const request = (path, method, body) => api(root + path, method, body);
const store = id => '/d1/database/' + id;
const script = worker => '/workers/scripts/' + worker;

async function noRoutes() {
  const { result: zones, result_info: info } = await api('/zones?account.id=' + account + '&per_page=50&page=1');
  assert.ok(zones.length > 0 && (info?.total_pages === 1 || info?.total_count === zones.length));
  for (const { id } of zones) {
    assert.match(id, /^[a-f0-9]{32}$/);
    const { result: routes } = await api('/zones/' + id + '/workers/routes');
    assert.ok(Array.isArray(routes) && !routes.some(route => workers.includes(route.script)), 'Reader Worker route exists');
  }
  for (const worker of workers) {
    assert.deepEqual((await request('/workers/domains?service=' + worker)).result, [], 'Reader Worker custom domain exists');
  }
}

async function audit(configs, ids) {
  await noRoutes();
  const checked = new Set();
  const versions = {};
  for (const config of Object.values(configs)) {
    const endpoint = script(config.name);
    const { result: settings } = await request(endpoint + '/settings');
    verifyBindings(settings, config);
    assert.equal(settings.compatibility_date, config.compatibility_date);
    assert.deepEqual(settings.compatibility_flags, config.compatibility_flags);
    const { result: ingress } = await request(endpoint + '/subdomain');
    assert.ok(ingress.enabled === false && ingress.previews_enabled === false, 'Reader Worker has ingress');
    assert.deepEqual((await request(endpoint + '/schedules')).result.schedules, [], 'Reader Worker has schedules');
    const active = (await request(endpoint + '/deployments')).result.deployments?.[0]?.versions;
    assert.ok(active?.length === 1 && active[0].percentage === 100 && uuid.test(active[0].version_id));
    versions[config.name] = active[0].version_id;
    checked.add(endpoint + '/settings');
  }
  await assertUnbound(path => checked.has(path) ? { result: { bindings: [] } } : request(path), Object.values(ids));
  return versions;
}

async function provision() {
  await noRoutes();
  const { result: existing } = await request('/workers/scripts');
  assert.ok(Array.isArray(existing) && !existing.some(w => workers.includes(w.id ?? w.name)), 'Reader Worker already exists');
  const { result: workflows, result_info: info } = await request('/workflows?per_page=100');
  assert.ok(Array.isArray(workflows) && (info?.total_count ?? workflows.length) === workflows.length
    && workflows.length < 100 && !workflows.some(item => item.name === workflow), 'Reader Workflow already exists');
  const ids = {};
  for (const part of suffixes) {
    const database = name(part);
    const { result } = await request('/d1/database?per_page=10&name=' + database);
    assert.ok(Array.isArray(result) && result.length < 10);
    const matches = result.filter(item => item.name === database);
    assert.ok(matches.length <= 1, 'Unexpected reader fixture D1 inventory');
    const entry = matches[0] ?? (await request('/d1/database', 'POST', { name: database })).result;
    assert.equal(entry.name, database);
    assert.match(entry.uuid, uuid);
    ids[part] = entry.uuid;
  }
  assert.equal(new Set(Object.values(ids)).size, 3);
  await assertUnbound(request, Object.values(ids), { reservedWorkers: workers });
  for (const part of suffixes) {
    const { result } = await request(store(ids[part]));
    assert.equal(result.uuid, ids[part]);
    assert.equal(result.name, name(part));
    assert.deepEqual(await query(ids[part], schemaQuery), [], 'Reader fixture database is not blank');
  }
  return ids;
}

async function query(id, sql) {
  const { result } = await request(store(id) + '/query', 'POST', { sql });
  assert.ok(Array.isArray(result) && result.length > 0 && result.every(row => row.success === true));
  return result.flatMap(row => row.results ?? []);
}
const fingerprint = rows => sha(JSON.stringify(rows.map(({ name, type, sql }) => [name, type, sql?.replace(/\s+/g, ' ').trim()])));

async function prepareStores(ids) {
  const { buildSeedSql, loadAllDomainConfigs } = await import('../greenput/seed-all-domains.mjs');
  const configured = loadAllDomainConfigs().filter(site => site.slug === 'greenput');
  assert.equal(configured.length, 1);
  const result = {};
  for (const part of suffixes) {
    const base = targets[part === 'account' ? 1 : 0];
    const { baseline, candidates } = plan(base, schemaSource);
    const local = new DatabaseSync(':memory:');
    try {
      for (const { sql } of [...baseline, ...candidates]) {
        local.exec(sql);
        await query(ids[part], sql);
      }
      const seed = part === 'site' ? buildSeedSql(configured) : '';
      if (seed) await query(ids[part], seed);
      const schema = fingerprint(local.prepare(schemaQuery).all());
      assert.equal(fingerprint(await query(ids[part], schemaQuery)), schema, 'Reader fixture schema mismatch');
      const ledger = await query(ids[part], ledgerQuery(base));
      assert.deepEqual(ledger.map(row => row.name), local.prepare(ledgerQuery(base)).all().map(row => row.name));
      result[part] = { schema, migrations: ledger.length };
    } finally {
      local.close();
    }
  }
  return result;
}

async function main() {
  const run = process.env.GITHUB_RUN_ID;
  const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  await prepare();
  if (process.argv[2] === '--prepare') {
    const sample = Object.fromEntries(suffixes.map((part, index) => [part, '00000000-0000-0000-0000-00000000000' + (index + 1)]));
    for (const config of Object.values(readerConfigs(sample, run))) deploy(config, true);
    return;
  }
  authorizeRolePreflight(process.env, source);
  assert.equal(process.env.STAGE_SCOPE, 'reader-withdrawal-proof');
  assert.equal(process.env.CLOUDFLARE_ACCOUNT_ID, account);
  assert.ok(process.env.CLOUDFLARE_API_TOKEN, 'Missing staging credential');
  const input = JSON.parse(readFileSync(resolve(dir, 'receipt.json')));
  const instance = 'reader-proof-' + run;
  const receipt = { version: 1, source, input, instance, state: 'checking dedicated D1 isolation' };
  try {
    const ids = await provision();
    receipt.databases = ids;
    receipt.state = 'preparing dedicated synthetic schemas';
    receipt.schema = await prepareStores(ids);
    const configs = readerConfigs(ids, run);
    for (const config of Object.values(configs)) {
      receipt.state = 'uploading ' + config.name;
      deploy(config);
    }
    receipt.state = 'checking private Worker bindings';
    receipt.versions = await audit(configs, ids);
    receipt.state = 'running synthetic reader verification';
    const endpoint = '/workflows/' + workflow + '/instances';
    assert.equal((await request(endpoint, 'POST', { instance_id: instance, params: '{}' })).result.id, instance);
    for (let i = 0; i < 30; i++) {
      const { result } = await request(endpoint + '/' + instance);
      if (result.status === 'complete') {
        assert.ok(result.success && Object.keys(result.output ?? {}).sort().join(',') === 'lost,revoked');
        receipt.results = result.output;
        assert.deepEqual(await audit(configs, ids), receipt.versions, 'Reader Worker version changed');
        receipt.state = 'hosted synthetic reader verification passed';
        return;
      }
      if (!['queued', 'running', 'waiting'].includes(result.status)) {
        const message = result.error?.message ?? '';
        receipt.failure = /^(Reader proof|Reader fixture): [a-z -]+$/i.test(message) ? message : 'Private Workflow failed';
        throw new Error(receipt.failure);
      }
      await delay(4000);
    }
    throw new Error('Reader Workflow timed out. Reconcile the existing instance before retrying.');
  } catch {
    console.error('Reader proof stopped in ' + receipt.state);
    process.exitCode = 1;
  } finally {
    writeFileSync('isolated-reader-hosted-receipt.json', JSON.stringify(receipt, null, 2) + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
