import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { fixtureStores, ledgerFingerprint, rightsScope, rightsWorkflow, schemaFingerprint, sqlFiles } from './isolated-account-rights-contract.mjs';
import { authorizeRolePreflight } from './isolated-role-preflight.mjs';
import { ledgerQuery, plan, schemaQuery, targets } from './schema-rehearsal.mjs';

const sha = /^[a-f0-9]{40}$/;
const digits = /^[1-9][0-9]{0,19}$/;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const files = ['leads.mjs', 'rights-runner.mjs', ...sqlFiles.map(s => s.file)];
const output = 'dist/isolated-account-rights';
const base = 'a20a7f298fe602b0871370699c7d15077f77997e';
const d1 = (binding, part) => ({ binding, type: 'd1', databaseId: fixtureStores[part].id, databaseName: fixtureStores[part].name });
const worker = (bindings, vars = {}) => ({ compatibilityDate: '2026-11-01', compatibilityFlags: ['nodejs_compat', 'fetch_redirect_error'],
  workersDev: false, previewUrls: false, routes: [], customDomains: [], schedules: [], bindings, vars });
const service = (binding, worker, entrypoint) => ({ binding, type: 'service', worker, entrypoint });
const workflow = binding => ({ binding, type: 'workflow', name: rightsWorkflow, className: 'PrivateReaderProof' });
const site = { binding: 'SITE_DB', type: 'd1', databaseId: '2276370b-8215-4fa9-bc87-ac8e18e6f737', databaseName: 'gp-reader-proof-site-db' };
const legacyTenant = () => worker([site, d1('ACCOUNT_DB', 'account'), service('READER_LEADS', 'gp-reader-proof-leads', 'PrivateReaderLeads')]);

export function rightsTopology(source, run = '<dispatch-run>') {
  const vars = { RIGHTS_SCOPE: rightsScope, EXPECTED_SOURCE: source, EXPECTED_RUN: run };
  return {
    'gp-reader-proof-leads': worker([d1('LEADS_DB', 'leads')], vars),
    'gp-reader-proof-runner': worker([d1('FIXTURE_ACCOUNT', 'account'), d1('FIXTURE_LEADS', 'leads'),
      service('RIGHTS_LEADS', 'gp-reader-proof-leads', 'PrivateAccountRightsLeads'), workflow('RIGHTS_PROOF')], vars),
  };
}

export function historicalRightsTopology() {
  return { 'gp-reader-proof-leads': worker([d1('LEADS_DB', 'leads')]), 'gp-reader-proof-tenant': legacyTenant(),
    'gp-reader-proof-runner': worker([d1('FIXTURE_ACCOUNT', 'account'), d1('FIXTURE_LEADS', 'leads'),
      service('READER_TENANT', 'gp-reader-proof-tenant', 'PrivateReaderTenant'), workflow('READER_PROOF')], { EXPECTED_RUN: '52449945522' }) };
}

export const historicalRightsVersions = Object.freeze({ 'gp-reader-proof-leads': 'c7590c9d-0335-43e2-ba99-9a7cb3bc4c38',
  'gp-reader-proof-tenant': '740583c2-73e9-4df1-a84a-f7ec05395fab', 'gp-reader-proof-runner': 'c4303609-f386-4048-8bad-821a3f5e6260' });

const git = (...args) => execFileSync('git', args, { maxBuffer: 16 * 1024 * 1024 });
const sqlFrom = (source, blob) => {
  const bytes = git('show', source + ':' + blob.source);
  assert.equal(hash(bytes), blob.sha256, 'Reviewed rehearsal SQL changed');
  return bytes;
};

export function rightsFixturePlan(part) {
  assert.ok(Object.hasOwn(fixtureStores, part), 'Unknown rights fixture');
  const target = targets[part === 'account' ? 1 : 0];
  const fixture = plan(target, base);
  return { target, entries: [...fixture.baseline, ...fixture.candidates] };
}

export async function rightsBaselines(source) {
  assert.match(source, sha);
  const result = {};
  for (const part of Object.keys(fixtureStores)) {
    const { target, entries } = rightsFixturePlan(part);
    const db = new DatabaseSync(':memory:');
    try {
      for (const entry of entries) db.exec(entry.sql);
      const schema = () => db.prepare(schemaQuery).all();
      const before = await schemaFingerprint(schema());
      assert.equal(before, fixtureStores[part].schema, 'Unexpected historical fixture baseline');
      for (const file of sqlFiles.filter(item => item.part === part)) db.exec(sqlFrom(source, file).toString('utf8'));
      const rows = schema();
      const counts = Object.fromEntries(rows.filter(row => row.type === 'table').map(({ name }) => {
        assert.match(name, /^[a-z][a-z0-9_]*$/i);
        return [name, db.prepare(`SELECT count(*) AS n FROM ${name}`).get().n];
      }));
      result[part] = { before, after: await schemaFingerprint(rows), ledger: await ledgerFingerprint(db.prepare(ledgerQuery(target)).all()), counts };
    } finally {
      db.close();
    }
  }
  return result;
}

