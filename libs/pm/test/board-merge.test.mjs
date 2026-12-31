// Two branches cut from one base both edit the board and both add a card. GitHub's server-side merge (git's ort strategy,
// the same one these tests run) must take them in either order with no conflict, the ids must stay unique, and the
// repo checks (pm sync --check) must pass on the result. The same scenario on the old hand-written BOARD.md is
// shown to conflict, so the test would fail if the layout regressed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBoard, serializeCard, parseCard } from '../src/model.js';
import { product, board, brief } from './fixtures.mjs';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const ID = 'Test <1+test@users.noreply.github.com>';
const env = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: '1+test@users.noreply.github.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: '1+test@users.noreply.github.com' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const node = (cwd, script, ...args) => execFileSync(process.execPath, [join(repo, script), ...args], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const EPICS = '# Epics\n\n## Epics\n\n- [accepted] E1 — Demo\n  - apps: all\n';

function baseRepo({ legacy = false } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'board-merge-'));
  git(cwd, 'init', '-q', '-b', 'main');
  git(cwd, 'config', 'core.autocrlf', 'false');
  git(cwd, 'config', 'merge.ours.driver', 'true');
  mkdirSync(join(cwd, 'apps/demo/pm/briefs'), { recursive: true });
  mkdirSync(join(cwd, 'pm'), { recursive: true });
  writeFileSync(join(cwd, '.gitignore'), legacy ? 'node_modules/\n' : '/BOARD.md\napps/*/pm/BOARD.md\napps/*/pm/pm.generated.js\n/pm/epics.generated.mjs\n');
  writeFileSync(join(cwd, 'pm/EPICS.md'), EPICS);
  writeFileSync(join(cwd, 'apps/demo/pm/product.md'), product);
  writeFileSync(join(cwd, 'apps/demo/pm/briefs/F1-thing.md'), brief);
  if (legacy) writeFileSync(join(cwd, 'apps/demo/pm/BOARD.md'), board);
  else {
    mkdirSync(join(cwd, 'apps/demo/pm/cards'), { recursive: true });
    for (const c of parseBoard(board).doc.cards) { delete c.props.state; writeFileSync(join(cwd, 'apps/demo/pm/cards', `${c.id}.md`), serializeCard(c)); }
  }
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', 'base');
  return cwd;
}

const cardPath = (cwd, id) => join(cwd, 'apps/demo/pm/cards', `${id}.md`);
const setStatus = (cwd, id, status) => writeFileSync(cardPath(cwd, id), readFileSync(cardPath(cwd, id), 'utf8').replace(/^- status: .*$/m, `- status: ${status}`));

/** Branch a: moves T1 to in_progress and adds a card for F1. Branch b: moves T4 to accepted and adds a card for F1. */
function makeBranches(cwd) {
  const ids = {};
  for (const [name, move, status] of [['a', 'T1', 'in_progress'], ['b', 'T4', 'accepted']]) {
    git(cwd, 'checkout', '-q', '-b', name, 'main');
    setStatus(cwd, move, status);
    ids[name] = node(cwd, 'tools/pm/new-card.mjs', 'demo', `card from ${name}`, '--prop', 'brief=F1', '--prop', 'epic=E1', '--root', '.').trim();
    node(cwd, 'tools/pm/sync.mjs'); // the pre-PR check: lint, regenerate the ignored views
    git(cwd, 'add', '-A');
    git(cwd, 'commit', '-q', '-m', name);
  }
  return ids;
}

