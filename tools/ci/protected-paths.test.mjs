import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  APPROVAL_LABEL,
  evaluateProtectedPaths,
  isProtected,
  latestApprovalLabelEvent,
} from './protected-paths.mjs';

const HEAD = 'abc123def4567890';
const pr = (labels) => ({ head: { sha: HEAD }, labels });
const protectedFiles = [{ filename: 'services/leads/src/index.js' }];
const safeFiles = [{ filename: 'README.md' }];
const labeled = (login, at) => ({
  event: 'labeled',
  created_at: at,
  actor: { login },
  label: { name: APPROVAL_LABEL },
});
const commit = (date, sha = HEAD) => ({
  sha,
  commit: { author: { date }, committer: { date } },
});

describe('isProtected', () => {
  it('matches the protected path set', () => {
    assert.equal(isProtected('services/leads/src/index.js'), true);
    assert.equal(isProtected('services/leads'), true);
    assert.equal(isProtected('apps/api/src/auth/session.ts'), true);
    assert.equal(isProtected('services/leads/wrangler.toml'), true);
    assert.equal(isProtected('apps/foo/deploy.json'), true);
    assert.equal(isProtected('.github/workflows/ci.yml'), true);
    assert.equal(isProtected('libs/coming-soon/src/site.js'), false);
    assert.equal(isProtected('docs/org/PILOT.md'), false);
  });
});

describe('latestApprovalLabelEvent', () => {
  it('returns the latest labeled event for warren-approved from mocked timeline JSON', () => {
    const events = [
      labeled('warrendugan', '2026-12-01T00:00:00Z'),
      { event: 'unlabeled', created_at: '2026-12-02T00:00:00Z', actor: { login: 'warrendugan' }, label: { name: APPROVAL_LABEL } },
      labeled('helper-bot', '2026-12-03T12:00:00Z'),
      { event: 'commented', created_at: '2026-12-03T13:00:00Z', actor: { login: 'warrendugan' } },
    ];
    const ev = latestApprovalLabelEvent(events);
    assert.equal(ev.actor.login, 'helper-bot');
    assert.equal(ev.created_at, '2026-12-03T12:00:00Z');
  });
});

describe('evaluateProtectedPaths', () => {
  it('passes when the PR does not touch a protected path', () => {
    const r = evaluateProtectedPaths({ pr: pr([]), files: safeFiles, events: [], commits: [] });
    assert.equal(r.ok, true);
    assert.equal(r.code, 0);
  });

  it('fails when the warren-approved label is missing or was removed', () => {
    const r = evaluateProtectedPaths({
      pr: pr([]),
      files: protectedFiles,
      events: [labeled('warrendugan', '2026-12-05T00:00:00Z')],
      commits: [commit('2026-12-04T00:00:00Z')],
    });
    assert.equal(r.ok, false);
    assert.match(r.message, /needs the 'warren-approved' label/);
  });

  it('fails when the latest labeled actor is not warrendugan', () => {
    const r = evaluateProtectedPaths({
      pr: pr([{ name: APPROVAL_LABEL }]),
      files: protectedFiles,
      events: [
        labeled('warrendugan', '2026-12-01T00:00:00Z'),
        labeled('helper-bot', '2026-12-05T00:00:00Z'),
      ],
      commits: [commit('2026-12-04T00:00:00Z')],
    });
    assert.equal(r.ok, false);
    assert.match(r.message, /latest labeled actor: helper-bot/);
  });

  it('passes when warrendugan applied the label after the head commit', () => {
    const r = evaluateProtectedPaths({
      pr: pr([{ name: APPROVAL_LABEL }]),
      files: protectedFiles,
      events: [labeled('warrendugan', '2026-12-05T18:00:00Z')],
      commits: [commit('2026-12-05T17:00:00Z')],
    });
    assert.equal(r.ok, true);
    assert.match(r.message, /applied 'warren-approved'/);
  });

  it('fails when a new commit is dated after the label', () => {
    const r = evaluateProtectedPaths({
      pr: pr([{ name: APPROVAL_LABEL }]),
      files: protectedFiles,
      events: [labeled('warrendugan', '2026-12-05T17:00:00Z')],
      commits: [
        commit('2026-12-05T16:00:00Z', '1111111111111111'),
        commit('2026-12-05T18:00:00Z', HEAD),
      ],
    });
    assert.equal(r.ok, false);
    assert.match(r.message, /before the current head/);
  });

  it('fails when the head was force-pushed after the label', () => {
    const r = evaluateProtectedPaths({
      pr: pr([{ name: APPROVAL_LABEL }]),
      files: protectedFiles,
      events: [
        labeled('warrendugan', '2026-12-05T17:00:00Z'),
        { event: 'head_ref_force_pushed', created_at: '2026-12-05T18:00:00Z', actor: { login: 'warrendugan' } },
      ],
      commits: [commit('2026-12-05T16:00:00Z')],
    });
    assert.equal(r.ok, false);
    assert.match(r.message, /before the current head/);
  });
});
