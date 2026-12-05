import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { parseProduct, parseProject, serializeProduct, serializeProject, loadPm, nextId, summary } from '../src/model.js';
import { applyProposals, parseProposals, queueItems, report, buildPrompt } from '../src/runner.js';

const product = `# Demo — product

## Vision

Make demos easy.

## Personas

- **Owner**: Decides what's next.

## Roadmap

- [accepted] R1 — Ship the thing
  - horizon: now
  - why: Because.

## Specs

- [idea] S1 — Thing spec
  - roadmap: R1

## Metrics

- [accepted] K1 — Signups
  - source: dl-leads D1
`;
const project = `# Demo — project

## Milestones

- [proposed] M1 — First cut
  - roadmap: R1

## Backlog

- [accepted] T1 — Build it
  - roadmap: R1
  - milestone: M1
- [review] T2 — Test it
  - milestone: M1

## Notes

Free text stays.
`;

test('parses product and project markdown into the model', () => {
  const pm = loadPm({ app: 'demo', product, project });
  assert.equal(pm.product.name, 'Demo');
  assert.equal(pm.product.vision, 'Make demos easy.');
  assert.deepEqual(pm.product.personas, [{ name: 'Owner', need: "Decides what's next." }]);
  assert.deepEqual(pm.product.roadmap[0], { id: 'R1', kind: 'roadmap', status: 'accepted', title: 'Ship the thing', props: { horizon: 'now', why: 'Because.' } });
  assert.equal(pm.project.backlog.length, 2);
  assert.equal(pm.project.notes.Notes, 'Free text stays.');
  assert.equal(nextId(pm, 'task'), 'T3');
  assert.equal(summary(pm).backlog.accepted, 1);
});

test('round-trips byte for byte', () => {
  const a = parseProduct(product);
  const b = parseProject(project);
  assert.equal(serializeProduct(a.doc, a.doc.order), product);
  assert.equal(serializeProject(b.doc, b.doc.order), project);
});

test('reports every error at once: bad status, bad line, broken refs, duplicate ids', () => {
  const bad = project.replace('[accepted] T1', '[wip] T1').replace('  - milestone: M1\n- [review]', '  - milestone: M9\n- [idea] T2 — dup\n- [review]');
  assert.throws(() => loadPm({ app: 'demo', product, project: bad.replace('Free text stays.', 'Free text stays.') }), (e) => {
    assert.match(e.message, /unknown status 'wip'/);
    assert.match(e.message, /milestone M9 does not exist/);
    assert.match(e.message, /duplicate id T2/);
    return true;
  });
  assert.throws(() => loadPm({ product: product.replace('Make demos easy.', ''), project }), /needs a ## Vision/);
  assert.throws(() => loadPm({ product, project: project.replace('## Backlog\n', '## Backlog\nrandom text\n') }), /not an item/);
});

test('runner applies only legal, role-allowed proposals and says why the rest failed', () => {
  const pm = loadPm({ app: 'demo', product, project });
  const reply = 'Sure! ```json\n' + JSON.stringify([
    { op: 'add', kind: 'task', title: 'Write docs', props: { milestone: 'M1', roadmap: 'R1', pr: 'x', 'Bad Key': 1 } },
    { op: 'add', kind: 'roadmap', title: 'Not mine' },
    { op: 'move', id: 'T1', to: 'in_progress', note: 'claimed' },
    { op: 'move', id: 'T2', to: 'done' },
    { op: 'move', id: 'T9', to: 'done' },
    { op: 'add', kind: 'task', title: 'build IT' },
  ]) + '\n```';
  const { pm: next, applied, rejected } = applyProposals(pm, parseProposals(reply), { role: 'project-manager', at: '2026-12-05T10:00:00Z' });
  assert.deepEqual(applied.map((a) => a.id), ['T3', 'T1']);
  const t3 = next.project.backlog.find((t) => t.id === 'T3');
  assert.equal(t3.status, 'proposed');
  assert.deepEqual(t3.props, { milestone: 'M1', roadmap: 'R1', by: 'project-manager' });
  assert.equal(next.project.backlog.find((t) => t.id === 'T1').props.last, 'accepted -> in_progress by project-manager 2026-12-05 (claimed)');
  assert.equal(rejected.length, 4);
  assert.match(rejected[0].why, /may not add roadmap/);
  assert.match(rejected[1].why, /merged PR/);
  assert.match(rejected[2].why, /no item T9/);
  assert.match(rejected[3].why, /duplicate title/);
  assert.equal(pm.project.backlog.length, 2, 'input not mutated');
  // and the result still serializes to valid PM markdown
  const again = loadPm({ app: 'demo', product: serializeProduct(next.product), project: serializeProject(next.project) });
  assert.equal(again.project.backlog.length, 3);
});

test('garbage model output applies nothing', () => {
  assert.deepEqual(parseProposals('no json here'), []);
  assert.deepEqual(parseProposals('[not json'), []);
});

test('queue + report are deterministic', () => {
  const pm = loadPm({ app: 'demo', product, project });
  const q = queueItems(pm);
  assert.equal(q.length, 1);
  assert.deepEqual(q[0].argv.slice(0, 6), ['add', '--to', 'openclaw@mini', '--kind', 'work', '--title']);
  const r = report(pm);
  assert.deepEqual(r.ready, ['T1 Build it']);
  assert.deepEqual(r.review, ['T2 Test it']);
  const p = buildPrompt('project-manager', pm);
  assert.match(p.system, /project manager/);
  assert.match(p.user, /Kinds you may add: milestone, task/);
  assert.throws(() => buildPrompt('ceo', pm), /no role pack/);
});

test('every seeded app PM file is valid and free of emails', () => {
  const root = new URL('../../../apps/', import.meta.url);
  const apps = readdirSync(root).filter((a) => existsSync(new URL(`${a}/pm/product.md`, root)));
  assert.ok(apps.length >= 11, `expected every domain app seeded, got ${apps.length}`);
  for (const app of apps) {
    const files = { product: readFileSync(new URL(`${app}/pm/product.md`, root), 'utf8'), project: readFileSync(new URL(`${app}/pm/project.md`, root), 'utf8') };
    loadPm({ app, ...files });
    const a = parseProduct(files.product); const b = parseProject(files.project);
    assert.equal(serializeProduct(a.doc, a.doc.order), files.product, `${app} product.md round-trips`);
    assert.equal(serializeProject(b.doc, b.doc.order), files.project, `${app} project.md round-trips`);
    assert.doesNotMatch(files.product + files.project, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, app);
  }
});
