import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { admission, autoContext, controlOnlyBase, releasePlan, runAutomatic } from '../auto-release.mjs';
import { serving } from '../release-receipt.mjs';

const source = 'a'.repeat(40), previous = 'b'.repeat(40), run = '123';
const context = { source, run, root: true }, repo = 'DuganLabs/public';
const build = { id: 123, head_sha: source, head_branch: 'main', event: 'push', run_attempt: 1,
  status: 'completed', conclusion: 'success', actor: { id: 23459839 }, head_repository: { full_name: repo },
  name: 'CI', path: '.github/workflows/ci.yml', head_commit: { message: 'private fixture text\nPM: example/T99' } };
const workflow = data => ({ action: 'completed', workflow: { path: build.path }, repository: { full_name: repo }, workflow_run: data });
const env = { GITHUB_REF: 'refs/heads/main', GITHUB_SHA: source, GITHUB_REPOSITORY: repo, GITHUB_EVENT_NAME: 'workflow_run' };
const entry = (name, id) => ({ name, id, size_in_bytes: 500, expired: false, expires_at: '2030-01-01T00:00:00Z',
  digest: 'sha256:' + String(id).repeat(64), workflow_run: build });
const stage = entry('public-stage-' + source, 1), dist = entry('dist-' + source, 2);
const proof = entry('tenant-product-review-' + source + '-1', 3);
const pool = (...artifacts) => ({ artifacts, total_count: artifacts.length });
const plan = (...artifacts) => releasePlan(context, pool(...artifacts));

test('exact snapshot is order independent, rejects stale, altered, incomplete and cross-target inventory', () => {
  const { fingerprint } = admission(plan(stage, dist, proof), 'ready');
  assert.equal(admission(plan(proof, dist, stage), 'production', fingerprint).fingerprint, fingerprint);
  for (const change of [{ id: 5 }, { digest: 'sha256:' + 'd'.repeat(64) }, { expired: true },
    { workflow_run: { ...build, id: 2 } }, { workflow_run: { ...build, head_sha: previous } }]) {
    assert.throws(() => admission(plan(stage, dist, { ...proof, ...change }), 'production', fingerprint));
  }
  assert.throws(() => admission(plan(stage), 'production', fingerprint));
  const direct = plan(dist, proof);
  assert.deepEqual(Object.keys(direct.targets), ['gp-tenant-site']);
  assert.equal(admission(direct, 'production', admission(direct, 'ready').fingerprint).production, true);
  assert.throws(() => admission(plan(stage, dist, proof), 'staging', fingerprint), /scope/);
  assert.throws(() => plan(stage, proof), /matching archive/);
  assert.throws(() => plan(stage, dist, proof, proof), /ambiguous/);
  assert.throws(() => plan(entry('worker-bundle', 4)), /scope/);
  assert.throws(() => releasePlan(context, { ...pool(stage), total_count: 2 }), /Incomplete/);
  assert.equal(admission(plan(stage), 'ready').production, false);
  assert.equal(admission(plan(dist), 'ready').production, false);
  assert.equal(admission(plan(stage, dist, proof, entry('t4bs-review-' + source + '-1', 4)), 'ready').production, false);
  const gp = releasePlan({ ...context, root: false }, pool(entry('worker-bundle', 1), entry('platform-dist', 2), entry('marketing-worker-bundle', 3)));
  assert.equal(admission(gp, 'ready').production, true);
  assert.equal(gp.targets['greenput-marketing'].status, 'retained');
  assert.throws(() => autoContext(env, workflow({ ...build, head_branch: 'other' })));
});

