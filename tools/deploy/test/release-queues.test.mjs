import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Parse with the workspace's locked Nx dependency. No workflow expressions
// or shell commands from the file are executed by these tests.
const load = createRequire(import.meta.url);
const { parse } = createRequire(load.resolve('nx/package.json'))('yaml');
const workflow = name => parse(readFileSync(new URL('../../../.github/workflows/' + name + '.yml', import.meta.url), 'utf8'));
const root = workflow('ci');
const gp = workflow('greenput');
const release = workflow('promote');

test('a pending main build cannot be displaced by a completion event or by the next push', () => {
  // Regression: CI #718 queued while #721 ran. A completion event, even a
  // skipped one, used to occupy the same workflow-level pending slot.
  assert.equal(release.concurrency, undefined);
  const key = "github.event_name == 'pull_request' && github.ref || github.run_id";
  assert.equal(root.concurrency.group, 'ci-${{ ' + key + ' }}');
  assert.equal(gp.concurrency.group,
    "${{ github.event_name == 'workflow_dispatch' && inputs.release_target != 'check-only' && 'deploy-production-greenput' || format('greenput-ci-{0}', " + key + ") }}");
  // Legacy manual releases share the automatic queue without displacing waiting jobs.
  assert.equal(gp.concurrency.queue, "${{ github.event_name == 'pull_request' && 'single' || 'max' }}");
  for (const checks of [root, gp]) {
    assert.equal(checks.concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}");
    for (const job of Object.values(checks.jobs)) {
      if (job.concurrency) assert.ok(job.environment, 'verification cannot hold a deploy lock');
    }
  }
});

test('manual and automatic releases share the same target locks across workflows', () => {
  const lock = (job, group, environment) => {
    assert.equal(job.environment, environment);
    assert.deepEqual(job.concurrency, { group, queue: 'max' });
  };
  lock(root.jobs['deploy-staging'], 'deploy-staging-${{ matrix.app }}', 'staging');
  lock(release.jobs['auto-stage'], 'deploy-staging-tenant-site-worker', 'staging');
  lock(root.jobs['deploy-production'],
    "deploy-production-${{ matrix.app == 't4bs-game' && 'tenant-site-worker' || matrix.app }}", 'production');
  lock(release.jobs.promote,
    "deploy-production-${{ (inputs.target == 't4bs' || inputs.target == 'gp-tenant-site') && 'tenant-site-worker' || 'greenput' }}", 'production');
  lock(release.jobs['auto-promote'],
    "deploy-production-${{ github.event.workflow_run.name == 'CI' && 'tenant-site-worker' || 'greenput' }}", 'production');
  assert.deepEqual(release.on.workflow_dispatch.inputs.target.options.sort(),
    ['gp-tenant-site', 'greenput-api', 'greenput-app', 'greenput-marketing', 't4bs']);
  assert.match(release.jobs.promote.if, /github.event_name == 'workflow_dispatch'/);
  assert.match(release.jobs.promote.steps[0].with['fetch-depth'], /inputs.target == 'greenput-marketing' && '0'/);
  assert.deepEqual(gp.jobs['deploy-pages'].needs, ['deploy-worker']);
  for (const job of [release.jobs['auto-stage'], release.jobs['auto-promote']]) {
    assert.match(job.if, /workflow_run\.conclusion == 'success'/);
    assert.match(job.if, /workflow_run\.head_sha == github\.sha/);
    assert.match(job.if, /workflow_run\.run_attempt == 1/);
  }
});
