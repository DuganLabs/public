#!/usr/bin/env node
// Fail a PR check (and so block auto-merge) when the diff touches a protected
// path and warrendugan has not approved the current head SHA.
// Protected: services/leads/**, **/auth/**, **/wrangler.*, **/deploy.json, .github/**
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const OWNER = 'warrendugan';
export const isProtected = (f) =>
  /^services\/leads(\/|$)/.test(f) ||
  /(^|\/)auth\//.test(f) ||
  /(^|\/)wrangler\.[^/]+$/.test(f) ||
  /(^|\/)deploy\.json$/.test(f) ||
  /^\.github(\/|$)/.test(f);

function gh(path) {
  const out = execFileSync('gh', ['api', '--paginate', path], { encoding: 'utf8', maxBuffer: 20e6 });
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
  const hit = files.filter((f) => isProtected(f.filename));
  if (hit.length === 0) {
    console.log('ok  no protected paths in this PR');
    return;
  }
  const listed = hit.map((f) => f.filename).join(', ');
  console.log(`protected paths changed: ${listed}`);
  const reviews = gh(`/repos/${repo}/pulls/${n}/reviews`);
  const head = pr.head.sha;
  const approved = reviews.some((r) => r.user?.login === OWNER && r.state === 'APPROVED' && r.commit_id === head);
  if (approved) {
    console.log(`ok  @${OWNER} approved ${head.slice(0, 8)}`);
    return;
  }
  const earlier = reviews.some((r) => r.user?.login === OWNER && r.state === 'APPROVED');
  const hint = earlier
    ? ` @${OWNER} approved an earlier commit; a new approval on ${head.slice(0, 8)} is required.`
    : ` Ask @${OWNER} to review and approve.`;
  console.log(`::error::Protected-path change needs an approving review from @${OWNER} on head ${head.slice(0, 8)}.${hint} Files: ${listed}`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
