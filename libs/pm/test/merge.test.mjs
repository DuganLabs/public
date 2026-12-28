import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPm, parseBoard, parseBrief, parseCard, serializeCard } from '../src/model.js';
import { applyMergeProof, parsePmRefs } from '../src/merge.js';
import { run } from '../../../tools/pm/on-merge.mjs';
import { product, board, brief } from './fixtures.mjs';

const PULL = 'https://github.com/DuganLabs/public/pull/42';
const rootUrl = new URL('../../../', import.meta.url);

function demoPm() {
  return loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief } });
}

function statuses(pm) {
  return {
    cards: Object.fromEntries(pm.project.backlog.map((c) => [c.id, c.status])),
    brief: pm.briefs.map((b) => [b.id, b.status]),
  };
}

test('a body line PM: <app>/<id> sets pr or prs and does not change status', () => {
  const before = demoPm();
  const { pms: [pm], updates, changed, message, followUp } = applyMergeProof([before], {
    url: PULL,
    title: 'Ship the thing',
    body: 'Notes.\nPM: demo/T2\nPM: demo/F1\n',
  });
  assert.equal(changed, true);
  assert.deepEqual(updates, [
    { app: 'demo', id: 'T2', field: 'pr' },
    { app: 'demo', id: 'F1', field: 'prs' },
  ]);
  assert.equal(pm.project.backlog.find((c) => c.id === 'T2').props.pr, PULL);
  assert.equal(pm.project.backlog.find((c) => c.id === 'T2').status, 'review');
  assert.equal(pm.briefs[0].props.prs, PULL);
  assert.equal(pm.briefs[0].status, 'accepted');
  assert.deepEqual(statuses(pm), statuses(before));
  assert.equal(before.project.backlog.find((c) => c.id === 'T2').props.pr, undefined);
  assert.equal(followUp.branch, 'pm/merge-42');
  assert.deepEqual(parsePmRefs(`${followUp.title}\n${followUp.body}\n${message}`), []);
  for (const text of [followUp.title, followUp.body, message]) assert.equal(text.includes('PM:'), false);
});

test('a title that starts with the token counts, and a body with no PM: line does not', () => {
  const pms = [demoPm()];
  const titled = applyMergeProof(pms, { url: PULL, title: 'PM: demo/T2 CI sets pr on merge', body: 'No token on its own line.\n' });
  assert.deepEqual(titled.updates, [{ app: 'demo', id: 'T2', field: 'pr' }]);
  assert.equal(titled.pms[0].project.backlog.find((c) => c.id === 'T2').status, 'review');
  const quiet = applyMergeProof(pms, { url: PULL, title: 'docs: update the readme', body: 'No card named.\nSee the board.\n' });
  assert.equal(quiet.changed, false);
  assert.deepEqual(quiet.updates, []);
  assert.equal(quiet.followUp, null);
  assert.deepEqual(statuses(quiet.pms[0]), statuses(pms[0]));
});

test('an unknown id does not create an item or edit other items', () => {
  const before = demoPm();
  const { pms: [pm], changed, skipped } = applyMergeProof([before], {
    url: PULL,
    body: 'PM: demo/T99\nPM: missing/T1\nPM: demo/F9\n',
  });
  assert.equal(changed, false);
  assert.deepEqual(skipped.map((s) => s.why), ['no such item', 'no such app', 'no such item']);
  assert.equal(pm.project.backlog.length, before.project.backlog.length);
  assert.equal(pm.briefs.length, before.briefs.length);
  assert.deepEqual(pm.project.backlog.map((c) => c.props), before.project.backlog.map((c) => c.props));
});

test('the same url is not written twice, and a later url replaces pr', () => {
  const once = applyMergeProof([demoPm()], { url: PULL, body: 'PM: demo/T2\nPM: demo/T2\n' });
  assert.equal(once.updates.length, 1);
  const again = applyMergeProof(once.pms, { url: PULL, body: 'PM: demo/T2\n' });
  assert.equal(again.changed, false);
  assert.equal(again.skipped[0].why, 'already set');
  const next = 'https://github.com/DuganLabs/public/pull/43';
  const replaced = applyMergeProof(once.pms, { url: next, body: 'PM: demo/T5\n' });
  assert.equal(replaced.pms[0].project.backlog.find((c) => c.id === 'T5').props.pr, next);
  assert.equal(replaced.pms[0].project.backlog.find((c) => c.id === 'T5').status, 'done');
});

test('prs appends and a bullet line counts', () => {
  const pm = demoPm();
  pm.briefs[0].props.prs = 'https://github.com/DuganLabs/public/pull/1';
  const { pms: [next] } = applyMergeProof([pm], { url: PULL, body: '- PM: demo/F1\n' });
  assert.equal(next.briefs[0].props.prs, `https://github.com/DuganLabs/public/pull/1, ${PULL}`);
  assert.equal(next.briefs[0].status, 'accepted');
  assert.deepEqual(parsePmRefs('See PM: demo/T2 in prose'), []);
  assert.throws(() => applyMergeProof([pm], { url: 'https://example.com/pull/1', body: 'PM: demo/T2' }), /pull\/<n>/);
});

