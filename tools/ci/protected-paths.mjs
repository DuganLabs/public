#!/usr/bin/env node
// Fail a PR check (and so block auto-merge) when the diff touches a protected
// path and the PR is not labeled warren-approved by warrendugan on the current
// head. Removing the label, or pushing new commits after it was applied, fails
// the check. Companion to .github/CODEOWNERS.
// Protected: services/leads/**, **/auth/**, **/wrangler.*, **/deploy.json, .github/**
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const OWNER = 'warrendugan';
export const APPROVAL_LABEL = 'warren-approved';

export const isProtected = (f) =>
  /^services\/leads(\/|$)/.test(f) ||
  /(^|\/)auth\//.test(f) ||
  /(^|\/)wrangler\.[^/]+$/.test(f) ||
  /(^|\/)deploy\.json$/.test(f) ||
  /^\.github(\/|$)/.test(f);

export function hasApprovalLabel(pr) {
  return (pr.labels ?? []).some((l) => l.name === APPROVAL_LABEL);
}

/** Latest `labeled` event for warren-approved. `events` must be chronological. */
export function latestApprovalLabelEvent(events) {
  let last = null;
  for (const e of events) {
    if (e.event === 'labeled' && e.label?.name === APPROVAL_LABEL) last = e;
  }
  return last;
}

export function hasNewerHeadThanLabel(commits, labeledAt, events = []) {
  const t = Date.parse(labeledAt);
  if (Number.isNaN(t)) return true;
  for (const c of commits) {
    const a = Date.parse(c.commit?.author?.date ?? '');
    const b = Date.parse(c.commit?.committer?.date ?? '');
    const later = Math.max(Number.isNaN(a) ? 0 : a, Number.isNaN(b) ? 0 : b);
    if (later > t) return true;
  }
  for (const e of events) {
    if (e.event !== 'head_ref_force_pushed') continue;
    const d = Date.parse(e.created_at ?? '');
    if (!Number.isNaN(d) && d > t) return true;
  }
  return false;
}

export function evaluateProtectedPaths({ pr, files, events, commits }) {
  const hit = files.filter((f) => isProtected(f.filename));
  if (hit.length === 0) {
    return { ok: true, code: 0, message: 'ok  no protected paths in this PR' };
  }
  const listed = hit.map((f) => f.filename).join(', ');
  const head = pr.head?.sha ?? '';
  const short = head.slice(0, 8);
  if (!hasApprovalLabel(pr)) {
    return {
      ok: false,
      code: 1,
      message: `::error::Protected-path change needs the '${APPROVAL_LABEL}' label applied by @${OWNER} on head ${short}. Files: ${listed}`,
    };
  }
  const ev = latestApprovalLabelEvent(events);
  const actor = ev?.actor?.login;
  if (actor !== OWNER) {
    return {
      ok: false,
      code: 1,
      message: `::error::Protected-path change: '${APPROVAL_LABEL}' must be applied by @${OWNER} (latest labeled actor: ${actor ?? 'none'}). Files: ${listed}`,
    };
  }
  if (hasNewerHeadThanLabel(commits, ev.created_at, events)) {
    return {
      ok: false,
      code: 1,
      message: `::error::Protected-path change: '${APPROVAL_LABEL}' was applied by @${OWNER} before the current head ${short}; re-apply the label on this head. Files: ${listed}`,
    };
  }
  return {
    ok: true,
    code: 0,
    message: `ok  @${OWNER} applied '${APPROVAL_LABEL}' on ${short}`,
  };
}

function gh(path) {
  const out = execFileSync(
    'gh',
    ['api', '--paginate', '-H', 'Accept: application/vnd.github+json', path],
    { encoding: 'utf8', maxBuffer: 20e6 },
  );
  return JSON.parse(out);
}

function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const n = process.env.PR_NUMBER;
  if (!repo || !n) {
    console.error('protected-paths: GITHUB_REPOSITORY and PR_NUMBER are required');
    process.exit(2);
  }
  const pr = gh(`/repos/${repo}/pulls/${n}`);
  const files = gh(`/repos/${repo}/pulls/${n}/files`);
  const events = gh(`/repos/${repo}/issues/${n}/timeline`);
  const commits = gh(`/repos/${repo}/pulls/${n}/commits`);
  const result = evaluateProtectedPaths({ pr, files, events, commits });
  if (result.message) console.log(result.message);
  process.exit(result.code);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