for (const order of [['a', 'b'], ['b', 'a']]) {
  test(`two branches that both edit the board and add a card merge cleanly: ${order.join(' then ')}`, () => {
    const cwd = baseRepo();
    try {
      const ids = makeBranches(cwd);
      assert.match(ids.a, /^T\d{6}$/);
      assert.match(ids.b, /^T\d{6}$/);
      assert.notEqual(ids.a, ids.b, 'new card ids are unique across branches');
      assert.equal(git(cwd, 'diff', '--name-only', 'main', 'a').split('\n').filter(Boolean).every((f) => f.startsWith('apps/demo/pm/cards/')), true, 'a branch touches only card files');
      git(cwd, 'checkout', '-q', '-b', 'result', 'main');
      for (const name of order) git(cwd, 'merge', '--no-edit', '-q', name); // throws on any conflict
      const out = node(cwd, 'tools/pm/sync.mjs', '--check');
      assert.match(out, /valid/);
      const cards = readdirSync(join(cwd, 'apps/demo/pm/cards')).sort();
      assert.equal(cards.length, 7, 'the 5 base cards and both new ones');
      assert.equal(new Set(cards).size, 7);
      assert.match(readFileSync(cardPath(cwd, 'T1'), 'utf8'), /- status: in_progress/);
      assert.match(readFileSync(cardPath(cwd, 'T4'), 'utf8'), /- status: accepted/);
      for (const id of [ids.a, ids.b]) assert.equal(parseCard(readFileSync(cardPath(cwd, id), 'utf8')).errors.length, 0);
      assert.equal(git(cwd, 'ls-files', '-i', '-c', '--exclude-standard').trim(), '', 'no generated file is tracked');
      node(cwd, 'tools/pm/sync.mjs');
      const view = readFileSync(join(cwd, 'apps/demo/pm/BOARD.md'), 'utf8');
      assert.match(view, new RegExp(`- ${ids.a} — card from a`));
      assert.match(view, new RegExp(`- ${ids.b} — card from b`));
      assert.match(readFileSync(join(cwd, 'BOARD.md'), 'utf8'), /\| demo \| 2 \| 1 \| 1 \| 1 \| 1 \| 1 \| 0 \|/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
}

test('the old layout (one hand-written BOARD.md plus committed aggregates) conflicts on the same two branches', () => {
  const cwd = baseRepo({ legacy: true });
  try {
    for (const name of ['a', 'b']) {
      git(cwd, 'checkout', '-q', '-b', name, 'main');
      const p = join(cwd, 'apps/demo/pm/BOARD.md');
      const next = name === 'a' ? readFileSync(p, 'utf8').replace('## Ready\n\n', '## Ready\n\n- T6 — card from a\n\n') : readFileSync(p, 'utf8').replace('## Ready\n\n', '## Ready\n\n- T6 — card from b\n\n');
      writeFileSync(p, next);
      git(cwd, 'commit', '-q', '-am', name);
    }
    git(cwd, 'checkout', '-q', 'a');
    assert.throws(() => git(cwd, 'merge', '--no-edit', '-q', 'b'), (e) => /CONFLICT/.test(String(e.stdout) + String(e.stderr)), 'two cards numbered T6 at the same spot of BOARD.md conflict');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('sync --check fails on a tracked generated file and on a hand-written board, and passes on cards only', () => {
  const cwd = baseRepo();
  try {
    assert.match(node(cwd, 'tools/pm/sync.mjs', '--check'), /valid/);
    node(cwd, 'tools/pm/sync.mjs');
    git(cwd, 'add', '-f', 'apps/demo/pm/pm.generated.js');
    assert.throws(() => node(cwd, 'tools/pm/sync.mjs', '--check'), (e) => /pm\.generated\.js is generated and must not be committed/.test(e.stderr));
    git(cwd, 'rm', '-q', '--cached', 'apps/demo/pm/pm.generated.js');
    writeFileSync(join(cwd, 'apps/demo/pm/BOARD.md'), board);
    assert.throws(() => node(cwd, 'tools/pm/sync.mjs', '--check'), (e) => /hand-written board/.test(e.stderr) && /duplicate id/.test(e.stderr));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('migrate-cards moves a hand-written board into card files with the same ids and props, and is idempotent', async () => {
  const cwd = baseRepo({ legacy: true });
  try {
    const { migrateApp } = await import('../../../tools/pm/migrate-cards.mjs');
    const dry = migrateApp('demo', { root: cwd });
    assert.deepEqual(dry, { app: 'demo', action: 'would-migrate', cards: 5 });
    assert.equal(readdirSync(join(cwd, 'apps/demo/pm')).includes('cards'), false, 'dry run writes nothing');
    assert.equal(migrateApp('demo', { root: cwd, write: true }).action, 'migrated');
    assert.deepEqual(readdirSync(join(cwd, 'apps/demo/pm/cards')).sort(), ['T1.md', 'T2.md', 'T3.md', 'T4.md', 'T5.md']);
    assert.match(readFileSync(cardPath(cwd, 'T3'), 'utf8'), /^- status: blocked$/m);
    assert.doesNotMatch(readFileSync(cardPath(cwd, 'T3'), 'utf8'), /state:/);
    assert.equal(migrateApp('demo', { root: cwd }).action, 'none');
    git(cwd, 'rm', '-q', '--cached', 'apps/demo/pm/BOARD.md'); // the board is generated now, not tracked
    assert.match(node(cwd, 'tools/pm/sync.mjs', '--check'), /valid/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
