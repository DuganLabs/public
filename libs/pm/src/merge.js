// Stamp merged-PR proof onto cards and briefs.
//
// A merged pull request names items with a line `PM: <app>/<id>` (id is a T# card or an F# brief),
// or a title that starts with that token. CI writes the pull request URL onto each named item that
// already exists: `pr:` on a card, appended to `prs:` on a brief. The column and status stay put.
// The brief for this (F8) leaves the Done move to the SEM or the owner. The FSM would allow role
// `ci` to enter `done` from `review` once proof is set; this step does not take that move, and it
// never creates an item.
import { splitList } from './model.js';

export const PULL_URL = /^https:\/\/github\.com\/DuganLabs\/public\/pull\/(\d+)$/;

// A line (or a title) that starts with the token. One reference per line. `<app>` is not an app name.
const REF_LINE = /^(?:[-*]\s+)?PM:\s*([A-Za-z0-9][A-Za-z0-9-]*)\/([TtFf]\d+)\b/;

export function parsePmRefs(text) {
  const refs = [];
  const seen = new Set();
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const m = REF_LINE.exec(raw.trim());
    if (!m) continue;
    const ref = { app: m[1].toLowerCase(), id: m[2].toUpperCase() };
    const key = `${ref.app}/${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  return refs;
}

function addPrs(current, url) {
  const parts = splitList(current);
  if (parts.includes(url)) return String(current ?? '');
  if (!parts.length) return url;
  return `${parts.join(', ')}, ${url}`;
}

function noPmLine(text, what) {
  if (String(text).includes('PM:')) throw new Error(`${what} contains a PM: line`);
}

/** Title, body and commit message for the one follow-up pull request. None of them contain `PM:`. */
export function followUpFor(url, updates) {
  const n = PULL_URL.exec(url)?.[1];
  if (!n) throw new Error('pull request url must be https://github.com/DuganLabs/public/pull/<n>');
  const title = `chore(pm): record merged pull request ${n}`;
  const body = `Records proof from ${url} on the cards and briefs that pull request named.\n\nOpened by CI so main stays pull-request only. Squash-merged after verify is green.\n`;
  const message = `${title}\n\nSet ${updates.map((u) => `${u.app} ${u.id} ${u.field}`).join(', ')} from ${url}.\n`;
  const branch = `pm/merge-${n}`;
  noPmLine(title, 'follow-up title');
  noPmLine(body, 'follow-up body');
  noPmLine(message, 'commit message');
  noPmLine(branch, 'branch');
  return { branch, title, body, message };
}

/**
 * Pure. Does not mutate `pms`. Unknown apps and ids are skipped and create nothing.
 * @param {Array} pms models from readAll
 * @param {{url:string,title?:string,body?:string}} src
 */
export function applyMergeProof(pms, { url, title = '', body = '' }) {
  if (!PULL_URL.test(url)) throw new Error('pull request url must be https://github.com/DuganLabs/public/pull/<n>');
  const seen = new Set();
  const refs = [];
  for (const ref of [...parsePmRefs(title), ...parsePmRefs(body)]) {
    const key = `${ref.app}/${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  const next = structuredClone(pms);
  const statusBefore = statuses(next);
  const byApp = new Map(next.map((pm) => [pm.app, pm]));
  const updates = [];
  const skipped = [];
  for (const ref of refs) {
    const pm = byApp.get(ref.app);
    if (!pm) { skipped.push({ ...ref, why: 'no such app' }); continue; }
    if (ref.id.startsWith('T')) {
      const card = pm.project.backlog.find((c) => c.id === ref.id);
      if (!card) { skipped.push({ ...ref, why: 'no such item' }); continue; }
      if (card.props.pr === url) { skipped.push({ ...ref, why: 'already set' }); continue; }
      card.props = { ...card.props, pr: url };
      updates.push({ app: ref.app, id: ref.id, field: 'pr' });
    } else {
      const brief = (pm.briefs ?? []).find((b) => b.id === ref.id);
      if (!brief) { skipped.push({ ...ref, why: 'no such item' }); continue; }
      const prs = addPrs(brief.props.prs ?? '', url);
      if (prs === String(brief.props.prs ?? '')) { skipped.push({ ...ref, why: 'already set' }); continue; }
      brief.props = { ...brief.props, prs };
      updates.push({ app: ref.app, id: ref.id, field: 'prs' });
    }
  }
  if (statuses(next) !== statusBefore) throw new Error('proof changed an item status; the column stays');
  const changed = updates.length > 0;
  const followUp = changed ? followUpFor(url, updates) : null;
  return { pms: next, updates, skipped, changed, message: followUp?.message ?? '', followUp };
}

function statuses(pms) {
  const lines = [];
  for (const pm of pms) {
    for (const c of pm.project.backlog) lines.push(`${pm.app}/${c.id}=${c.status}`);
    for (const b of pm.briefs ?? []) lines.push(`${pm.app}/${b.id}=${b.status}`);
  }
  return lines.join('\n');
}
