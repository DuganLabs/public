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

test('HiPower receipt activation is an explicit manual production Leads option only', () => {
  const option = release.on.workflow_dispatch.inputs.enable_hipower_receipts;
  assert.equal(option.type, 'boolean');
  assert.equal(option.default, false);
  const { promote, ...automatic } = release.jobs;
  assert.match(promote.if, /\(!inputs.enable_hipower_receipts \|\| inputs.target == 'dl-leads'\)/);
  const step = promote.steps.find(step => step.run === 'node tools/deploy/promote.mjs');
  assert.equal(step.env.ENABLE_HIPOWER_RECEIPTS, "${{ inputs.enable_hipower_receipts && 'true' || 'false' }}");
  assert.doesNotMatch(JSON.stringify(automatic), /hipower_receipts/i);
  const config = readFileSync(new URL('../../../services/leads/wrangler.toml', import.meta.url), 'utf8');
  assert.doesNotMatch(config, /^\s*HIPOWER_RECEIPTS_ENABLED\s*=/m);
  const deploy = readFileSync(new URL('../deploy.sh', import.meta.url), 'utf8');
  assert.equal(deploy.match(/--keep-vars/g)?.length, 1);
  assert.ok(deploy.includes([
    '  if [[ "$app" == "leads" && "$stage" == "production" && "$config" == "services/leads/wrangler.toml" && -z "$env_name" ]]; then',
    '    args+=(--keep-vars)',
    '  fi',
  ].join('\n')));
  assert.doesNotMatch(deploy, /HIPOWER_RECEIPTS_ENABLED/);
});

test('verified main queue admits eligible production directly without deploying staging', () => {
  const { ready, promote, 'auto-stage': stage, 'auto-promote': production } = release.jobs;
  assert.deepEqual(release.permissions, { contents: 'read', actions: 'read' });
  assert.equal(ready.environment, undefined);
  assert.doesNotMatch(JSON.stringify(ready), /secrets\.|CLOUDFLARE/);
  assert.equal(ready.steps[0].with.ref, '${{ github.sha }}');
  assert.equal(stage, undefined);
  assert.equal(production.needs, 'ready');
  assert.match(production.if, /needs.ready.outputs.production == 'true'/);
  assert.doesNotMatch(JSON.stringify([ready, production]), /staging|auto-stage/);
  assert.match(production.if, /needs.ready.result == 'success' && !cancelled\(\)/);
  assert.equal(production.steps.find(step => step.run === 'node tools/deploy/auto-release.mjs production').env.RELEASE_FINGERPRINT, '${{ needs.ready.outputs.fingerprint }}');
  for (const job of [ready, promote, production]) {
    const upload = job.steps.at(-1);
    assert.equal(upload.if, 'always()');
    assert.equal(upload.with.path, '${{ runner.temp }}/release.json');
    assert.match(upload.with.name, /github.job.*github.run_id.*github.run_attempt/);
  }
});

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

test('the required jobs retry only the pinned affected-SHA lookup and fail on a second error', () => {
  for (const job of [root.jobs.verify, root.jobs.e2e]) {
    const steps = job.steps;
    const lookups = steps.filter(step => step.uses?.startsWith('nrwl/nx-set-shas@'));
    assert.equal(lookups.length, 2);
    const [first, retry] = lookups;
    assert.equal(first.id, 'nx_shas');
    assert.equal(first['continue-on-error'], true);
    assert.equal(retry.if, "steps.nx_shas.outcome == 'failure'");
    assert.equal(retry['continue-on-error'], undefined);
    assert.equal(retry.uses, first.uses);
    assert.equal(steps.indexOf(retry), steps.indexOf(first) + 1);
    assert.ok(steps.slice(steps.indexOf(retry) + 1).some(step => step.run?.includes('nx affected')));
  }
});