test('a proven control-only main update retains artifacts without selecting products or clearing a hold', async () => {
  const files = ['.github/workflows/promote.yml', 'tools/deploy/auto-release.mjs', 'tools/ci/platform-cache-proof.mjs',
    '.github/workflows/greenput.yml', '.nxignore', 'apps/basenative-framework/project.json',
    'apps/greenput-platform/workspace/scripts/ci/e2e-scope.mjs', 'apps/greenput-platform/workspace/scripts/ci/e2e-scope.test.mjs',
    'tools/deploy/pool-schema.mjs', 'tools/deploy/production-schema.mjs',
    'tools/deploy/promote-worker.mjs', 'tools/deploy/verify-greenput-tenant.mjs',
    'tools/deploy/marketing-assets.mjs', 'tools/deploy/verify-marketing.mjs',
    'tools/deploy/test/release-archive-stage.py', 'standards/ci.md', 'apps/greenput-platform/workspace/README.md',
    'libs/greenput/test/badge.test.mjs', '.codex/environments/environment.toml', 'services/leads/test/_d1.mjs',
    'services/tenant-site/README.md', 'services/tenant-site/test/local-replica-browser.mjs',
    ...['cli', 'offline', 'rows', 'server'].map(name => 'services/tenant-site/test/local/' + name + '.mjs')];
  const update = { before: previous, after: source, actor: build.actor, ref: 'refs/heads/main', activity_type: 'pr_merge' };
  const history = names => args => {
    if (args[0] === 'rev-parse') {
      assert.deepEqual(args, ['rev-parse', source, source + '^1']);
      return source + '\n' + previous + '\n';
    }
    assert.deepEqual(args, ['diff', '--name-only', '--no-renames', '-z', previous, source]);
    return names.join('\0') + '\0';
  };
  const base = await controlOnlyBase(source, history(files), async () => [update]);
  assert.equal(base, previous);
  for (const [ctx, retained] of [
    [context, pool(dist, entry('t4bs-review-' + source + '-1', 4))],
    [context, pool(dist, proof)],
    [{ ...context, root: false }, pool(entry('worker-bundle', 1), entry('platform-dist', 2))],
  ]) {
    const plan = releasePlan(ctx, retained, base);
    const normal = releasePlan(ctx, retained);
    assert.deepEqual(plan.artifacts, normal.artifacts);
    assert.deepEqual(plan.targets, {});
    assert.ok(Object.keys(normal.targets).length);
    const ready = admission(plan, 'ready');
    assert.equal(ready.production, false);
    assert.throws(() => admission(plan, 'production', ready.fingerprint), /scope/);
    assert.throws(() => admission(normal, 'production', ready.fingerprint), /digest/);
  }
  assert.throws(() => releasePlan(context, pool(proof), base), /matching archive/);
  assert.throws(() => releasePlan(context, pool(dist, dist), base), /ambiguous/);
  for (const file of ['services/tenant-site/src/index.js', 'services/tenant-site/test/local/unreviewed.mjs',
    'nx.json', 'apps/basenative-framework/workspace/package.json', 'apps/greenput-platform/workspace/scripts/ci/e2e-scope-extra.mjs',
    'services/tenant-site/project.json', 'services/leads/src/index.js', 'apps/t4bs/private/src/index.js', 'libs/basenative/src/picker.js', 'tools/deploy/build-worker.mjs',
    'apps/greenput-platform/workspace/apps/api/src/routes/payments.ts', 'services/leads/migrations/001.sql']) {
    assert.equal(await controlOnlyBase(source, history([...files, file]), async () => [update]), undefined);
  }
  for (const activity of [[], [update, update], [{ ...update, before: 'f'.repeat(40) }], [{ ...update, actor: { id: 1 } }],
    [{ ...update, activity_type: 'force_push' }], [{ ...update, ref: 'refs/heads/other' }]]) {
    assert.equal(await controlOnlyBase(source, history(files), async () => activity), undefined);
  }
  assert.equal(await controlOnlyBase(source, history(files), async () => { throw Error('unavailable'); }), undefined);
});

// Exercise the actual job entry point. Only two read-only synthetic GitHub
// responses exist. Any provider call, unexpected URL or mutation fails.
function execute(t, artifacts, { event = build, main = source, mode = 'ready', expected } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'release-fixture-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const io = { GITHUB_EVENT_PATH: join(dir, 'event.json'), GITHUB_OUTPUT: join(dir, 'outputs'),
    GITHUB_STEP_SUMMARY: join(dir, 'summary'), RUNNER_TEMP: dir };
  writeFileSync(io.GITHUB_EVENT_PATH, JSON.stringify(workflow(event)));
  writeFileSync(io.GITHUB_OUTPUT, '');
  const api = 'https://api.github.com/repos/' + repo + '/';
  const responses = { [api + 'actions/runs/123/artifacts?per_page=100']: pool(...artifacts),
    [api + 'git/ref/heads/main']: { object: { sha: main } } };
  const mock = 'const routes=' + JSON.stringify(responses) + '; globalThis.fetch=async (url,options)=>{' +
    'if (options.method || !routes[url]) throw Error("unexpected request"); return Response.json(routes[url])}';
  const child = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock),
    fileURLToPath(new URL('../auto-release.mjs', import.meta.url)), mode], {
    env: { ...env, ...io, GITHUB_RUN_ID: '789', GITHUB_RUN_ATTEMPT: '1', GH_TOKEN: 'fixture-only', RELEASE_FINGERPRINT: expected },
    encoding: 'utf8', timeout: 10000,
  });
  assert.ifError(child.error);
  const json = readFileSync(join(dir, 'release.json'), 'utf8');
  assert.doesNotMatch(json, /private fixture text|fixture-only/);
  return { code: child.status, receipt: JSON.parse(json), summary: readFileSync(io.GITHUB_STEP_SUMMARY, 'utf8'),
    outputs: readFileSync(io.GITHUB_OUTPUT, 'utf8') };
}

