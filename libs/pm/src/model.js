// PM model. Source of truth: apps/<app>/pm/product.md and apps/<app>/pm/project.md
// (plain markdown agents can read and change through PRs). This module parses them into
// the model below, validates it, and writes it back unchanged (round-trip safe), so the
// runner can apply proposals without hand-editing markdown.
//
//   product: { name, vision, personas[], roadmap[], specs[], metrics[], notes{} }
//   project: { name, milestones[], backlog[], notes{} }
//   item:    { id, kind, status, title, props{ key: value } }
//
// Item line:  - [status] ID — Title          (status is an FSM state, see fsm.js)
// Item prop:    - key: value                 (two-space indent; one per line)
// Persona:    - **Name**: who they are and what they need
import { isState, STATES } from './fsm.js';

export const PRODUCT_SECTIONS = { Vision: 'text', Personas: 'personas', Roadmap: 'roadmap', Specs: 'spec', Metrics: 'metric' };
export const PROJECT_SECTIONS = { Milestones: 'milestone', Backlog: 'task' };
export const ID_PREFIX = { roadmap: 'R', spec: 'S', metric: 'K', milestone: 'M', task: 'T' };

const ITEM = /^- \[([a-z_]+)\]\s+([A-Z]\d+)\s+[—-]\s+(.+?)\s*$/;
const PROP = /^ {2}- ([a-z][a-z0-9_]*):\s*(.*?)\s*$/;
const PERSONA = /^- \*\*(.+?)\*\*:\s*(.+?)\s*$/;

function sections(md) {
  const out = { title: '', order: [], body: {} };
  let cur = null;
  for (const line of md.replace(/\r\n/g, '\n').split('\n')) {
    const h1 = /^# (.+)$/.exec(line);
    const h2 = /^## (.+?)\s*$/.exec(line);
    if (h1 && !out.title) { out.title = h1[1].trim(); continue; }
    if (h2) { cur = h2[1]; out.order.push(cur); out.body[cur] = []; continue; }
    if (cur) out.body[cur].push(line);
  }
  for (const k of out.order) {
    const lines = out.body[k];
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    while (lines.length && !lines[0].trim()) lines.shift();
  }
  return out;
}

function parseItems(lines, kind, errors, where) {
  const items = [];
  let cur = null;
  for (const [i, line] of lines.entries()) {
    if (!line.trim() || /^<!--.*-->$/.test(line.trim())) continue;
    const m = ITEM.exec(line);
    if (m) {
      const [, status, id, title] = m;
      if (!isState(status)) errors.push(`${where}: ${id} has unknown status '${status}' (use one of ${STATES.join(', ')})`);
      cur = { id, kind, status, title, props: {} };
      items.push(cur);
      continue;
    }
    const p = PROP.exec(line);
    if (p && cur) { cur.props[p[1]] = p[2]; continue; }
    errors.push(`${where}: line ${i + 1} is not an item ("- [status] ID — Title") or a prop ("  - key: value"): ${line.trim().slice(0, 80)}`);
  }
  return items;
}

function parsePersonas(lines, errors, where) {
  const out = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const m = PERSONA.exec(line);
    if (m) out.push({ name: m[1], need: m[2] });
    else errors.push(`${where}: persona lines are "- **Name**: need": ${line.trim().slice(0, 80)}`);
  }
  return out;
}

const nameOf = (title) => title.replace(/\s+[—-]\s+(product|project)\s*$/i, '').trim();

export function parseProduct(md, { where = 'product.md' } = {}) {
  const errors = [];
  const s = sections(md);
  const doc = { name: nameOf(s.title), vision: '', personas: [], roadmap: [], specs: [], metrics: [], notes: {}, order: s.order };
  for (const k of s.order) {
    const kind = PRODUCT_SECTIONS[k];
    if (kind === 'text') doc.vision = s.body[k].join('\n').trim();
    else if (kind === 'personas') doc.personas = parsePersonas(s.body[k], errors, `${where} ## ${k}`);
    else if (kind) doc[kind === 'roadmap' ? 'roadmap' : `${kind}s`] = parseItems(s.body[k], kind, errors, `${where} ## ${k}`);
    else doc.notes[k] = s.body[k].join('\n');
  }
  return { doc, errors };
}

export function parseProject(md, { where = 'project.md' } = {}) {
  const errors = [];
  const s = sections(md);
  const doc = { name: nameOf(s.title), milestones: [], backlog: [], notes: {}, order: s.order };
  for (const k of s.order) {
    const kind = PROJECT_SECTIONS[k];
    if (kind === 'milestone') doc.milestones = parseItems(s.body[k], kind, errors, `${where} ## ${k}`);
    else if (kind === 'task') doc.backlog = parseItems(s.body[k], kind, errors, `${where} ## ${k}`);
    else doc.notes[k] = s.body[k].join('\n');
  }
  return { doc, errors };
}

