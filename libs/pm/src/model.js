// PM model. Source of truth is repo markdown that agents change through PRs:
//
//   apps/<app>/pm/product.md            vision, personas, roadmap (R#), metrics (K#)
//   apps/<app>/pm/BOARD.md              markdown kanban: Backlog / Ready / In Progress / Review / Done
//   apps/<app>/pm/briefs/F#-<slug>.md   feature briefs (template: libs/pm/templates/brief.md)
//   pm/EPICS.md                         cross-app epics (E#), rolled up into the root BOARD.md
//
// This module parses them, lints them (lint() returns every problem at once, CI fails on any),
// and writes them back byte for byte (round-trip safe), so tools never hand-edit markdown.
//
//   product: { name, vision, personas[], roadmap[], specs[], metrics[], notes{} }
//   board:   { name, milestones[], cards[] }      card status comes from its column (+ `state:`)
//   brief:   { id, slug, file, title, status, props{}, sections[{ name, text }] }
//   item:    { id, kind, status, title, props{} }
import { isState, STATES, refusal } from './fsm.js';

export const PRODUCT_SECTIONS = { Vision: 'text', Personas: 'personas', Roadmap: 'roadmap', Specs: 'spec', Metrics: 'metric' };
export const ID_PREFIX = { roadmap: 'R', spec: 'S', metric: 'K', milestone: 'M', task: 'T', brief: 'F', epic: 'E' };

/** Kanban columns, in order, and the lifecycle states each one holds (first = default). */
export const COLUMNS = [
  ['Backlog', ['proposed', 'idea']],
  ['Ready', ['accepted']],
  ['In Progress', ['in_progress', 'blocked']],
  ['Review', ['review']],
  ['Done', ['done', 'dropped']],
];
export const columnOf = (status) => COLUMNS.find(([, states]) => states.includes(status))?.[0];

/** Brief execution fields (docs/agentic/brief-dispatch-policy.md). Tier 2 (OpenRouter) is off: Warren declined the budget. */
export const BRIEF_TIERS = ['0', '1', '3'];
export const BRIEF_WORKER_ROLES = ['CAO', 'CTO', 'CDO', 'CGO', 'CIO', 'SEM', 'TPM'];
export const BRIEF_MAX_HELPERS = 2;
const WORKER = new RegExp(`^(${BRIEF_WORKER_ROLES.join('|')}) \\+([0-${BRIEF_MAX_HELPERS}])$`);

export const BRIEF_SECTIONS = ['Problem', 'Users', 'Outcome', 'Scope', 'Acceptance criteria', 'Metrics', 'Links'];
export const BOARD_INTRO = 'Kanban for this app. Columns follow the libs/pm lifecycle FSM (docs/agentic/pm.md). Move a card by moving its line in a PR; agents use `node tools/pm/agent.mjs`. Rolled up into the root BOARD.md.';

const ITEM = /^- \[([a-z_]+)\]\s+([A-Z]\d+)\s+[—-]\s+(.+?)\s*$/;
const CARD = /^- ([A-Z]\d+)\s+[—-]\s+(.+?)\s*$/;
const PROP = /^ {2}- ([a-z][a-z0-9_]*):\s*(.*?)\s*$/;
const META = /^- ([a-z][a-z0-9_]*):\s*(.*?)\s*$/;
const PERSONA = /^- \*\*(.+?)\*\*:\s*(.+?)\s*$/;

function sections(md) {
  const out = { title: '', head: [], order: [], body: {} };
  let cur = null;
  for (const line of md.replace(/\r\n/g, '\n').split('\n')) {
    const h1 = /^# (.+)$/.exec(line);
    const h2 = /^## (.+?)\s*$/.exec(line);
    if (h1 && !out.title && !cur) { out.title = h1[1].trim(); continue; }
    if (h2) { cur = h2[1]; out.order.push(cur); out.body[cur] = []; continue; }
    if (cur) out.body[cur].push(line); else out.head.push(line);
  }
  const trim = (lines) => {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    while (lines.length && !lines[0].trim()) lines.shift();
    return lines;
  };
  trim(out.head);
  for (const k of out.order) trim(out.body[k]);
  return out;
}

