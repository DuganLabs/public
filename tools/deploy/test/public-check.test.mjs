import test from 'node:test';
import assert from 'node:assert/strict';
import { receipt } from '../external-proof.mjs';
import { publicChecks, matches, denied } from '../public-check.mjs';
import { verifyTenantSites } from '../verify-tenant-sites.mjs';

const source = 'a'.repeat(40);
const version = '11111111-2222-3333-4444-555555555555';
const run = '712345';
const head = 'b'.repeat(40);
const begin = Date.parse('2026-01-01T00:00:00Z');
const digest = receipt({ project: 't4bs', run, phase: 'post', version, source });
const record = {
  repository: { full_name: 'DuganLabs/public' }, path: '.github/workflows/public-proof.yml',
  head_branch: 'main', head_sha: head, actor: { id: 23459839 }, triggering_actor: { id: 23459839 },
  event: 'workflow_dispatch', run_attempt: 1, status: 'completed', conclusion: 'success',
  created_at: new Date(begin).toISOString(), display_title: 'Verified public routes ' + digest, id: 15,
};
const check = async () => { throw Error('Pages public check failed for private.t4bs.com/login (HTTP 403)'); };
const opts = { run, head, now: () => begin, list: async () => [record], pause: async () => {} };

test('requires independent successful dispatch on this workflow, repository, revision, owner and phase', () => {
  assert.ok(matches(record, digest, head, begin));
  for (const change of [{ repository: {} }, { actor: {} }, { triggering_actor: {} }, { run_attempt: 2 },
    { path: 'other.yml' }, { head_branch: 'other' }, { head_sha: source }, { event: 'push' }, { status: 'queued' },
    { conclusion: 'failure' }, { display_title: 'untrusted' }, { created_at: new Date(begin - 1000).toISOString() }]) {
    assert.equal(matches({ ...record, ...change }, digest, head, begin), false);
  }
});

test('a runner denial needs the corresponding receipt and there is only one wait per phase', async () => {
  let calls = 0;
  const verify = publicChecks('t4bs', source, check, { ...opts, list: async () => { calls++; return [record]; } });
  await assert.rejects(verify('pre', version), /403/);
  assert.equal(calls, 24);
  await assert.rejects(verify('pre', version), /403/);
  assert.equal(calls, 24);
  assert.equal(await verify('post', version), true);
  assert.equal(calls, 25);
});

test('an arbitrary error, outage or mixed failure cannot use independent receipts', async () => {
  let calls = 0;
  const options = { ...opts, list: async () => { calls++; return [record]; } };
  for (const project of ['greenput-app', 'gp-tenant-site']) {
    await assert.rejects(publicChecks(project, source, check, options)('post', version));
  }
  assert.equal(calls, 0);
  for (const status of [403, 502]) {
    const error = await verifyTenantSites({ retryMs: 0, fetchImpl: async url =>
      new Response(null, { status: url.includes('duganlabs.com') ? status : 403 }) }).catch(e => e);
    assert.equal(denied('gp-tenant-site', error), status === 403);
  }
});