function fixtureRepo() {
  const root = mkdtempSync(join(tmpdir(), 'pm-merge-'));
  mkdirSync(join(root, 'apps/demo/pm/briefs'), { recursive: true });
  mkdirSync(join(root, 'apps/demo/pm/cards'), { recursive: true });
  mkdirSync(join(root, 'pm'), { recursive: true });
  writeFileSync(join(root, 'apps/demo/pm/product.md'), product);
  for (const c of parseBoard(board).doc.cards) { delete c.props.state; writeFileSync(join(root, 'apps/demo/pm/cards', `${c.id}.md`), serializeCard(c)); }
  writeFileSync(join(root, 'apps/demo/pm/briefs/F1-thing.md'), brief);
  writeFileSync(join(root, 'pm/EPICS.md'), '# Epics\n\n## Epics\n\n- [accepted] E1 — Demo\n  - apps: all\n');
  return root;
}

test('write regenerates through sync; a body with no PM: line does not touch apps/*/pm', () => {
  const root = fixtureRepo();
  try {
    let syncs = 0;
    const quiet = run({ root, url: PULL, title: 'docs: readme', body: 'No token.\n', write: true, sync: () => { syncs++; } });
    assert.equal(quiet.changed, false);
    assert.equal(syncs, 0);
    assert.equal(existsSync(join(root, 'apps/demo/pm/BOARD.md')), false, 'no board file is written or committed');
    assert.equal(readFileSync(join(root, 'apps/demo/pm/briefs/F1-thing.md'), 'utf8'), brief);
    const cardText = (id) => readFileSync(join(root, 'apps/demo/pm/cards', `${id}.md`), 'utf8');
    const before = Object.fromEntries(['T1', 'T3', 'T4', 'T5'].map((id) => [id, cardText(id)]));

    const stamped = run({ root, url: PULL, body: 'PM: demo/T2\nPM: demo/T99\n', write: true, sync: () => { syncs++; } });
    assert.equal(syncs, 1);
    assert.deepEqual(stamped.updates, [{ app: 'demo', id: 'T2', field: 'pr' }]);
    assert.deepEqual(stamped.written.map((p) => p.split(/[\\/]/).slice(-2).join('/')), ['cards/T2.md'], 'only the named card file is rewritten');
    const t2 = parseCard(cardText('T2')).doc;
    assert.equal(t2.status, 'review');
    assert.equal(t2.props.pr, PULL);
    for (const [id, text] of Object.entries(before)) assert.equal(cardText(id), text, `${id} is untouched`);
    assert.equal(readFileSync(join(root, 'apps/demo/pm/briefs/F1-thing.md'), 'utf8'), brief, 'other items are not edited');

    const briefed = run({ root, url: PULL, body: 'PM: demo/F1\n', write: true, sync: () => { syncs++; } });
    assert.equal(syncs, 2);
    assert.deepEqual(briefed.updates, [{ app: 'demo', id: 'F1', field: 'prs' }]);
    const b = parseBrief(readFileSync(join(root, 'apps/demo/pm/briefs/F1-thing.md'), 'utf8'), { file: 'F1-thing.md' }).doc;
    assert.equal(b.status, 'accepted');
    assert.equal(b.props.prs, PULL);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the CLI dry-run prints the plan and does not write', () => {
  const root = fixtureRepo();
  try {
    const script = fileURLToPath(new URL('tools/pm/on-merge.mjs', rootUrl));
    const out = execFileSync(process.execPath, [script, '--root', root, '--url', PULL, '--title', 'PM: demo/T2 ship it', '--body', 'context only\n'], { encoding: 'utf8' });
    const json = JSON.parse(out);
    assert.equal(json.changed, true);
    assert.equal(json.updates[0].id, 'T2');
    assert.equal(json.followUp.message.includes('PM:'), false);
    assert.equal(readFileSync(join(root, 'apps/demo/pm/cards/T2.md'), 'utf8'), serializeCard({ ...parseBoard(board).doc.cards.find((c) => c.id === 'T2'), status: 'review' }));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the workflow uses only GITHUB_TOKEN and does not push to main', () => {
  const yml = readFileSync(new URL('.github/workflows/pm-merge.yml', rootUrl), 'utf8');
  const secrets = [...yml.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(secrets)], ['GITHUB_TOKEN']);
  assert.match(yml, /types:\s*\[closed\]/);
  assert.match(yml, /on-merge\.mjs/);
  assert.match(yml, /land-proof\.sh/);
  assert.doesNotMatch(yml, /git push[^\n]*\bmain\b/);
  assert.doesNotMatch(yml, /echo[^\n]*(PR_BODY|GITHUB_TOKEN|GH_TOKEN)/);
  const sh = readFileSync(new URL('tools/pm/land-proof.sh', rootUrl), 'utf8');
  assert.match(sh, /gh workflow run ci\.yml/);
  assert.match(sh, /--squash/);
  assert.match(sh, /noreply\.github\.com/);
  assert.doesNotMatch(sh, /git push[^\n]*\bmain\b/);
  // Use Git Bash where installed on Windows. The system bash launcher may require WSL.
  const gitBash = process.platform === 'win32' && process.env.ProgramFiles &&
    join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe');
  execFileSync(gitBash && existsSync(gitBash) ? gitBash : 'bash', ['-n'], { input: sh });
});
