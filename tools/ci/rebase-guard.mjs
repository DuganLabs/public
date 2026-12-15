#!/usr/bin/env node
// tools/ci/rebase-guard.mjs - stop a rebased push that silently lost test edits.
//
// A rebase that resolves conflicts the wrong way (for example "checkout --ours" on a test file) can drop
// lines a PR changed in its tests while the file keeps the same line count, so the tests still pass.
// For every test file at the pre-rebase head, compared with the same file at the new head (renames followed):
//   1. FAIL if the test file is missing, or has fewer lines than at the pre-rebase head.
//   2. FAIL if a hunk the PR itself made in that test file was lost: a line the PR added is absent now
//      AND the line it replaced is present again. (A PR-added line that main later rewrote further is
//      only a WARN, because the replaced line is gone too.)
//
// Usage:
//   node tools/ci/rebase-guard.mjs <pre-rebase-head> <new-head> [<base-before-rebase>]
//   node tools/ci/rebase-guard.mjs --auto     (what tools/ci/guard.sh runs before every push)
// --auto finds the pre-rebase head itself, cheapest check first:
//   GUARD_REBASE_FROM env > the remote tip origin/<branch> when HEAD no longer contains it (a force-push)
//   > ORIG_HEAD right after a rebase. A fast-forward push, or a branch that was never rebased, is a no-op.
// Exit 1 on any FAIL (do not push), 0 otherwise, 2 on usage error.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const mkGit = (cwd) => (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const ok = (git, ...a) => { try { git(...a); return true; } catch { return false; } };
export const isTest = (p) => /(^|\/)(test|tests|__tests__)\//.test(p) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(p);

/** Compare test files between the pre-rebase head and the new head. Returns { bad, warn, checked, lines }. */
export function check({ oldHead, newHead, oldBase, cwd = process.cwd() }) {
  const git = mkGit(cwd);
  // path -> blob id, one git call per tree; identical blobs are skipped without reading them.
  const tree = (ref) => new Map(git('ls-tree', '-r', ref).split('\n').filter(Boolean).map((l) => { const [meta, path] = l.split('\t'); return [path, meta.split(' ')[2]]; }));
  const base = oldBase ?? git('merge-base', oldHead, newHead).trim();
  const oldTree = tree(oldHead), newTree = tree(newHead);
  const ren = new Map();
  for (const l of git('diff', '-M', '--name-status', oldHead, newHead).split('\n')) {
    const m = l.split('\t');
    if (m[0] && m[0].startsWith('R')) ren.set(m[1], m[2]);
  }
  const lines = [];
  let bad = 0, warn = 0, checked = 0;
  for (const f of [...oldTree.keys()].filter(isTest)) {
    const nf = ren.get(f) ?? f;
    if (!newTree.has(nf)) { lines.push('FAIL missing test file: ' + f); bad++; continue; }
    checked++;
    if (oldTree.get(f) === newTree.get(nf)) continue;
    const a = git('cat-file', 'blob', oldTree.get(f)), b = git('cat-file', 'blob', newTree.get(nf));
    const la = a.split('\n').length, lb = b.split('\n').length;
    if (lb < la) { lines.push('FAIL shrank: ' + f + (nf !== f ? ' -> ' + nf : '') + ' ' + la + ' -> ' + lb + ' lines'); bad++; }
    const now = new Set(b.split('\n').map((x) => x.trim()));
    const hunks = [];
    let cur = null;
    for (const l of git('diff', '-U0', base, oldHead, '--', f).split('\n')) {
      if (l.startsWith('@@')) { cur = { minus: [], plus: [] }; hunks.push(cur); continue; }
      if (!cur || l.startsWith('---') || l.startsWith('+++')) continue;
      if (l.startsWith('-')) cur.minus.push(l.slice(1).trim());
      else if (l.startsWith('+')) cur.plus.push(l.slice(1).trim());
    }
    for (const h of hunks) {
      const lost = h.plus.filter((t) => t && !now.has(t));
      if (!lost.length) continue;
      if (h.minus.some((t) => t && now.has(t))) { lines.push('FAIL lost PR edit in ' + nf + ': added line gone and replaced line back: ' + lost[0].slice(0, 140)); bad++; }
      else { lines.push('WARN PR-added line rewritten since in ' + nf + ': ' + lost[0].slice(0, 140)); warn++; }
    }
  }
  return { bad, warn, checked, lines };
}

/** Find the pre-rebase head for the push about to happen, or null when this is not a rewritten push. */
export function detect({ cwd = process.cwd(), env = process.env } = {}) {
  const git = mkGit(cwd);
  const head = git('rev-parse', 'HEAD').trim();
  const notIn = (ref) => ok(git, 'rev-parse', '--verify', '-q', ref + '^{commit}') && !ok(git, 'merge-base', '--is-ancestor', ref, head);
  if (env.GUARD_REBASE_FROM) return { oldHead: env.GUARD_REBASE_FROM, how: 'GUARD_REBASE_FROM' };
  let branch = '';
  try { branch = git('symbolic-ref', '-q', '--short', 'HEAD').trim(); } catch { /* detached */ }
  if (branch) {
    const remote = 'refs/remotes/origin/' + branch;
    if (notIn(remote)) return { oldHead: git('rev-parse', remote).trim(), how: 'force-push over origin/' + branch };
  }
  let last = '';
  try { last = git('reflog', '-1', '--format=%gs', 'HEAD').trim(); } catch { /* no reflog */ }
  if (/^rebase/.test(last) && notIn('ORIG_HEAD')) return { oldHead: git('rev-parse', 'ORIG_HEAD').trim(), how: 'ORIG_HEAD after rebase' };
  return null;
}

function main(argv) {
  let oldHead, newHead, oldBase;
  if (argv[0] === '--auto') {
    const d = detect();
    if (!d) { console.log('rebase-guard: no rewritten history to check (fast-forward or not rebased)'); return 0; }
    oldHead = d.oldHead; newHead = 'HEAD';
    console.log('rebase-guard: ' + d.how + ', comparing ' + oldHead.slice(0, 8) + ' -> HEAD');
  } else {
    [oldHead, newHead, oldBase] = argv;
    if (!oldHead || !newHead) { console.error('usage: rebase-guard.mjs <pre-rebase-head> <new-head> [old-base] | --auto'); return 2; }
  }
  const r = check({ oldHead, newHead, oldBase });
  for (const l of r.lines) console.log(l);
  console.log('rebase-guard: ' + r.checked + ' test files compared, ' + r.bad + ' failure(s), ' + r.warn + ' warning(s). ' + (r.bad ? 'DO NOT PUSH' : 'ok to push'));
  return r.bad ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