function parseLines(lines, { kind, errors, where, card = null }) {
  const items = [];
  let cur = null;
  for (const [i, line] of lines.entries()) {
    if (!line.trim() || /^<!--.*-->$/.test(line.trim())) continue;
    const m = card ? CARD.exec(line) : ITEM.exec(line);
    if (m) {
      if (card) {
        const [, id, title] = m;
        cur = { id, kind, status: card[0], title, props: {} };
      } else {
        const [, status, id, title] = m;
        if (!isState(status)) errors.push(`${where}: ${id} has unknown status '${status}' (use one of ${STATES.join(', ')})`);
        cur = { id, kind, status, title, props: {} };
      }
      items.push(cur);
      continue;
    }
    const p = PROP.exec(line);
    if (p && cur) { cur.props[p[1]] = p[2]; continue; }
    errors.push(`${where}: line ${i + 1} is not ${card ? 'a card ("- T1 — Title")' : 'an item ("- [status] ID — Title")'} or a prop ("  - key: value"): ${line.trim().slice(0, 80)}`);
  }
  if (card) {
    for (const it of items) {
      if (it.props.state === undefined) continue;
      if (!card.includes(it.props.state)) errors.push(`${where}: ${it.id} state '${it.props.state}' does not belong in this column (allowed: ${card.join(', ')})`);
      else it.status = it.props.state;
    }
  }
  return items;
}

const nameOf = (title) => title.replace(/\s+[—-]\s+(product|project|board)\s*$/i, '').trim();

export function parseProduct(md, { where = 'product.md' } = {}) {
  const errors = [];
  const s = sections(md);
  const doc = { name: nameOf(s.title), vision: '', personas: [], roadmap: [], specs: [], metrics: [], notes: {}, order: s.order };
  for (const k of s.order) {
    const kind = PRODUCT_SECTIONS[k];
    const w = `${where} ## ${k}`;
    if (kind === 'text') doc.vision = s.body[k].join('\n').trim();
    else if (kind === 'personas') {
      for (const line of s.body[k]) {
        if (!line.trim()) continue;
        const m = PERSONA.exec(line);
        if (m) doc.personas.push({ name: m[1], need: m[2] });
        else errors.push(`${w}: persona lines are "- **Name**: need": ${line.trim().slice(0, 80)}`);
      }
    } else if (kind) doc[kind === 'roadmap' ? 'roadmap' : `${kind}s`] = parseLines(s.body[k], { kind, errors, where: w });
    else doc.notes[k] = s.body[k].join('\n');
  }
  return { doc, errors };
}

export function parseBoard(md, { where = 'BOARD.md' } = {}) {
  const errors = [];
  const s = sections(md);
  const doc = { name: nameOf(s.title), milestones: [], cards: [] };
  const cols = new Map(COLUMNS);
  const seen = [];
  for (const k of s.order) {
    const w = `${where} ## ${k}`;
    if (k === 'Milestones') doc.milestones = parseLines(s.body[k], { kind: 'milestone', errors, where: w });
    else if (cols.has(k)) { seen.push(k); doc.cards.push(...parseLines(s.body[k], { kind: 'task', errors, where: w, card: cols.get(k) })); }
    else errors.push(`${w}: unknown section (board sections: Milestones, ${COLUMNS.map(([c]) => c).join(', ')})`);
  }
  const want = COLUMNS.map(([c]) => c);
  if (seen.join('|') !== want.join('|')) errors.push(`${where}: columns must be exactly ${want.join(', ')} in that order (found ${seen.join(', ') || 'none'})`);
  return { doc, errors };
}

const slugify = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48).replace(/-$/, '');
export const briefFile = (id, title) => `${id}-${slugify(title)}.md`;