test('real queue entry point distinguishes no-op, manual hold, pending approval and failed or stale source', t => {
  assert.equal(execute(t, []).receipt.status, 'no-op');
  const held = execute(t, [dist]);
  assert.equal(held.code, 1);
  assert.match(held.summary, /HELD/);
  const ready = execute(t, [dist, proof]);
  assert.equal(ready.code, 0);
  assert.equal(ready.receipt.status, 'queued');
  assert.match(ready.summary, /environment approval/);
  assert.match(ready.summary, /gp-tenant-site.*queued.*Queue admission.*Smoke checks not run/);
  assert.match(ready.summary, /actions\/runs\/123\/artifacts\/2/);
  assert.match(ready.summary, /Open the auto-promote job/);
  assert.equal(ready.receipt.targets['gp-tenant-site'].version, undefined);
  assert.equal(ready.receipt.artifacts[dist.name].id, 2);
  assert.deepEqual(ready.receipt.cards, [{ app: 'example', id: 'T99' }]);
  assert.match(ready.receipt.closure, /pending/);
  assert.equal(ready.outputs, execute(t, [proof, dist]).outputs);
  for (const options of [{ main: previous }, { event: { ...build, conclusion: 'failure' } },
    { event: { ...build, head_branch: 'other' } }, { mode: 'production', expected: '0'.repeat(64) }]) {
    const result = execute(t, [stage, dist, proof], options);
    assert.equal(result.code, 1);
    assert.match(result.summary, /FAILED/);
    assert.equal(result.outputs, '');
  }
  const refused = execute(t, [stage, dist, proof], { mode: 'production', expected: '0'.repeat(64) });
  assert.match(refused.summary, /gp-tenant-site.*not attempted/);
  assert.equal(refused.receipt.artifacts[dist.name].sha256, '2'.repeat(64));
});

test('cumulative input hold is visible, eligible promotion records proof and replay never reactivates', async () => {
  const target = 'gp-tenant-site', version = '01234567-1234-1234-1234-123456789012';
  const deployment = '01234567-1234-1234-1234-123456789013';
  const held = ['libs/basenative/project.json', 'libs/greenput/package.json', 'libs/greenput/project.json', 'libs/greenput/src/provider-connections.js'];
  const safe = 'services/tenant-site/src/layout.js';
  let active = previous, activations = 0;
  const attempt = async (files, current = async () => true) => {
    const evidence = {};
    await runAutomatic({ context, mode: 'production', evidence, current,
      pin: async () => ({ previous: active === source ? version : 'previous', source: active }),
      changes: async from => { assert.equal(from, previous); return files; },
      artifact: async () => dist.digest.slice(7),
      release: async () => { activations++; active = source; return serving({ version, deployment }); } });
    return evidence[target];
  };
  const stop = await attempt([safe, ...held, 'docs/provider-connections.md']);
  assert.equal(stop.status, 'held');
  assert.deepEqual(stop.inputs, held);
  assert.deepEqual(stop.categories, ['operational', 'sensitive']);
  assert.match(stop.reason, /release review/);
  assert.match(stop.next, /owner approval/);
  let checks = 0;
  assert.equal((await attempt([safe], async () => ++checks === 1)).status, 'held');
  assert.equal(activations, 0);
  assert.throws(() => serving({ version }), /identity/);
  const missing = {};
  await assert.rejects(runAutomatic({ context, mode: 'production', evidence: missing,
    current: async () => true, pin: async () => ({ source: previous }),
    changes: async () => [safe], artifact: async () => dist.digest.slice(7),
    release: async () => undefined }), /Missing serving verification/);
  assert.equal(missing[target].status, 'failed');
  assert.equal(missing[target].smoke, 'unconfirmed');
  assert.match(missing[target].next, /rollback/);
  const success = await attempt([safe]);
  assert.equal(success.version, version);
  assert.equal(success.deployment, deployment);
  assert.equal(success.smoke, 'passed');
  assert.equal((await attempt([safe])).status, 'unchanged');
  assert.equal(activations, 1);
});
