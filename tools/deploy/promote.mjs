import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { prepare } from '../../apps/t4bs/private/tests/pages-review.mjs';
import { checkProject, verifyPublic } from './verify-pages.mjs';
import { verifyTenantSites } from './verify-tenant-sites.mjs';
import { promoteWorker } from './promote-worker.mjs';
import { publicChecks } from './public-check.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const { TARGET: project, SOURCE: source, PREVIOUS: previous, RUN_ID, ARCHIVE, RUNNER_TEMP,
  TREE, SHARED, GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_REPOSITORY } = process.env;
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
  const verify = publicChecks(project, source, () => verifyPublic(project));
  await verify('pre', previous);
  await checkProject(project, previous, source);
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
      if (i === 7) throw err;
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
  assert.ok(GITHUB_EVENT_NAME === 'workflow_dispatch' && GITHUB_REF === 'refs/heads/main' &&
    GITHUB_REPOSITORY === 'DuganLabs/public', 'Expected manual main release');
  assert.match(source, /^[0-9a-f]{40}$/);
  assert.match(previous, /^[0-9a-f-]{36}$/);
  assert.equal(sha(file('build.zip')), ARCHIVE);
  console.log({ project, source, previous, archive: ARCHIVE });
  if (['t4bs', 'greenput-app'].includes(project)) return releasePages();
  const bytes = file('dist/index.js');
  const sha256 = sha(bytes);
  console.log('Worker SHA-256', sha256);
  return promoteWorker({ project, source, previous, bytes, sha256,
    verify: project === 'greenput-api' ? verifyApi : publicChecks(project, source,
      phase => verifyTenantSites({ includeLegal: phase === 'post', waitlist: phase === 'post' })) });
}

if (import.meta.main) console.log(await promote());
