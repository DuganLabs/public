// node --test tools/ci/rebase-guard.test.mjs
// Reproduces the T46 slip (F27, PR #263): a rebase kept the file's line count but put back the lines the PR had
// replaced. A guard that only counts lines passes that; this guard must fail it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, detect } from './rebase-guard.mjs';

const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'];
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'rebase-guard-'));
  const git = (...a) => execFileSync('git', [...ID, ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (p, s) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), s); };
  const commit = (msg) => { git('add', '-A'); git('commit', '-q', '-m', msg); return git('rev-parse', 'HEAD'); };
  git('init', '-q', '-b', 'main');
  return { dir, git, put, commit, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const T = (site) => ["import { test } from 'node:test';", "const load = (p) => p;", "test('a', () => load('/" + site + "'));", "test('b', () => load('/" + site + "'));", "test('c', () => 1);", ''].join('\n');

// base -> PR (old head) edits two lines; main moves on; good rebase keeps the edit, bad rebase reverts it, same line count.
function fixture() {
  const r = repo();
  r.put('apps/x/test/tenant.test.mjs', T('x'));
  r.put('README.md', 'v1\n');
  const base = r.commit('base');
  r.git('checkout', '-q', '-b', 'pr');
  r.put('apps/x/test/tenant.test.mjs', T('x/www'));
  const oldHead = r.commit('pr: move to /www');
  r.git('checkout', '-q', 'main');
  r.put('README.md', 'v2\n');
  r.commit('main moves on');
  r.git('checkout', '-q', '-b', 'good');
  r.put('apps/x/test/tenant.test.mjs', T('x/www'));
  const good = r.commit('rebased ok');
  r.git('checkout', '-q', 'main');
  r.git('checkout', '-q', '-b', 'bad');
  r.put('apps/x/test/tenant.test.mjs', T('x'));
  r.put('apps/x/other.txt', 'rest of the PR\n');
  const bad = r.commit('rebased, test edit lost');
  return { ...r, base, oldHead, good, bad };
}
// The naive guard the test must beat: only test-file line counts.
function linesOnly({ oldHead, newHead, cwd }) {
  const git = (...a) => execFileSync('git', ['show', ...a], { cwd, encoding: 'utf8' });
  const p = 'apps/x/test/tenant.test.mjs';
  return { bad: git(newHead + ':' + p).split('\n').length < git(oldHead + ':' + p).split('\n').length ? 1 : 0 };
}

test('fixture loss keeps the line count, so a line-count-only guard misses it', () => {
  const f = fixture();
  try { assert.equal(linesOnly({ oldHead: f.oldHead, newHead: f.bad, cwd: f.dir }).bad, 0); } finally { f.done(); }
});

test('flags a rebase that dropped the PR test edit at the same line count', () => {
  const f = fixture();
  try {
    const r = check({ oldHead: f.oldHead, newHead: f.bad, cwd: f.dir });
    assert.equal(r.bad, 1, r.lines.join('\n'));
    assert.match(r.lines[0], /FAIL lost PR edit in apps\/x\/test\/tenant\.test\.mjs/);
  } finally { f.done(); }
});

test('passes a rebase that kept the edit', () => {
  const f = fixture();
  try { const r = check({ oldHead: f.oldHead, newHead: f.good, cwd: f.dir }); assert.equal(r.bad, 0, r.lines.join('\n')); } finally { f.done(); }
});

test('flags a missing or shrunken test file', () => {
  const f = fixture();
  try {
    f.git('checkout', '-q', 'good');
    f.put('apps/x/test/tenant.test.mjs', "import { test } from 'node:test';\n");
    const shrunk = f.commit('shrink');
    assert.ok(check({ oldHead: f.oldHead, newHead: shrunk, cwd: f.dir }).lines.some((l) => l.startsWith('FAIL shrank')));
    f.git('rm', '-q', 'apps/x/test/tenant.test.mjs');
    const gone = f.commit('drop');
    assert.ok(check({ oldHead: f.oldHead, newHead: gone, cwd: f.dir }).lines.some((l) => l.startsWith('FAIL missing')));
  } finally { f.done(); }
});

test('--auto: no-op on a fast-forward push, compares against the remote tip on a force-push', () => {
  const f = fixture();
  try {
    f.git('update-ref', 'refs/remotes/origin/bad', f.bad);
    f.git('checkout', '-q', 'bad');
    assert.equal(detect({ cwd: f.dir, env: {} }), null);
    f.git('update-ref', 'refs/remotes/origin/bad', f.oldHead);
    assert.equal(detect({ cwd: f.dir, env: {} }).oldHead, f.oldHead);
  } finally { f.done(); }
});

test('--auto: uses ORIG_HEAD right after a rebase', () => {
  const f = fixture();
  try {
    f.git('checkout', '-q', 'pr');
    f.git('rebase', '-q', 'main');
    const d = detect({ cwd: f.dir, env: {} });
    assert.equal(d.oldHead, f.oldHead);
    assert.equal(check({ oldHead: d.oldHead, newHead: 'HEAD', cwd: f.dir }).bad, 0);
  } finally { f.done(); }
});

// The real T46 history, when this clone has it (CI and fresh clones usually do not; the fixture above is the gate).
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const has = (s) => { try { execFileSync('git', ['cat-file', '-e', s + '^{commit}'], { cwd: root, stdio: 'ignore' }); return true; } catch { return false; } };
const real = ['f6bfa835', '8221d240', '69c630c9'].every(has);
test('real T46 history: flags 8221d240, passes 69c630c9 (pre-rebase f6bfa835)', { skip: !real && 'T46 commits not in this clone' }, () => {
  const b = check({ oldHead: 'f6bfa835', newHead: '8221d240', cwd: root });
  assert.ok(b.bad >= 1, b.lines.join('\n'));
  assert.equal(check({ oldHead: 'f6bfa835', newHead: '69c630c9', cwd: root }).bad, 0);
});
