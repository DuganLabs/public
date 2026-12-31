import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { reconcile, summary } from '../../../tools/pm/reconcile.mjs';
import { product } from './fixtures.mjs';

test('reconciliation includes private edits, separates boards and never infers completion from absence', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'pm-compare-'));
  const root = dir.path;
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  mkdirSync(join(root, 'pm'));
  writeFileSync(join(root, 'pm/EPICS.md'), '# Test\n\n## Epics\n');
  for (const app of ['a', 'b']) {
    mkdirSync(join(root, 'apps', app, 'pm/cards'), { recursive: true });
    writeFileSync(join(root, 'apps', app, 'pm/product.md'), product);
  }
  const card = (app, id, status, title = 'Résumé', props = '') =>
    writeFileSync(join(root, 'apps', app, 'pm/cards', id + '.md'),
      '# ' + id + ' — ' + title + '\n\n- status: ' + status + '\n' + props);
  card('a', 'T1', 'done', 'Published', '- pr: https://github.com/DuganLabs/public/pull/42\n');
  card('b', 'T1', 'blocked');
  card('a', 'T2', 'dropped');
  // Closed on both sides, so this owner-closed card contributes only to the totals.
  card('b', 'T2', 'done', 'Reviewed', '- closed_by: owner\n');
  git('add', '.');
  git('commit', '-qm', 'reference');
  const revision = git('rev-parse', 'HEAD');
  card('a', 'T1', 'review');
  card('a', 'T2', 'proposed');
  card('b', 'T3', 'idea');
  // Use another tree entry in the reference only.
  git('rm', '-q', 'apps/b/pm/cards/T1.md');
  const before = git('status', '--porcelain');
  const report = reconcile(root, 'HEAD');
  assert.equal(report.revision, revision);
  assert.deepEqual(report.rows.map(r => [r.key, r.bucket, r.reference, r.pr]), [
    ['a/T1', 'active', 'done', 42], ['a/T2', 'backlog', 'dropped', null],
    ['b/T1', null, 'blocked', null], ['b/T3', 'backlog', null, null],
  ]);
  assert.equal(report.rows[0].titleChanged, true);
  assert.equal(report.rows.find(r=>r.key==='b/T1').target,'blocked');
  card('b','T3','proposed','Recorded','- pr: https://github.com/DuganLabs/public/pull/43\n');
  assert.deepEqual(reconcile(root,'HEAD').review,['b/T3']);
  card('b','T3','idea');
  assert.match(summary(report), /b\/T3 +idea -> absent/);
  const cli = (...args) => execFileSync(process.execPath,
    [fileURLToPath(new URL('../../../tools/pm/reconcile.mjs', import.meta.url)), '--ref=HEAD', ...args],
    { cwd: root, encoding: 'utf8' });
  const json = JSON.parse(cli('--json'));
  assert.deepEqual(json.referenceClosed, { done: 2, dropped: 1 });
  assert.equal(json.productionEvidence, 'not_assessed');
  const text = cli();
  assert.match(text, /Reference board totals.*2 done, 1 dropped/);
  assert.match(text, /Production evidence not assessed/);
  assert.equal(git('status', '--porcelain'), before);
  card('a', 'T2', 'bogus');
  assert.throws(() => reconcile(root, 'HEAD'), /bogus/);
});
