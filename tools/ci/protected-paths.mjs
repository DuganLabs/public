#!/usr/bin/env node
// CODEOWNERS routes reviews. The check distinguishes owner-operated internal
// work from other protected changes. Neither case authorizes a deployment.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const OWNER_ID = 23459839;
const REPO_ID = 1189076230;

export const isProtected = (f) =>
  /^services\/leads(\/|$)/.test(f) ||
  /(^|\/)auth\//.test(f) ||
  /(^|\/)wrangler\.[^/]+$/.test(f) ||
  /(^|\/)deploy\.json$/.test(f) ||
  /^(\.github|tools\/ci)(\/|$)/.test(f) ||
  f === 'AGENTS.md';

export function evaluateProtectedPaths({ pr, files, expectedHead, senderId, reviews = [] }) {
  if (!/^[a-f0-9]{40}$/.test(expectedHead) || pr.head?.sha !== expectedHead ||
      pr.base?.repo?.id !== REPO_ID || !Array.isArray(files) ||
      files.length !== pr.changed_files || files.some(f => !f?.filename ||
        (f.status === 'renamed' && !f.previous_filename))) {
    return { ok: false, message: 'Missing or stale PR data. Run checks for the current head.' };
  }
  const count = files.filter(f => isProtected(f.filename) || isProtected(f.previous_filename)).length;
  if (!count) return { ok: true, message: 'No protected paths in this PR.' };

  // Only GitHub account and repository IDs from the event and API are used.
  // An internal change is classified as such, never as an independent review.
  const internal = pr.user?.id === OWNER_ID && pr.head.repo?.id === REPO_ID && senderId === OWNER_ID;
  if (internal) return { ok: true, message: 'Owner-operated internal PR. CI and release gates still apply.' };

  // GitHub returns reviews chronologically. A later change request or
  // dismissal invalidates approval. Ordinary comments leave it intact.
  const decision = reviews.findLast(r => r.user?.id === OWNER_ID &&
    ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state));
  if (pr.user?.id && pr.user.id !== OWNER_ID && decision?.state === 'APPROVED' && decision.commit_id === expectedHead) {
    return { ok: true, message: 'Owner review matches the current head.' };
  }
  return { ok: false, message: 'Protected changes require owner review on the current head.' };
}

function gh(path, paged = false) {
  const args = ['api', '-H', 'Accept: application/vnd.github+json', path];
  if (paged) args.push('--paginate', '--slurp');
  const result = JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 20e6 }));
  return paged ? result.flat() : result;
}

function main() {
  const { GITHUB_REPOSITORY: repo, PR_HEAD: expectedHead, EVENT_SENDER } = process.env;
  const n = process.env.PR_NUMBER;
  if (repo !== 'DuganLabs/public' || !/^[1-9]\d*$/.test(n)) throw new Error('Invalid PR context');
  const path = 'repos/' + repo + '/pulls/' + n;
  const pr = gh(path);
  const files = gh(path + '/files?per_page=100', true);
  const reviews = pr.user?.id !== OWNER_ID && files.some(f => isProtected(f.filename) || isProtected(f.previous_filename)) ? gh(path + '/reviews?per_page=100', true) : [];
  const result = evaluateProtectedPaths({ pr, files, expectedHead, senderId: Number(EVENT_SENDER), reviews });
  if (!result.ok || gh(path).head.sha !== expectedHead) {
    console.error('::error::' + (result.ok ? 'PR changed during verification.' : result.message));
    process.exitCode = 1;
  } else {
    console.log(expectedHead + ' ' + result.message);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