test('manual and automatic releases share the same target locks across workflows', () => {
  const lock = (job, group, environment) => {
    assert.equal(job.environment, environment);
    assert.deepEqual(job.concurrency, { group, queue: 'max' });
  };
  lock(root.jobs['deploy-staging'], 'deploy-staging-${{ matrix.app }}', 'staging');
  assert.match(root.jobs['deploy-staging'].if, /github.event_name == 'workflow_dispatch'/);
  lock(root.jobs['deploy-production'],
    "deploy-production-${{ matrix.app == 't4bs-game' && 'tenant-site-worker' || matrix.app }}", 'production');
  lock(release.jobs.promote,
    "${{ inputs.target == 'dl-leads' && 'deploy-production-leads' || inputs.target == 'gp-tenant-site-staging' && 'deploy-staging-tenant-site-worker' || ((inputs.target == 't4bs' || inputs.target == 'gp-tenant-site') && 'deploy-production-tenant-site-worker' || 'deploy-production-greenput') }}",
    "${{ inputs.target == 'gp-tenant-site-staging' && 'staging' || 'production' }}");
  lock(release.jobs['auto-promote'],
    "deploy-production-${{ github.event.workflow_run.name == 'CI' && 'tenant-site-worker' || 'greenput' }}", 'production');
  assert.deepEqual(release.on.workflow_dispatch.inputs.target.options.sort(),
    ['dl-leads', 'gp-tenant-site', 'gp-tenant-site-staging', 'greenput-api', 'greenput-app', 'greenput-marketing', 'greenput-tenant', 't4bs']);
  assert.match(release.jobs.promote.if, /inputs.target != 'dl-leads' \|\| \(github.run_attempt == 1 && inputs.source == github.sha\)/);
  assert.doesNotMatch(JSON.stringify(release.jobs['auto-promote']), /dl-leads/);
  assert.match(release.jobs.promote.if, /github.event_name == 'workflow_dispatch'/);
  assert.match(release.jobs.promote.if, /github.ref == 'refs\/heads\/main'/);
  assert.match(release.jobs.promote.if, /github.actor_id == '23459839'/);
  assert.match(release.jobs.promote.if, /inputs.target != 'gp-tenant-site-staging' \|\| \(github.run_attempt == 1 && inputs.source == github.sha\)/);
  assert.match(release.jobs.promote.steps[0].with['fetch-depth'], /\(inputs.site_schema_run \|\| inputs.target == 'greenput-marketing' \|\| inputs.target == 'greenput-tenant'\) && '0'/);
  assert.match(release.jobs.promote.if, /inputs.target != 'greenput-tenant' \|\| github.run_attempt == 1/);
  assert.doesNotMatch(JSON.stringify(release.jobs['auto-promote']), /greenput-tenant|SITE_SCHEMA_RUN/);
  assert.match(release.jobs.promote.if,/!inputs.site_schema_run \|\| \(\(inputs.target == 'greenput-api' \|\| inputs.target == 'gp-tenant-site'\) && github.run_attempt == 1\)/);
  const archive = release.jobs.promote.steps.find(step => step.id === 'archive');
  assert.match(archive.run, /release_archive.py/);
  assert.deepEqual(Object.keys(archive.env), ['GH_TOKEN']);
  assert.deepEqual(gp.jobs['deploy-pages'].needs, ['deploy-worker']);
  const job = release.jobs['auto-promote'];
  assert.match(job.if, /workflow_run\.conclusion == 'success'/);
  assert.ok(job.if.includes("(github.event.workflow_run.head_sha == github.sha || github.event.workflow_run.name == 'GreenPut (apps/greenput-platform)')"));
  for (const phase of [release.jobs.ready, job]) {
    assert.equal(phase.steps[0].with.ref, '${{ github.sha }}');
  }
  assert.match(release.jobs.ready.steps[0].with['fetch-depth'], /head_sha == github\.sha && 2 \|\| '0'/);
  assert.equal(job.steps[0].with['fetch-depth'], 0);
  assert.match(job.if, /workflow_run\.run_attempt == 1/);
  assert.match(job.if, /workflow_run\.actor\.id == 23459839/);
});