export function parseBrief(md, { file = '', where = file || 'brief' } = {}) {
  const errors = [];
  const s = sections(md);
  const m = /^([A-Z]\d+)\s+[—-]\s+(.+)$/.exec(s.title);
  if (!m) errors.push(`${where}: title must be "# F1 — Title"`);
  const [, id = '', title = ''] = m ?? [];
  const props = {};
  for (const line of s.head) {
    if (!line.trim()) continue;
    const p = META.exec(line);
    if (p) props[p[1]] = p[2];
    else errors.push(`${where}: header lines are "- key: value": ${line.trim().slice(0, 80)}`);
  }
  const brief = {
    id, kind: 'brief', slug: file.replace(/^[A-Z]\d+-|\.md$/g, ''), file, title,
    status: props.status ?? '', props, sections: s.order.map((name) => ({ name, text: s.body[name].join('\n') })),
  };
  delete brief.props.status;
  if (!isState(brief.status)) errors.push(`${where}: status '${brief.status}' is not a lifecycle state (${STATES.join(', ')})`);
  if (!('tier' in brief.props)) errors.push(`${where}: missing "- tier:" (one of ${BRIEF_TIERS.join(', ')}; docs/agentic/brief-dispatch-policy.md)`);
  else if (!BRIEF_TIERS.includes(brief.props.tier)) errors.push(`${where}: tier '${brief.props.tier}' is not allowed (use ${BRIEF_TIERS.join(', ')}; tier 2 is off)`);
  if (!('worker' in brief.props)) errors.push(`${where}: missing "- worker:" (e.g. "CAO +1"; roles ${BRIEF_WORKER_ROLES.join(', ')}, helpers 0-${BRIEF_MAX_HELPERS})`);
  else if (!WORKER.test(brief.props.worker)) errors.push(`${where}: worker '${brief.props.worker}' must be "<ROLE> +<helpers>" (roles ${BRIEF_WORKER_ROLES.join(', ')}, helpers 0-${BRIEF_MAX_HELPERS})`);
  if (file && id && !file.startsWith(`${id}-`)) errors.push(`${where}: file name must start with ${id}-`);
  const names = brief.sections.map((x) => x.name);
  for (const need of BRIEF_SECTIONS) if (!names.includes(need)) errors.push(`${where}: missing ## ${need} (template: libs/pm/templates/brief.md)`);
  const ac = brief.sections.find((x) => x.name === 'Acceptance criteria')?.text ?? '';
  if (names.includes('Acceptance criteria') && !/^- \[[ x]\] /m.test(ac)) errors.push(`${where}: Acceptance criteria needs at least one "- [ ] ..." checkbox`);
  return { doc: brief, errors };
}

/** Acceptance-criteria progress for a brief: { done, total }. */
export function acProgress(brief) {
  const ac = brief.sections.find((x) => x.name === 'Acceptance criteria')?.text ?? '';
  const all = ac.match(/^- \[[ x]\] /gm) ?? [];
  return { done: all.filter((x) => x.includes('[x]')).length, total: all.length };
}