export function rightsReceipt(directory, context, baselines) {
  assert.match(context.source, sha);
  assert.match(context.run, digits);
  assert.equal(context.attempt, '1');
  return { version: 1, scope: rightsScope, source: context.source, run: context.run, attempt: context.attempt,
    fixtures: fixtureStores, topology: rightsTopology(context.source), baselines,
    files: files.map(file => {
      const bytes = readFileSync(join(directory, file));
      assert.ok(bytes.byteLength > 0 && bytes.byteLength < 2_000_000, 'Invalid rights package member size');
      const sha256 = hash(bytes);
      const sql = sqlFiles.find(item => item.file === file);
      if (sql) assert.equal(sha256, sql.sha256, 'Rehearsal SQL digest mismatch');
      return { file, sha256, bytes: bytes.byteLength };
    }) };
}

export async function verifyRightsPackage(directory, context) {
  const expected = [...files, 'receipt.json'].sort();
  const members = readdirSync(directory, { withFileTypes: true });
  assert.ok(members.every(member => member.isFile()), 'Unexpected rights package member type');
  assert.deepEqual(members.map(member => member.name).sort(), expected, 'Unexpected rights package files');
  const claimed = JSON.parse(readFileSync(join(directory, 'receipt.json'), 'utf8'));
  assert.deepEqual(claimed, rightsReceipt(directory, context, claimed.baselines), 'Rights package receipt mismatch');
  assert.deepEqual(claimed.baselines, await rightsBaselines(context.source), 'Rights fixture baselines differ from reviewed schema');
  return claimed;
}

// Future dispatch callers must supply independently observed Cloudflare
// metadata. This validator has no credentials, Cloudflare client or writes.
export function checkRightsPreflight(env, manifest, observed, phase = 'before') {
  authorizeRolePreflight(env, manifest.source);
  assert.equal(env.STAGE_SCOPE, rightsScope, 'Unexpected dispatch scope');
  assert.match(env.GITHUB_RUN_ID, digits);
  assert.match(env.STAGE_ARTIFACT_ID, digits);
  assert.match(env.STAGE_ARTIFACT_SHA256, /^[a-f0-9]{64}$/);
  assert.ok(phase === 'before' || phase === 'after', 'Unexpected verification phase');
  assert.equal(manifest.scope, rightsScope);
  assert.deepEqual(observed.build, { source: manifest.source, run: manifest.run, attempt: '1', event: 'push', branch: 'main',
    workflow: '.github/workflows/isolated-account-rights-package.yml', conclusion: 'success', repository: 'DuganLabs/public',
    id: env.STAGE_ARTIFACT_ID, sha256: env.STAGE_ARTIFACT_SHA256 }, 'Unexpected rights artifact or build provenance');
  assert.deepEqual(manifest.fixtures, fixtureStores, 'Unexpected fixture IDs');
  assert.deepEqual(manifest.topology, rightsTopology(manifest.source), 'Unexpected planned Worker bindings');
  assert.deepEqual(observed.fixtures, Object.fromEntries(Object.entries(fixtureStores).map(([part, store]) => [part,
    { id: store.id, name: store.name, schema: manifest.baselines[part][phase], ledger: manifest.baselines[part].ledger }])),
  'Unexpected D1 inventory or schema');
  const expected = phase === 'before' ? historicalRightsTopology()
    : { ...rightsTopology(manifest.source, env.GITHUB_RUN_ID), 'gp-reader-proof-tenant': legacyTenant() };
  assert.deepEqual(observed.topology, expected, 'Unexpected private Worker binding or ingress');
  if (phase === 'before') assert.deepEqual(observed.versions, historicalRightsVersions, 'Unexpected rollback versions');
  assert.deepEqual(observed.otherFixtureBindings, [], 'Unexpected consumer of a rights fixture');
}

async function main() {
  const directory = resolve(output);
  const context = { source: git('rev-parse', 'HEAD').toString('utf8').trim(),
    run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT };
  assert.match(context.source, sha);
  assert.equal(process.env.RIGHTS_PACKAGE_SOURCE, context.source, 'Package checkout does not match requested source');
  assert.equal(git('status', '--porcelain', '--untracked-files=normal').toString('utf8').trim(), '', 'Rights package checkout has local edits');
  assert.equal(context.attempt, '1', 'Rights package requires the first CI attempt');
  assert.match(context.run, digits);
  const baseline = await rightsBaselines(context.source);
  mkdirSync(directory);
  copyFileSync('dist/apps/leads/index.js', join(directory, 'leads.mjs'));
  for (const item of sqlFiles) writeFileSync(join(directory, item.file), sqlFrom(context.source, item), { flag: 'wx' });
  const require = createRequire(import.meta.url);
  const esbuild = require(require.resolve('esbuild', { paths: [dirname(require.resolve('wrangler'))] }));
  await esbuild.build({ entryPoints: ['tools/deploy/isolated-account-rights-runtime.mjs'], bundle: true,
    format: 'esm', platform: 'node', target: 'es2022', external: ['cloudflare:workers', './leads.mjs'],
    outfile: join(directory, 'rights-runner.mjs'), define: { RIGHTS_BASELINE: JSON.stringify(baseline) } });
  writeFileSync(join(directory, 'receipt.json'), JSON.stringify(rightsReceipt(directory, context, baseline), null, 2) + '\n', { flag: 'wx' });
  const checked = await verifyRightsPackage(directory, context);
  console.log('Verified build-only account rights package', checked.source, checked.files.length);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
