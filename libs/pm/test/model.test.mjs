import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseProduct, parseBoard, parseBrief, parseCard, serializeProduct, serializeBoard, serializeBrief, serializeCard, loadPm, newId, cardOrder, summary, acProgress, parseEpics } from '../src/model.js';
import { applyProposals, parseProposals, queueItems, report, buildPrompt } from '../src/runner.js';
import { product, board, brief } from './fixtures.mjs';

const briefs = { 'F1-thing.md': brief };

test('parses product, board columns and briefs into the model', () => {
  const pm = loadPm({ app: 'demo', product, board, briefs });
  assert.equal(pm.product.name, 'Demo');
  assert.equal(pm.product.notes.Links, '- Free text stays.');
  const st = Object.fromEntries(pm.project.backlog.map((c) => [c.id, c.status]));
  assert.deepEqual(st, { T4: 'idea', T1: 'accepted', T3: 'blocked', T2: 'review', T5: 'done' });
  assert.equal(pm.briefs[0].id, 'F1');
  assert.equal(pm.briefs[0].status, 'accepted');
  assert.equal(pm.briefs[0].props.tier, '0');
  assert.equal(pm.briefs[0].props.worker, 'SEM +1');
  assert.deepEqual(acProgress(pm.briefs[0]), { done: 1, total: 2 });
  assert.match(newId(pm, 'task'), /^T\d{6}$/, 'new ids are the prefix and six digits, not max+1');
  assert.match(newId(pm, 'brief'), /^F\d{6}$/);
  assert.deepEqual(summary(pm).columns, { Backlog: 1, Ready: 1, 'In Progress': 0, Blocked: 1, Review: 1, Done: 1, Dropped: 0 });
});

test('round-trips byte for byte', () => {
  const a = parseProduct(product);
  assert.equal(serializeProduct(a.doc, a.doc.order), product);
  const b = parseBoard(board).doc;
  const split = board.replace('## In Progress', '## In Progress\n\n## Blocked').replace('  - state: blocked\n','') + '\n## Dropped\n';
  const normalized = serializeBoard({ name: b.name, milestones: b.milestones, cards: b.cards });
  assert.equal(normalized, split);
  assert.equal(serializeBoard(parseBoard(normalized).doc), normalized);
  assert.equal(serializeBrief(parseBrief(brief, { file: 'F1-thing.md' }).doc), brief);
});

test('lint reports every problem at once and names the check', () => {
  const badBoard = board
    .replace('- T5 — Shipped\n  - pr: https://github.com/DuganLabs/public/pull/1', '- T5 — Shipped')
    .replace('  - state: blocked', '  - state: done')
    .replace('- T1 — Build it\n  - brief: F1', '- T1 — Build it\n  - brief: F9');
  assert.throws(() => loadPm({ app: 'demo', product, board: badBoard, briefs }), (e) => {
    assert.match(e.message, /T5: a card in Done needs pr:/);
    assert.match(e.message, /T3 state 'done' does not belong in this column/);
    assert.match(e.message, /T1: brief F9 does not exist/);
    assert.match(e.message, /F1: card T1 must link back with brief: F1/);
    return true;
  });
  assert.throws(() => loadPm({ app: 'demo', product, board: board.replace('## Review\n', '## Doing\n'), briefs }), /columns must be exactly/);
  const doneBrief = brief.replace('status: accepted', 'status: done');
  assert.throws(() => loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': doneBrief } }), (e) => {
    assert.match(e.message, /done brief needs prs/);
    assert.match(e.message, /1 acceptance criteria are unchecked/);
    assert.match(e.message, /done but card T1 is accepted/);
    return true;
  });
  assert.throws(() => loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief.replace('## Users\n\nOwner.\n\n', '') } }), /missing ## Users/);
  assert.throws(() => loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief.replace(/- \[[ x]\] .*\n/g, 'text\n') } }), /needs at least one/);
  assert.throws(() => loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief.replace('status: accepted', 'status: wip') } }), /status 'wip'/);
  assert.throws(() => loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief.replace('- tier: 0\n', '') } }), /missing "- tier:"/);
  assert.throws(() => loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief.replace('- tier: 0', '- tier: 2') } }), /tier '2' is not allowed/);
  assert.throws(() => loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief.replace('- worker: SEM +1\n', '') } }), /missing "- worker:"/);
  assert.throws(() => loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief.replace('- worker: SEM +1', '- worker: SEM +3') } }), /worker 'SEM \+3'/);
  assert.throws(() => loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief.replace('- worker: SEM +1', '- worker: Bob +1') } }), /worker 'Bob \+1'/);
  assert.throws(() => loadPm({ app: 'demo', product, board: board.replace('  - brief: F1\n  - roadmap: R1', '  - brief: F1\n  - epic: E9'), briefs, epics: [] }), /epic E9 is not in pm\/EPICS.md/);
});