const list = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Cross-file lint. Every rule names the item and the check that failed. */
export function lint({ product, board, briefs = [], epics = null }) {
  const errors = [];
  const all = [...product.roadmap, ...product.specs, ...product.metrics, ...board.milestones, ...board.cards, ...briefs];
  const seen = new Set();
  for (const it of all) {
    if (seen.has(it.id)) errors.push(`duplicate id ${it.id}`);
    seen.add(it.id);
    if (it.id[0] !== ID_PREFIX[it.kind]) errors.push(`${it.id}: ${it.kind} ids start with ${ID_PREFIX[it.kind]}`);
  }
  const ids = (xs) => new Set(xs.map((x) => x.id));
  const refs = { milestone: ids(board.milestones), roadmap: ids(product.roadmap), spec: ids(product.specs), brief: ids(briefs) };
  for (const it of [...board.cards, ...board.milestones, ...briefs, ...product.specs]) {
    for (const [key, set] of Object.entries(refs)) {
      const v = it.props[key];
      if (v && !set.has(v)) errors.push(`${it.id}: ${key} ${v} does not exist`);
    }
    if (epics && it.props.epic && !epics.some((e) => e.id === it.props.epic)) errors.push(`${it.id}: epic ${it.props.epic} is not in pm/EPICS.md`);
  }
  for (const c of board.cards) {
    if (c.status === 'done' && !c.props.pr) errors.push(`${c.id}: a card in Done needs pr: <merged PR url> (nothing is done on a promise)`);
  }
  const cardById = new Map(board.cards.map((c) => [c.id, c]));
  for (const b of briefs) {
    for (const cid of list(b.props.cards)) {
      const c = cardById.get(cid);
      if (!c) errors.push(`${b.id}: card ${cid} is not on the board`);
      else if (c.props.brief !== b.id) errors.push(`${b.id}: card ${cid} must link back with brief: ${b.id}`);
    }
    if (b.status === 'done') {
      if (!list(b.props.prs).length) errors.push(`${b.id}: a done brief needs prs: <merged PR urls>`);
      const p = acProgress(b);
      if (p.done !== p.total) errors.push(`${b.id}: done but ${p.total - p.done} acceptance criteria are unchecked`);
      for (const cid of list(b.props.cards)) if (cardById.get(cid) && cardById.get(cid).status !== 'done') errors.push(`${b.id}: done but card ${cid} is ${cardById.get(cid).status}`);
    }
  }
  for (const c of board.cards) {
    if (c.props.brief && refs.brief.has(c.props.brief)) {
      const b = briefs.find((x) => x.id === c.props.brief);
      if (!list(b.props.cards).includes(c.id)) errors.push(`${c.id}: brief ${b.id} must list it in cards:`);
    }
  }
  if (!product.vision) errors.push('product.md needs a ## Vision');
  return errors;
}

/** Parse + lint one app. Throws with every error at once. */
export function loadPm({ app = '', product, board, briefs = {}, epics = null }) {
  const errors = [];
  const a = parseProduct(product, { where: `${app}/pm/product.md` });
  const b = parseBoard(board, { where: `${app}/pm/BOARD.md` });
  errors.push(...a.errors, ...b.errors);
  const bs = Object.keys(briefs).sort((x, y) => Number(x.slice(1).split('-')[0]) - Number(y.slice(1).split('-')[0])).map((file) => {
    const r = parseBrief(briefs[file], { file, where: `${app}/pm/briefs/${file}` });
    errors.push(...r.errors);
    return r.doc;
  });
  errors.push(...lint({ product: a.doc, board: b.doc, briefs: bs, epics }).map((e) => `${app}: ${e}`));
  if (errors.length) throw new Error(`PM files invalid:\n- ${errors.join('\n- ')}`);
  const { order: _o, ...productDoc } = a.doc;
  return { app, product: productDoc, project: { name: b.doc.name, milestones: b.doc.milestones, backlog: b.doc.cards }, briefs: bs };
}

const itemLines = (items) => items.flatMap((it) => [
  `- [${it.status}] ${it.id} — ${it.title}`,
  ...Object.entries(it.props).map(([k, v]) => `  - ${k}: ${v}`),
]);

