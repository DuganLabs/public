import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join, matchesGlob } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { before, test } from 'node:test';
import { fixtureStores, rightsScope, sqlFiles, tableCounts } from '../isolated-account-rights-contract.mjs';
import { checkRightsPreflight, historicalRightsTopology, historicalRightsVersions, rightsBaselines, rightsReceipt,
  rightsTopology, verifyRightsPackage } from '../isolated-account-rights-package.mjs';

const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const context = { source, run: '52474262232', attempt: '1' };
let baselines;
before(async () => { baselines = await rightsBaselines(source); });

function bundle(t) {
  const directory = mkdtempSync(join(tmpdir(), 'account-rights-bundle-'));
  t.after(() => {
    for (const member of readdirSync(directory)) unlinkSync(join(directory, member));
    rmdirSync(directory);
  });
  for (const module of ['leads.mjs', 'rights-runner.mjs']) writeFileSync(join(directory, module), 'export default {};');
  for (const item of sqlFiles) {
    writeFileSync(join(directory, item.file), execFileSync('git', ['show', `${source}:${item.source}`]));
  }
  const receipt = rightsReceipt(directory, context, baselines);
  writeFileSync(join(directory, 'receipt.json'), JSON.stringify(receipt));
  return { directory, receipt };
}

const env = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'DuganLabs/public', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main', GITHUB_ACTOR_ID: '23459839', GITHUB_RUN_ATTEMPT: '1', GITHUB_RUN_ID: '52474262299',
  GITHUB_SHA: source, STAGE_SOURCE: source, STAGE_SCOPE: rightsScope, STAGE_ARTIFACT_ID: '18124843647',
  STAGE_ARTIFACT_SHA256: 'a'.repeat(64) };

function observed(phase = 'before') {
  const topology = phase === 'before' ? historicalRightsTopology() : {
    ...rightsTopology(source, env.GITHUB_RUN_ID), 'gp-reader-proof-tenant': historicalRightsTopology()['gp-reader-proof-tenant'],
  };
  return { topology, versions: historicalRightsVersions, otherFixtureBindings: [],
    build: { source, run: context.run, attempt: '1', event: 'push', branch: 'main', repository: 'DuganLabs/public',
      workflow: '.github/workflows/isolated-account-rights-package.yml', conclusion: 'success',
      id: env.STAGE_ARTIFACT_ID, sha256: env.STAGE_ARTIFACT_SHA256 },
    fixtures: Object.fromEntries(Object.entries(fixtureStores).map(([part, item]) => [part,
      { id: item.id, name: item.name, schema: baselines[part][phase], ledger: baselines[part].ledger }])) };
}

test('the build-only manifest is deterministic and binds exact source, SQL, Worker bytes and private topology', async t => {
  const { directory, receipt } = bundle(t);
  assert.deepEqual(receipt, rightsReceipt(directory, context, baselines));
  assert.deepEqual(await verifyRightsPackage(directory, context), receipt);
  assert.notEqual(baselines.account.before, baselines.account.after);
  assert.notEqual(baselines.leads.before, baselines.leads.after);
  await assert.rejects(verifyRightsPackage(directory, { ...context, run: '7' }), /receipt mismatch/);
  await assert.rejects(verifyRightsPackage(directory, { ...context, attempt: '2' }));
  writeFileSync(join(directory, 'rights-runner.mjs'), 'export default null;');
  await assert.rejects(verifyRightsPackage(directory, context), /receipt mismatch/);
  writeFileSync(join(directory, 'leads-rights.sql'), 'SELECT 1;');
  await assert.rejects(verifyRightsPackage(directory, context), /SQL digest mismatch/);
  writeFileSync(join(directory, 'wrangler.toml'), '');
  await assert.rejects(verifyRightsPackage(directory, context), /Unexpected rights package files/);
});

test('the hosted guard rejects other fixture IDs, schema, ledger, ingress, providers and cross-environment bindings', t => {
  const { receipt } = bundle(t);
  assert.doesNotThrow(() => checkRightsPreflight(env, receipt, observed()));
  assert.doesNotThrow(() => checkRightsPreflight(env, receipt, observed('after'), 'after'));
  const wrongFixture = observed();
  wrongFixture.fixtures.leads.id = '18f13f55-ba7d-4323-ac39-0b67e5703d79';
  assert.throws(() => checkRightsPreflight(env, receipt, wrongFixture), /inventory or schema/);
  for (const change of [{ schema: baselines.account.after }, { ledger: '0'.repeat(64) }]) {
    const wrongSchema = observed();
    Object.assign(wrongSchema.fixtures.account, change);
    assert.throws(() => checkRightsPreflight(env, receipt, wrongSchema), /inventory or schema/);
  }
  const binding = observed('after');
  binding.topology['gp-reader-proof-leads'].bindings[0].databaseId = wrongFixture.fixtures.leads.id;
  assert.throws(() => checkRightsPreflight(env, receipt, binding, 'after'), /binding or ingress/);
  const extra = observed();
  extra.topology['gp-reader-proof-runner'].bindings.push({ binding: 'EMAIL', type: 'send_email' });
  assert.throws(() => checkRightsPreflight(env, receipt, extra), /binding or ingress/);
  const publicRoute = observed();
  publicRoute.topology['gp-reader-proof-leads'].workersDev = true;
  assert.throws(() => checkRightsPreflight(env, receipt, publicRoute), /binding or ingress/);
  const changedVersion = observed();
  changedVersion.versions = { ...historicalRightsVersions, 'gp-reader-proof-leads': 'unverified' };
  assert.throws(() => checkRightsPreflight(env, receipt, changedVersion), /rollback versions/);
  const extraConsumer = { ...observed(), otherFixtureBindings: ['pages:preview'] };
  assert.throws(() => checkRightsPreflight(env, receipt, extraConsumer), /Unexpected consumer/);
});