test('runner: cards move between columns only by FSM-legal, role-allowed moves; rejections say why', () => {
  const pm = loadPm({ app: 'demo', product, board, briefs });
  const reply = 'Sure! ```json\n' + JSON.stringify([
    { op: 'add', kind: 'task', title: 'Write docs', props: { brief: 'F1', pr: 'x', state: 'done', 'Bad Key': 1 } },
    { op: 'add', kind: 'roadmap', title: 'Not mine' },
    { op: 'move', id: 'T1', to: 'in_progress', note: 'claimed' },
    { op: 'move', id: 'T2', to: 'done' },
    { op: 'move', id: 'T9', to: 'done' },
    { op: 'add', kind: 'task', title: 'build IT' },
    { op: 'move', id: 'F1', to: 'done' },
  ]) + '\n```';
  const { pm: next, applied, rejected } = applyProposals(pm, parseProposals(reply), { role: 'sem', at: '2026-12-05T10:00:00Z' });
  assert.match(applied[0].id, /^T\d{6}$/);
  assert.equal(applied[1].id, 'T1');
  const newT = applied[0].id;
  const t6 = next.project.backlog.find((t) => t.id === newT);
  assert.equal(t6.status, 'proposed');
  assert.deepEqual(t6.props, { brief: 'F1', by: 'sem' });
  assert.equal(next.briefs[0].props.cards, 'T1, T2', 'the brief file is not edited when a card is added (its cards are derived from the cards that name it)');
  assert.equal(next.project.backlog.find((t) => t.id === 'T1').props.last, 'accepted -> in_progress by sem 2026-12-05 (claimed)');
  assert.deepEqual(rejected.map((r) => r.why.replace(/ \(.*$/, '')), [
    'sem may not add roadmap items',
    'T2: done needs proof: a merged PR',
    'no item T9',
    "duplicate title 'build IT'",
    'F1: accepted -> done is not a lifecycle move',
  ]);
  const out = serializeBoard({ name: next.project.name, milestones: [], cards: next.project.backlog });
  assert.match(out, /## In Progress\n\n- T1 — Build it/);
  const again = loadPm({ app: 'demo', product, board: out, briefs: { 'F1-thing.md': serializeBrief(next.briefs[0]) } });
  assert.equal(again.project.backlog.length, 6);
  assert.equal(pm.project.backlog.length, 5, 'input not mutated');
});

test('TPM writes a brief from the template', () => {
  const pm = loadPm({ app: 'demo', product, board, briefs });
  const { pm: next, applied } = applyProposals(pm, [{ op: 'add', kind: 'brief', title: 'Faster demos!', props: { roadmap: 'R1' }, fill: { problem: 'Slow.', acceptance: 'Under a second' } }], { role: 'tpm' });
  assert.match(applied[0].id, /^F\d{6}$/);
  const b = next.briefs[1];
  assert.equal(b.file, `${applied[0].id}-faster-demos.md`);
  const md = serializeBrief(b);
  assert.match(md, /- status: proposed/);
  assert.match(md, /## Problem\n\nSlow\./);
  assert.match(md, /- \[ \] Under a second/);
  loadPm({ app: 'demo', product, board, briefs: { ...briefs, [b.file]: md } });
});

test('garbage model output applies nothing', () => {
  assert.deepEqual(parseProposals('no json here'), []);
  assert.deepEqual(parseProposals('[not json'), []);
});

test('queue (Ready column -> meshq argv) and report are deterministic', () => {
  const pm = loadPm({ app: 'demo', product, board, briefs });
  const q = queueItems(pm);
  assert.deepEqual(q.map((x) => x.id), ['T1']);
  assert.deepEqual(q[0].argv.slice(0, 6), ['add', '--to', 'openclaw@mini', '--kind', 'work', '--title']);
  assert.match(q[0].argv.at(-1), /BOARD\.md and brief F1/);
  assert.match(q[0].argv.at(-1), /PM: demo\/T1/);
  assert.match(q[0].argv.at(-1), /does not move the column/);
  const r = report(pm);
  assert.deepEqual(r.ready, ['T1 Build it']);
  assert.deepEqual(r.blocked, ['T3 Stuck']);
  assert.match(buildPrompt('sem', pm).user, /Kinds you may add: milestone, task/);
  assert.match(buildPrompt('tpm', pm).user, /Kinds you may add: roadmap, metric, brief/);
  assert.throws(() => buildPrompt('ceo', pm), /no role pack/);
});

test('every app board, brief and the epics file lint clean, round-trip, and hold no emails', async () => {
  const root = new URL('../../../', import.meta.url);
  const { readAll } = await import(new URL('tools/pm/lib.mjs', root));
  const { pms, epics, errors } = readAll(fileURLToPath(root));
  assert.deepEqual(errors, []);
  assert.ok(pms.length >= 11, `expected every domain app, got ${pms.length}`);
  assert.ok(epics.length >= 1);
  for (const pm of pms) {
    const dir = new URL(`apps/${pm.app}/pm/`, root);
    const files = [readFileSync(new URL('product.md', dir), 'utf8')];
    for (const f of readdirSync(new URL('cards/', dir)).filter((x) => x.endsWith('.md'))) {
      const md = readFileSync(new URL(`cards/${f}`, dir), 'utf8');
      const c = parseCard(md, { file: f });
      assert.deepEqual(c.errors, [], `${pm.app}/cards/${f}`);
      assert.equal(serializeCard(c.doc), md, `${pm.app}/cards/${f} round-trips`);
      files.push(md);
    }
    assert.equal(pm.project.backlog.length, files.length - 1, `${pm.app}: every card file loads`);
    const p = parseProduct(files[0]).doc;
    assert.equal(serializeProduct(p, p.order), files[0], `${pm.app} product.md round-trips`);
    for (const f of readdirSync(new URL('briefs/', dir)).filter((x) => x.endsWith('.md'))) {
      const md = readFileSync(new URL(`briefs/${f}`, dir), 'utf8');
      assert.equal(serializeBrief(parseBrief(md, { file: f }).doc), md, `${pm.app}/${f} round-trips`);
      files.push(md);
    }
    assert.ok(pm.briefs.length >= 1 && pm.briefs.length <= 60, `${pm.app} has ${pm.briefs.length} briefs (expected 1-60)`);
    assert.doesNotMatch(files.join('\n'), /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, pm.app);
  }
  assert.equal(parseEpics(readFileSync(new URL('pm/EPICS.md', root), 'utf8')).errors.length, 0);
});