export function serializeProduct(doc, order = Object.keys(PRODUCT_SECTIONS)) {
  const keys = [...new Set([...order, ...Object.keys(doc.notes ?? {})])];
  const out = [`# ${doc.name} — product`, ''];
  for (const k of keys) {
    const kind = PRODUCT_SECTIONS[k];
    let body;
    if (kind === 'text') body = [doc.vision];
    else if (kind === 'personas') body = doc.personas.map((p) => `- **${p.name}**: ${p.need}`);
    else if (kind) body = itemLines(doc[kind === 'roadmap' ? 'roadmap' : `${kind}s`]);
    else if (doc.notes?.[k] !== undefined) body = [doc.notes[k]];
    else continue;
    out.push(`## ${k}`, '', ...body, ...(body.length && body.join('') ? [''] : []));
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

/** Board back to markdown: every card in the column its status belongs to (state: kept only when not the column default). */
export function serializeBoard({ name, milestones = [], cards = [] }) {
  const out = [`# ${name} — board`, '', BOARD_INTRO, ''];
  if (milestones.length) out.push('## Milestones', '', ...itemLines(milestones), '');
  for (const [col, states] of COLUMNS) {
    const inCol = cards.filter((c) => states.includes(c.status));
    out.push(`## ${col}`, '');
    for (const c of inCol) {
      const props = { ...c.props };
      if (c.status === states[0]) delete props.state;
      else props.state = c.status;
      out.push(`- ${c.id} — ${c.title}`, ...Object.entries(props).map(([k, v]) => `  - ${k}: ${v}`));
    }
    if (inCol.length) out.push('');
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

export function serializeBrief(b) {
  const out = [`# ${b.id} — ${b.title}`, '', `- status: ${b.status}`, ...Object.entries(b.props).map(([k, v]) => `- ${k}: ${v}`), ''];
  for (const s of b.sections) out.push(`## ${s.name}`, '', ...(s.text ? [s.text, ''] : []));
  return out.join('\n').replace(/\n+$/, '\n');
}

/** New brief from the template sections (agents fill it in through PRs). */
export function newBrief({ id, title, props = {}, fill = {} }) {
  const text = {
    Problem: fill.problem ?? 'todo',
    Users: fill.users ?? 'todo',
    Outcome: fill.outcome ?? 'todo',
    Scope: fill.scope ?? 'In: todo\nOut: todo',
    'Acceptance criteria': fill.acceptance ?? '- [ ] todo',
    Metrics: fill.metrics ?? 'todo',
    Links: fill.links ?? '',
  };
  return { id, kind: 'brief', title, slug: briefFile(id, title).slice(id.length + 1, -3), file: briefFile(id, title), status: 'proposed', props: { owner: 'tpm', tier: '0', worker: 'SEM +1', cards: '', prs: '', ...props }, sections: BRIEF_SECTIONS.map((name) => ({ name, text: text[name] })) };
}

/** Next free id for a kind, e.g. nextId(pm, 'task') -> 'T7'. */
export function nextId(pm, kind) {
  const all = [...pm.product.roadmap, ...pm.product.specs, ...pm.product.metrics, ...pm.project.milestones, ...pm.project.backlog, ...(pm.briefs ?? [])];
  const p = ID_PREFIX[kind];
  const max = all.filter((x) => x.id[0] === p).reduce((m, x) => Math.max(m, Number(x.id.slice(1))), 0);
  return `${p}${max + 1}`;
}

/** Card counts per kanban column, plus status counts for every list. */
export function summary(pm) {
  const lists = { roadmap: pm.product.roadmap, metrics: pm.product.metrics, milestones: pm.project.milestones, backlog: pm.project.backlog, briefs: pm.briefs ?? [] };
  const out = { columns: Object.fromEntries(COLUMNS.map(([c, states]) => [c, pm.project.backlog.filter((x) => states.includes(x.status)).length])) };
  for (const [k, items] of Object.entries(lists)) {
    out[k] = { total: items.length };
    for (const it of items) out[k][it.status] = (out[k][it.status] ?? 0) + 1;
  }
  return out;
}

/** Epics (pm/EPICS.md): "- [status] E1 — Title" + props apps: a, b. */
export function parseEpics(md, { where = 'pm/EPICS.md' } = {}) {
  const errors = [];
  const s = sections(md);
  const epics = s.order.includes('Epics') ? parseLines(s.body.Epics, { kind: 'epic', errors, where }) : [];
  if (!s.order.includes('Epics')) errors.push(`${where}: needs a ## Epics section`);
  for (const e of epics) if (e.id[0] !== 'E') errors.push(`${where}: ${e.id}: epic ids start with E`);
  return { epics, intro: s.head.join('\n'), errors };
}

export { refusal, list as splitList };