test('a retained PR artifact grants no hosted dispatch and the workflow uses the existing dry-run builder', t => {
  const { receipt } = bundle(t);
  for (const replacement of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_REF: 'refs/heads/staging' },
    { GITHUB_RUN_ATTEMPT: '2' }, { GITHUB_ACTOR_ID: '1' }, { GITHUB_SHA: 'b'.repeat(40) }]) {
    assert.throws(() => checkRightsPreflight({ ...env, ...replacement }, receipt, observed()), /preflight context/);
  }
  assert.throws(() => checkRightsPreflight({ ...env, STAGE_SCOPE: 'reader-withdrawal-proof' }, receipt, observed()), /dispatch scope/);
  const untrusted = observed();
  untrusted.build.event = 'pull_request';
  assert.throws(() => checkRightsPreflight(env, receipt, untrusted), /artifact or build provenance/);
  const workflow = readFileSync(new URL('../../../.github/workflows/isolated-account-rights-package.yml', import.meta.url), 'utf8');
  assert.match(workflow, /node tools\/deploy\/build-worker\.mjs leads/);
  assert.match(workflow, /contents: read/);
  assert.doesNotMatch(workflow, /workflow_dispatch|environment:|secrets\.|deploy-production|CLOUDFLARE/);
});

test('both package triggers cover the compiled input graph and require the local proof before retention', async () => {
  const require = createRequire(import.meta.url);
  const { parse } = createRequire(require.resolve('nx/package.json'))('yaml');
  const { build } = require(require.resolve('esbuild', { paths: [dirname(require.resolve('wrangler'))] }));
  const workflow = parse(readFileSync(new URL('../../../.github/workflows/isolated-account-rights-package.yml', import.meta.url), 'utf8'));
  const { metafile } = await build({
    entryPoints: ['services/leads/src/index.js', 'tools/deploy/build-worker.mjs',
      'tools/deploy/isolated-account-rights-runtime.mjs', 'tools/deploy/isolated-account-rights-local.mjs'],
    bundle: true, platform: 'node', format: 'esm', external: ['cloudflare:workers', './leads.mjs'],
    metafile: true, write: false, outdir: 'dist/rights-input-check',
  });
  assert.deepEqual(workflow.on.push.branches, ['main']);
  assert.deepEqual(workflow.on.pull_request.paths, workflow.on.push.paths);
  const selected = path => workflow.on.push.paths.some(pattern => matchesGlob(path, pattern));
  for (const path of [...Object.keys(metafile.inputs), ...sqlFiles.map(item => item.source),
    'services/leads/wrangler.toml', 'services/leads/deploy.json', 'pnpm-lock.yaml']) {
    assert.ok(selected(path), 'Missing package input ' + path);
  }
  assert.ok(!selected('apps/greenput/pm/cards/T940205.md'));
  const steps = workflow.jobs.package.steps;
  const verify = steps.findIndex(step => step.run === 'node tools/deploy/isolated-account-rights-package.mjs');
  const rehearse = steps.findIndex(step => step.run === 'node tools/deploy/isolated-account-rights-local.mjs');
  const retain = steps.findIndex(step => step.uses?.startsWith('actions/upload-artifact@'));
  assert.ok(verify >= 0 && verify < rehearse && rehearse < retain);
  assert.equal(steps[rehearse]['continue-on-error'], undefined);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
});

test('the historical fixture count query stays within D1 compound SQL limits', async t => {
  const tables = Object.keys(baselines.account.counts);
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  for (const table of tables) sqlite.exec(`CREATE TABLE "${table}" (id INTEGER)`);
  const populatedTable = tables.at(-1);
  sqlite.exec(`INSERT INTO "${populatedTable}" (id) VALUES (1), (2)`);

  const binding = {
    prepare(statement) {
      assert.doesNotMatch(statement, /UNION/i);
      return sqlite.prepare(statement);
    },
    async batch(statements) {
      assert.equal(statements.length, Math.ceil(tables.length / 16));
      return statements.map(statement => ({ results: statement.all() }));
    },
  };
  assert.ok(tables.length > 50);
  const expected = Object.fromEntries(tables.map(table => [table, 0]));
  expected[populatedTable] = 2;
  assert.deepEqual(await tableCounts(binding, tables), expected);
});
