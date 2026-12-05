// The PM agent loop, model-agnostic and side-effect free. tools/pm/agent.mjs wires it to
// a model (local Ollama first, Hermes/OpenRouter second, none = deterministic only) and
// to the repo files. Every agent change goes through the lifecycle FSM, so a model can
// propose anything but only legal, role-allowed moves land; each refusal names the check.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transition, refusal, OPEN, isState } from './fsm.js';
import { nextId, summary } from './model.js';

const PACK_DIR = new URL('../agents/', import.meta.url);
export const ROLE_PACKS = { 'product-manager': 'product-manager.md', 'project-manager': 'project-manager.md' };

export function rolePack(role) {
  const f = ROLE_PACKS[role];
  if (!f) throw new Error(`no role pack for '${role}' (have: ${Object.keys(ROLE_PACKS).join(', ')})`);
  return readFileSync(fileURLToPath(new URL(f, PACK_DIR)), 'utf8');
}

const KINDS_FOR = { 'product-manager': ['roadmap', 'spec', 'metric'], 'project-manager': ['milestone', 'task'] };

/** System + user prompt for one role over one app's PM model. Small on purpose (local models). */
export function buildPrompt(role, pm, { context = '' } = {}) {
  const system = rolePack(role);
  const user = [
    `App: ${pm.app}. Today: ${new Date().toISOString().slice(0, 10)}.`,
    'Current PM model (JSON):',
    JSON.stringify({ product: pm.product, project: pm.project }),
    `Status counts: ${JSON.stringify(summary(pm))}`,
    context ? `Extra context (repo facts only):\n${context}` : '',
    `Reply with ONLY a JSON array of proposals. Kinds you may add: ${KINDS_FOR[role].join(', ')}.`,
    'Shapes: {"op":"add","kind":"task","title":"...","props":{"milestone":"M1","roadmap":"R1","size":"S","why":"..."}}',
    '        {"op":"move","id":"T3","to":"in_progress","note":"why"}',
    'At most 5 proposals. No secrets, no personal data, no invented facts: unknowns stay out.',
  ].filter(Boolean).join('\n');
  return { system, user };
}

/** Pull the first JSON array out of a model reply (models like to wrap it in prose or fences). */
export function parseProposals(text) {
  const s = String(text ?? '');
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  try {
    const v = JSON.parse(s.slice(start, end + 1));
    return Array.isArray(v) ? v.filter((p) => p && typeof p === 'object') : [];
  } catch {
    return [];
  }
}

const LIST = { roadmap: ['product', 'roadmap'], spec: ['product', 'specs'], metric: ['product', 'metrics'], milestone: ['project', 'milestones'], task: ['project', 'backlog'] };
const clean = (v, n = 160) => String(v ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * Apply proposals as `role`. Returns { pm, applied[], rejected[] } — the input is not mutated.
 * Adds always enter as `proposed` (an agent cannot add something already accepted).
 */
export function applyProposals(pm, proposals, { role, at = new Date().toISOString() }) {
  const next = structuredClone(pm);
  const applied = [];
  const rejected = [];
  const find = (id) => {
    for (const [doc, key] of Object.values(LIST)) {
      const i = next[doc][key].findIndex((x) => x.id === id);
      if (i >= 0) return { list: next[doc][key], i };
    }
    return null;
  };
  for (const p of proposals.slice(0, 10)) {
    if (p.op === 'add') {
      const where = LIST[p.kind];
      if (!where) { rejected.push({ p, why: `unknown kind '${p.kind}'` }); continue; }
      if (!KINDS_FOR[role]?.includes(p.kind)) { rejected.push({ p, why: `${role} may not add ${p.kind} items (allowed: ${KINDS_FOR[role]?.join(', ')})` }); continue; }
      const title = clean(p.title);
      if (!title) { rejected.push({ p, why: 'add needs a title' }); continue; }
      const list = next[where[0]][where[1]];
      if (list.some((x) => x.title.toLowerCase() === title.toLowerCase())) { rejected.push({ p, why: `duplicate title '${title}'` }); continue; }
      const props = {};
      for (const [k, v] of Object.entries(p.props ?? {})) if (/^[a-z][a-z0-9_]*$/.test(k) && k !== 'pr') props[k] = clean(v, 200);
      for (const ref of ['milestone', 'roadmap', 'spec']) {
        if (props[ref] && !find(props[ref])) { delete props[ref]; }
      }
      props.by = role;
      const item = { id: nextId(next, p.kind), kind: p.kind, status: 'proposed', title, props };
      list.push(item);
      applied.push({ op: 'add', id: item.id, title });
    } else if (p.op === 'move') {
      const hit = find(p.id);
      if (!hit) { rejected.push({ p, why: `no item ${p.id}` }); continue; }
      if (!isState(p.to)) { rejected.push({ p, why: `unknown state '${p.to}'` }); continue; }
      const item = hit.list[hit.i];
      const why = refusal(item, p.to, { role });
      if (why) { rejected.push({ p, why: `${p.id}: ${why}` }); continue; }
      const { history: _h, ...moved } = transition(item, p.to, { role, at, note: clean(p.note) });
      moved.props = { ...moved.props, last: `${item.status} -> ${p.to} by ${role} ${at.slice(0, 10)}${p.note ? ` (${clean(p.note, 80)})` : ''}` };
      hit.list[hit.i] = moved;
      applied.push({ op: 'move', id: p.id, from: item.status, to: p.to });
    } else {
      rejected.push({ p, why: `unknown op '${p.op}' (use add or move)` });
    }
  }
  return { pm: next, applied, rejected };
}

/**
 * Accepted tasks not yet on the agent queue, as meshq `add` argv (not executed here).
 * Default lane is local (openclaw@mini) so routine work stays off paid models.
 */
export function queueItems(pm, { lane = 'openclaw@mini' } = {}) {
  return pm.project.backlog
    .filter((t) => t.status === 'accepted' && !t.props.meshq)
    .map((t) => ({
      id: t.id,
      argv: ['add', '--to', t.props.lane ?? lane, '--kind', 'work', '--title', `[${pm.app}] ${t.id} ${t.title}`,
        '--body', [`PM task ${t.id} for apps/${pm.app} (see apps/${pm.app}/pm/project.md).`, t.props.why ? `Why: ${t.props.why}` : '', t.props.roadmap ? `Roadmap: ${t.props.roadmap}` : '', 'Read repo-index/INDEX.md first. When the PR merges, set pr: <url> and move the task to review/done in project.md.'].filter(Boolean).join('\n')],
    }));
}

/** Deterministic health report (no model): what is stuck, what is next. */
export function report(pm) {
  const s = summary(pm);
  const blocked = pm.project.backlog.filter((t) => t.status === 'blocked').map((t) => `${t.id} ${t.title}`);
  const ready = pm.project.backlog.filter((t) => t.status === 'accepted').map((t) => `${t.id} ${t.title}`);
  const review = pm.project.backlog.filter((t) => t.status === 'review').map((t) => `${t.id} ${t.title}`);
  const orphanRoadmap = pm.product.roadmap.filter((r) => OPEN.has(r.status) && r.status !== 'proposed' && !pm.project.backlog.some((t) => t.props.roadmap === r.id)).map((r) => `${r.id} ${r.title}`);
  return { app: pm.app, counts: s, ready, blocked, review, roadmapWithoutTasks: orphanRoadmap };
}
