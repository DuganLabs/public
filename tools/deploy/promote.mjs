import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { prepare } from '../../apps/t4bs/private/tests/pages-review.mjs';
import { checkProject, verifyPublic } from './verify-pages.mjs';
import { verifyTenantSites } from './verify-tenant-sites.mjs';
import { inspectMarketingPredecessor, inspectTenantWorker, promoteWorker, verifyLeadsBoundary } from './promote-worker.mjs';
import { publicChecks } from './public-check.mjs';
import { autoContext, automaticMainSafety } from './auto-release.mjs';
import { publish, receipt, serving } from './release-receipt.mjs';
import { stagePublicPreview } from './stage-public-preview.mjs';
import { historicalMarketingSource, marketingRelease, marketingReleaseFromServing, marketingPublicChecks, verifyMarketingModule } from './verify-marketing.mjs';
import { assertTenantSource, tenantIconChecks } from './verify-greenput-tenant.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const { TARGET: project, SOURCE: source, PREVIOUS: previous, RUN_ID, ARCHIVE, RUNNER_TEMP,
  TREE, SHARED, GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_REPOSITORY, GITHUB_SHA } = process.env;
const automatic = GITHUB_EVENT_NAME === 'workflow_run';
const publicStage = project === 'gp-tenant-site-staging';
const leads = project === 'dl-leads';
const tenant = project === 'greenput-tenant';
const root = join(RUNNER_TEMP, 'promotion');
const file = path => readFileSync(join(root, path));

async function checkShared() {
  // Both pins come from the independent production release receipt.
  const [id, digest] = (SHARED || '').split('/');
  assert.match(id || '', /^[a-f0-9-]{36}$/);
  assert.match(digest || '', /^[a-f0-9]{64}$/);
  assert.equal(sha(file('shared/index.js')), digest, 'Shared Worker requires independent reconciliation');
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + process.env.CLOUDFLARE_ACCOUNT_ID;
  const result = await fetch(base + '/workers/scripts/gp-tenant-site/deployments', {
    headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN },
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  const active = (await result.json()).result?.deployments?.[0]?.versions;
  assert.ok(active?.length === 1 && active[0].version_id === id && active[0].percentage === 100,
    'The shared Worker has changed');
  return digest;
}

async function beforeActivate() {
  if (!automatic && project !== 'greenput-marketing' && !publicStage && !leads && !tenant) return;
  const r = await fetch('https://api.github.com/repos/DuganLabs/public/git/ref/heads/main', {
    headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  assert.ok(r.ok && (await r.json()).object?.sha === GITHUB_SHA, 'Main advanced before activation');
  if (automatic && source !== GITHUB_SHA) {
    assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), GITHUB_SHA);
    assert.ok(automaticMainSafety({ target: project, source, main: GITHUB_SHA }), 'Release inputs changed before activation');
  }
}

async function releasePages() {
  const game = project === 't4bs';
  let cwd = root;
  if (game) {
    const evidence = JSON.parse(file('receipt/review.json'));
    const liveTenant = evidence.plan.scope === 'reconcile' ? await checkShared() : undefined;
    const expected = {
      commit: source, run: RUN_ID + '-1', archive: ARCHIVE, tree: TREE, liveTenant,
      config: sha(readFileSync('apps/t4bs/private/wrangler.toml')),
      manifest: sha(readFileSync('apps/t4bs/private/deploy.json')),
    };
    cwd = join(root, 'validated');
    console.log(prepare({ root: process.cwd(), evidence, expected,
      archive: join(root, 'build.zip'), extracted: root, output: cwd }));
  }
  const verify = automatic ? () => verifyPublic(project) : publicChecks(project, source, () => verifyPublic(project));
  await verify('pre', previous);
  await checkProject(project, previous, source);
  await beforeActivate();
  const cli = resolve('node_modules/wrangler/bin/wrangler.js');
  execFileSync(process.execPath, [cli, 'pages', 'deploy', 'dist', '--project-name', project,
    '--branch', 'main', '--commit-hash', source, '--no-bundle'], {
    cwd, stdio: 'inherit', timeout: 240000,
    env: { ...process.env, GH_TOKEN: undefined, WRANGLER_SEND_METRICS: 'false' },
  });
  let active;
  for (let i = 0; i < 8; i++) {
    await delay(4000);
    try {
      active = await checkProject(project, previous, source, true);
      await verify('post', active);
      assert.equal(await checkProject(project, previous, source, true), active, 'Pages deployment changed');
      return { deployment: active };
    } catch (err) {
      if (i === 7) {
        if (automatic && !game && active) {
          // The prior Pages deployment is retained. Never roll back another
          // deployment or a project whose configuration no longer matches.
          assert.equal(await checkProject(project, previous, source, true), active, 'Pages deployment changed');
          const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
          const rollback = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + '/pages/projects/' + project + '/deployments/' + previous + '/rollback', {
            method: 'POST', headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(20000),
          });
          assert.ok(rollback.ok && (await rollback.json()).success === true, 'Pages rollback failed');
          await checkProject(project, previous, source);
          await verifyPublic(project);
          throw new Error('Pages postcheck failed; previous deployment restored and verified');
        }
        throw err;
      }
    }
  }
}

async function verifyApi() {
  const res = await fetch('https://api.greenput.com/api/health',
    { redirect: 'error', signal: AbortSignal.timeout(10000) });
  const health = (await res.json()).data;
  assert.ok(res.ok && health?.status === 'ok' && health.db === 'ok', 'API health check failed');
}

