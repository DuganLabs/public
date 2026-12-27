import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { evaluateProtectedPaths, isProtected } from './protected-paths.mjs';

const owner = { id: 23459839 };
const other = { id: 42 };
const repo = { id: 1189076230 };
const sha = 'a'.repeat(40);
const pr = { user: owner, base: { repo }, head: { repo, sha }, changed_files: 1 };
const files = [{ filename: 'services/leads/src/index.js' }];
const external = { ...pr, user: other, head: { repo: { id: 7 }, sha } };
const approval = { state: 'APPROVED', user: owner, commit_id: sha };
const check = (overrides = {}) => evaluateProtectedPaths({
  pr, files, expectedHead: sha, senderId: owner.id, ...overrides,
}).ok;

describe('protected path review', () => {
  it('includes protected services, authentication, deployment and the policy itself', () => {
    for (const path of ['services/leads', files[0].filename, 'apps/api/src/auth/session.ts',
      'apps/site/wrangler.toml', 'deploy.json', '.github/CODEOWNERS', 'tools/ci/protected-paths.mjs',
      'AGENTS.md']) assert.equal(isProtected(path), true, path);
    for (const path of ['docs/org/PILOT.md', 'services/leadster/index.js', 'libs/greenput/src/site.js']) {
      assert.equal(isProtected(path), false, path);
    }
  });
  it('allows unrelated paths without a protected review', () => {
    assert.equal(check({ pr: external, files: [{ filename: 'README.md' }] }), true);
  });
  it('classifies owner-operated changes without claiming independent approval', () => {
    assert.equal(check(), true);
    assert.equal(check({ senderId: other.id }), false);
    assert.equal(check({ pr: { ...pr, head: external.head } }), false);
    assert.equal(check({ pr: { ...pr, user: other } }), false);
    assert.equal(check({ pr: { ...pr, user: undefined } }), false);
    assert.equal(check({ pr: { ...pr, base: { repo: { id: 7 } } } }), false);
  });
  it('requires GitHub review by the owner on the current commit for other contributors', () => {
    const reviewed = (...reviews) => check({ pr: external, reviews });
    assert.equal(reviewed(), false);
    assert.equal(reviewed({ ...approval, user: other }), false);
    assert.equal(reviewed({ ...approval, commit_id: 'b'.repeat(40) }), false);
    assert.equal(reviewed(approval), true);
    assert.equal(reviewed(approval, { ...approval, state: 'COMMENTED' }), true);
    assert.equal(reviewed(approval, { ...approval, state: 'DISMISSED' }), false);
    assert.equal(reviewed(approval, { ...approval, state: 'CHANGES_REQUESTED' }), false);
  });
  it('fails closed on missing or stale data and checks both sides of renames', () => {
    assert.equal(check({ expectedHead: undefined }), false);
    assert.equal(check({ expectedHead: 'b'.repeat(40) }), false);
    assert.equal(check({ files: [] }), false);
    assert.equal(check({ files: [{}] }), false);
    assert.equal(check({ pr: { ...pr, changed_files: 3001 } }), false);
    const renamed = { filename: 'README.md', status: 'renamed' };
    assert.equal(check({ files: [renamed] }), false);
    assert.equal(check({ pr: external, files: [{ ...renamed, previous_filename: 'auth/me.js' }] }), false);
  });
  it('keeps the workflow read-only and listens to review changes', () => {
    const wf = readFileSync(new URL('../../.github/workflows/protected-paths.yml', import.meta.url), 'utf8');
    assert.match(wf, /pull_request_review:\s+types: \[submitted, dismissed\]/);
    assert.match(wf, /github\.event\.pull_request\.base\.sha/);
    assert.match(wf, /persist-credentials: false/);
    assert.doesNotMatch(wf, /pull_request_target|: write|labeled|issues:|secrets\./);
  });
});