/** Cross-file checks: unique ids, id prefix matches kind, references resolve. */
export function validate(product, project) {
  const errors = [];
  const all = [...product.roadmap, ...product.specs, ...product.metrics, ...project.milestones, ...project.backlog];
  const seen = new Set();
  for (const it of all) {
    if (seen.has(it.id)) errors.push(`duplicate id ${it.id}`);
    seen.add(it.id);
    if (it.id[0] !== ID_PREFIX[it.kind]) errors.push(`${it.id}: ${it.kind} ids start with ${ID_PREFIX[it.kind]}`);
  }
  const ids = (list) => new Set(list.map((x) => x.id));
  const refs = { milestone: ids(project.milestones), roadmap: ids(product.roadmap), spec: ids(product.specs) };
  for (const it of [...project.backlog, ...product.specs, ...project.milestones]) {
    for (const [key, set] of Object.entries(refs)) {
      const v = it.props[key];
      if (v && !set.has(v)) errors.push(`${it.id}: ${key} ${v} does not exist`);
    }
  }
  if (!product.vision) errors.push('product.md needs a ## Vision');
  return errors;
}

/** Parse + validate one app's pair. Throws with every error at once. */
export function loadPm({ product, project, app = '' }) {
  const a = parseProduct(product, { where: `${app}/pm/product.md` });
  const b = parseProject(project, { where: `${app}/pm/project.md` });
  const errors = [...a.errors, ...b.errors, ...validate(a.doc, b.doc).map((e) => `${app}: ${e}`)];
  if (errors.length) throw new Error(`PM files invalid:\n- ${errors.join('\n- ')}`);
  const { order: _a, ...productDoc } = a.doc;
  const { order: _b, ...projectDoc } = b.doc;
  return { app, product: productDoc, project: projectDoc };
}

const itemLines = (items) => items.flatMap((it) => [
  `- [${it.status}] ${it.id} — ${it.title}`,
  ...Object.entries(it.props).map(([k, v]) => `  - ${k}: ${v}`),
]);

/** Write a product doc back to markdown (sections in their original order, new ones appended). */
export function serializeProduct(doc, order = Object.keys(PRODUCT_SECTIONS)) {
  const keys = [...new Set([...order, ...Object.keys(PRODUCT_SECTIONS), ...Object.keys(doc.notes ?? {})])];
  const out = [`# ${doc.name} — product`, ''];
  for (const k of keys) {
    const kind = PRODUCT_SECTIONS[k];
    let body;
    if (kind === 'text') body = [doc.vision];
    else if (kind === 'personas') body = doc.personas.map((p) => `- **${p.name}**: ${p.need}`);
    else if (kind) body = itemLines(doc[kind === 'roadmap' ? 'roadmap' : `${kind}s`]);
    else if (doc.notes?.[k] !== undefined) body = [doc.notes[k]];
    else continue;
    out.push(`## ${k}`, '', ...body, '');
  }
  return out.join('\n');
}

export function serializeProject(doc, order = Object.keys(PROJECT_SECTIONS)) {
  const keys = [...new Set([...order, ...Object.keys(PROJECT_SECTIONS), ...Object.keys(doc.notes ?? {})])];
  const out = [`# ${doc.name} — project`, ''];
  for (const k of keys) {
    const kind = PROJECT_SECTIONS[k];
    let body;
    if (kind === 'milestone') body = itemLines(doc.milestones);
    else if (kind === 'task') body = itemLines(doc.backlog);
    else if (doc.notes?.[k] !== undefined) body = [doc.notes[k]];
    else continue;
    out.push(`## ${k}`, '', ...body, '');
  }
  return out.join('\n');
}

/** Next free id for a kind, e.g. nextId(pm, 'task') -> 'T7'. */
export function nextId(pm, kind) {
  const all = [...pm.product.roadmap, ...pm.product.specs, ...pm.product.metrics, ...pm.project.milestones, ...pm.project.backlog];
  const p = ID_PREFIX[kind];
  const max = all.filter((x) => x.id[0] === p).reduce((m, x) => Math.max(m, Number(x.id.slice(1))), 0);
  return `${p}${max + 1}`;
}

/** Counts by status for each list (what the /pm page and the runner summarise). */
export function summary(pm) {
  const lists = { roadmap: pm.product.roadmap, specs: pm.product.specs, metrics: pm.product.metrics, milestones: pm.project.milestones, backlog: pm.project.backlog };
  const out = {};
  for (const [k, list] of Object.entries(lists)) {
    out[k] = { total: list.length };
    for (const it of list) out[k][it.status] = (out[k][it.status] ?? 0) + 1;
  }
  return out;
}