async function promote() {
  assert.ok(GITHUB_REF === 'refs/heads/main' && GITHUB_REPOSITORY === 'DuganLabs/public', 'Expected trusted main release');
  const connection = process.env.SITE_SCHEMA_RUN ? (await import('./site-connections.mjs')).siteConnection : null;
  const siteBinding = connection ? await connection(process.env) : undefined;
  const activation = process.env.ENABLE_HIPOWER_RECEIPTS ?? 'false';
  assert.ok(activation === 'false' || (activation === 'true' && leads && !automatic), 'Invalid HiPower receipt activation');
  if (automatic) {
    const context = autoContext(process.env);
    assert.equal(context.source, source);
    assert.equal(context.run, RUN_ID);
    assert.ok(context.root ? project === 'gp-tenant-site' : ['greenput-api','greenput-app'].includes(project), 'Unexpected automatic target');
  } else {
    assert.equal(GITHUB_EVENT_NAME, 'workflow_dispatch', 'Expected manual main release');
    if (publicStage || leads || tenant) {
      assert.equal(process.env.GITHUB_ACTOR_ID, '23459839', 'Expected owner dispatch');
      assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1', 'Expected first-attempt dispatch');
      if (tenant) assertTenantSource(source, GITHUB_SHA);
      else assert.equal(source, GITHUB_SHA, 'Expected current retained source');
    }
  }
  assert.match(source, /^[0-9a-f]{40}$/);
  if (!tenant || previous !== 'inspect') assert.match(previous, /^[0-9a-f-]{36}$/);
  assert.equal(sha(file('build.zip')), ARCHIVE);
  console.log({ project, source, previous, archive: ARCHIVE });
  if (['t4bs', 'greenput-app'].includes(project)) return releasePages();
  const bytes = file('dist/index.js');
  if (leads || tenant) {
    assert.ok(!automatic && !TREE && !SHARED && /^[1-9][0-9]*$/.test(RUN_ID), 'Invalid Worker release scope');
    const sha256 = sha(bytes);
    assert.deepEqual(JSON.parse(file(tenant ? 'tenant-module.json' : 'leads-module.json')), { target: project, source, run: RUN_ID, archive: ARCHIVE, sha256 });
    await beforeActivate();
    if (tenant && previous === 'inspect') return { inspection: await inspectTenantWorker() };
    return promoteWorker({ project, source, previous, bytes, sha256, beforeActivate,
      verify: tenant ? tenantIconChecks() : () => verifyLeadsBoundary() });
  }
  if (publicStage) {
    return stagePublicPreview({ previous, source, bytes, requireRestorable: true,
      account: process.env.CLOUDFLARE_ACCOUNT_ID, token: process.env.CLOUDFLARE_API_TOKEN, beforeActivate });
  }
  if (project === 'greenput-marketing') {
    assert.equal(process.env.GITHUB_ACTOR_ID, '23459839', 'Expected owner marketing dispatch');
    const receipt = JSON.parse(file('marketing-module.json'));
    const sha256 = verifyMarketingModule({ receipt, source, run: RUN_ID, archive: ARCHIVE, bytes });
    await beforeActivate();
    const { before, after, files, brand } = historicalMarketingSource(source)
      ? marketingRelease(source, GITHUB_SHA, previous)
      : marketingReleaseFromServing(source, GITHUB_SHA, await inspectMarketingPredecessor(previous));
    console.log('Marketing Worker SHA-256', sha256);
    const result = await promoteWorker({ project, source, previous, bytes, sha256, beforeActivate,
      marketingFiles: files, verify: marketingPublicChecks(after, fetch, before, brand) });
    if (files) result.assetManifestSha256 = sha(JSON.stringify(after.map(({ path, size, sha256 }) => [path, size, sha256])));
    return result;
  }
  const sha256 = sha(bytes);
  console.log('Worker SHA-256', sha256);
  return promoteWorker({ project, source, previous, bytes, sha256, siteBinding,
    beforeActivate: connection ? async () => assert.deepEqual(await connection(process.env),siteBinding) : beforeActivate,
    verify: project === 'greenput-api' ? verifyApi : automatic
      ? phase => verifyTenantSites({ includeLegal: phase === 'post', waitlist: phase === 'post' })
      : publicChecks(project, source, phase => verifyTenantSites({ includeLegal: phase === 'post', waitlist: phase === 'post' })) });
}

async function main() {
  const message = !automatic && source === GITHUB_SHA ? execFileSync('git', ['log', '-1', '--format=%B'], { encoding: 'utf8' }) : '';
  const result = await promote();
  if (result.inspection) {
    const record = receipt(process.env, { source, run: RUN_ID }, 'inspection');
    const reason = 'Read-only serving check. No upload or activation.';
    const status = 'inspected';
    publish({ ...record, status, reason, targets: { [project]: { status, reason, ...result.inspection } } });
    console.log('Serving Worker before release', result.inspection);
    return;
  }
  const proof = serving(result);
  if (result.version) proof.moduleSha256 = sha(file('dist/index.js'));
  if (result.assetManifestSha256) proof.assetManifestSha256 = result.assetManifestSha256;
  if (result.siteService) proof.siteService = result.siteService;
  if (result.hipowerReceiptsEnabled) proof.hipowerReceiptsEnabled = true;
  if (automatic) {
    writeFileSync(join(RUNNER_TEMP, 'serving.json'), JSON.stringify(proof), { flag: 'wx' });
  } else {
    const record = receipt(process.env, { source, run: RUN_ID }, publicStage ? 'staging' : 'production', message);
    publish({ ...record, status: proof.status, reason: proof.reason,
      targets: { [project]: { previous, archive: ARCHIVE, ...proof } } });
  }
  console.log(result);
}

if (import.meta.main) await main();
