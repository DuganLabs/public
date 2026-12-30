#!/usr/bin/env node
// Deploy plan: decide, per app and per stage, whether a deploy is needed.
//
// An app+stage is skipped only when ALL are true:
//   - no override is active (see forceReason)
//   - its fingerprint (tools/deploy/fingerprint.mjs) could be computed
//   - the newest "deployed" record for that app+stage on main carries the same fingerprint
// Uncertainty selects a deploy. The T4BS Pages review hold below is applied
// AFTER selection, including on forced runs, before emitting either job matrix.
//
// State is the GitHub Actions cache KEY of a tiny marker saved by the deploy job after a
// successful deploy: deployed-v1__<stage>__<app>__<fingerprint>__<run>-<attempt>.
// The newest entry per prefix wins, so a rollback to older bytes still counts as a
// change. Entries expire after 7 days without access, which just means one redeploy.
// Reading uses the workflow's own GITHUB_TOKEN (actions: read). No new secrets, no
// third-party service.
//
// CLI (CI): env APPS (JSON array), EVENT_NAME, FORCE_INPUT, SKIP_VAR, REPO, GITHUB_SHA,
// GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GH_TOKEN. Writes step outputs staging_apps,
// production_apps, any_deploy, deploy_keys and a step summary. Never prints secrets.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fingerprint } from './fingerprint.mjs';
import { appDir } from './app-dir.mjs';

export const STAGES = ['staging', 'production'];
export const FORCE_LABEL = 'force-deploy';
const KEY_VERSION = 'deployed-v1';
const SHA256_HEX = /^[0-9a-f]{64}$/;

export const keyPrefix = (stage, app) => `${KEY_VERSION}__${stage}__${app}__`;
export const cacheKey = (stage, app, fp, run) => `${keyPrefix(stage, app)}${fp}__${run}`;
export function fpFromKey(key, stage, app) {
  const prefix = keyPrefix(stage, app);
  if (!key.startsWith(prefix)) return null;
  const fp = key.slice(prefix.length).split('__')[0];
  return SHA256_HEX.test(fp) ? fp : null;
}

// Why a deploy is forced, or null. labels === null means "could not read PR labels".
export function forceReason({ eventName, forceInput, skipVar, commitMessage = '', labels = [] }) {
  if (String(skipVar).toLowerCase() === 'false') return 'repo variable DEPLOY_SKIP_UNCHANGED=false';
  if (eventName === 'workflow_dispatch' && String(forceInput).toLowerCase() === 'true') return 'workflow_dispatch force_deploy=true';
  if (/\[force[- ]deploy\]/i.test(commitMessage)) return 'commit message contains [force-deploy]';
  if (labels === null) return 'could not read PR labels (safe default)';
  if (labels.includes(FORCE_LABEL)) return `PR label ${FORCE_LABEL}`;
  return null;
}

function stageBlocked(cfg, stage) {
  const b = cfg?.stages?.[stage]?.blocked;
  return b ? String(b) : '';
}

// Pure core. lookup(stage, app) resolves to the last recorded fingerprint or null; it may throw.
export async function plan({ apps, force, root = process.cwd(), runId = 'local', lookup, fp = fingerprint }) {
  const out = { staging_apps: [], production_apps: [], keys: { staging: {}, production: {} }, rows: [] };
  for (const app of apps) {
    let cfg = null;
    try { cfg = JSON.parse(readFileSync(`${root}/${appDir(app, root)}/deploy.json`, 'utf8')); } catch { /* uncertain: deploy */ }
    const print = fp(app, root);
    const row = { app, fp: print, staging: '', production: '', decisions: {} };
    for (const stage of STAGES) {
      const blocked = stageBlocked(cfg, stage);
      if (blocked) { row.decisions[stage] = 'blocked'; row[stage] = `skip (blocked in deploy.json)`; continue; }
      let decision = 'deploy';
      let why = '';
      if (force) why = `forced: ${force}`;
      else if (!print) why = 'no fingerprint';
      else {
        try {
          const last = await lookup(stage, app);
          if (!last) why = 'no previous record';
          else if (last !== print) why = 'changed';
          else decision = 'skip';
        } catch (e) {
          why = `state lookup failed (${String(e.message ?? e).slice(0, 80)})`;
        }
      }
      row.decisions[stage] = decision === 'skip' ? 'unchanged' : why === 'changed' ? 'changed' : 'unconfirmed';
      if (decision === 'deploy') {
        out[`${stage}_apps`].push(app);
        if (print) out.keys[stage][app] = cacheKey(stage, app, print, runId);
        row[stage] = `deploy (${why})`;
      } else {
        row[stage] = 'skip (bundle unchanged since last successful deploy)';
      }
    }
    out.rows.push(row);
  }
  return out;
}

// CI supplies a verified Worker as a review dependency even when only the
// game was affected. Include its actual stage decisions in that held review,
// never in a standalone Worker release. Keep mixed and explicit scopes intact.
export async function reviewPlan(options, eventName) {
  const { apps, root = process.cwd(), force } = options;
  const game = 't4bs-game', worker = 'tenant-site-worker';
  const result = await plan(options);
  if (!['push', 'pull_request'].includes(eventName) || force ||
      apps.length !== 1 || apps[0] !== game || !result.production_apps.includes(game)) return result;

  const report = JSON.parse(readFileSync(root + '/dist/audit/t4bs-operator/compiled/check.json', 'utf8'));
  const digest = createHash('sha256').update(readFileSync(root + '/dist/apps/tenant-site-worker/index.js')).digest('hex');
  if (report.status !== 'passed' || report.tenant !== digest) throw Error('Missing compiled game and Worker verification');
  const paired = await plan({ ...options, apps: [worker] });
  if (!SHA256_HEX.test(paired.rows[0].fp)) throw Error('Cannot fingerprint the review Worker');
  result.rows.unshift(...paired.rows);
  for (const stage of STAGES) result[stage + '_apps'].unshift(...paired[stage + '_apps']);
  // Do not copy any deployment keys for the review dependency.
  return result;
}

// The generic job also runs D1 and secret steps. Keep the original selection
// for review and artifact retention. Neither the game nor its co-selected
// tenant Worker may enter that job while a Pages change awaits review.
export function automaticPlan(result, force, eventName) {
  const game = 't4bs-game';
  const worker = 'tenant-site-worker';
  const { staging_apps, production_apps, rows } = result;
  if (![...staging_apps, ...production_apps].includes(game)) return { staging_apps, production_apps };
  const keep = app => app !== game && app !== worker;
  const candidate = rows.find(r => r.app === game);
  // A targeted game dispatch cannot establish the co-affected Worker's state.
  const isolated = eventName === 'push' && rows.length === 2 && rows.some(r => r.app === worker)
    && !force && !staging_apps.length && production_apps.length === 1
    && production_apps[0] === game && candidate?.decisions.staging === 'blocked'
    && candidate.decisions.production === 'changed'
    && rows.every(r => SHA256_HEX.test(r.fp) && (r.app === game ||
      (r.app === worker && STAGES.every(stage => r.decisions[stage] === 'unchanged'))));
  return {
    staging_apps: staging_apps.filter(keep),
    production_apps: production_apps.filter(keep),
    review: { staging_apps, production_apps, scope: isolated ? 'game-only' : 'reconcile' },
  };
}

// ---- GitHub I/O (CLI only) ----
// Alias so the repo index does not list CI plumbing names (GH_TOKEN, APPS, ...) as app secrets or vars.
const E = process.env;
const api = E.GITHUB_API_URL || 'https://api.github.com';
async function gh(path, token) {
  const res = await fetch(`${api}${path}`, {
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${path.split('?')[0]}`);
  return res.json();
}

export function makeLookup(repo, token, gameReview = false) {
  return async (stage, app) => {
    const prefix = keyPrefix(stage, app);
    const q = new URLSearchParams({ key: prefix, ref: 'refs/heads/main', sort: 'created_at', direction: 'desc', per_page: '1' });
    const body = await gh(`/repos/${repo}/actions/caches?${q}`, token);
    const hit = (body.actions_caches ?? []).find((c) => c.key.startsWith(prefix));
    // A malformed marker is never historical evidence for a Pages review.
    if (hit && gameReview && (app === 't4bs-game' || app === 'tenant-site-worker')) {
      if (hit.ref !== 'refs/heads/main' || !/^[a-f0-9]{64}__[1-9]\d*-[1-9]\d*$/.test(hit.key.slice(prefix.length))) return null;
    }
    return hit ? fpFromKey(hit.key, stage, app) : null;
  };
}

function commitMessage(sha) {
  try { return execFileSync('git', ['log', '-1', '--format=%B', sha], { encoding: 'utf8' }); } catch { return ''; }
}

async function prLabels(repo, sha, token) {
  try {
    const prs = await gh(`/repos/${repo}/commits/${sha}/pulls`, token);
    return prs.flatMap((p) => (p.labels ?? []).map((l) => l.name));
  } catch { return null; }
}

function emit(name, value) {
  if (E.GITHUB_OUTPUT) appendFileSync(E.GITHUB_OUTPUT, `${name}=${typeof value === 'string' ? value : JSON.stringify(value)}\n`);
  else console.log(`${name}=${typeof value === 'string' ? value : JSON.stringify(value)}`);
}

function summary(result, force, mode) {
  const rows = result.rows.map((r) => `| ${r.app} | ${r.staging} | ${r.production} |`).join('\n');
  const text = [
    mode === 'push' ? '### BUILD ONLY · No deployment in this run' : `### Deploy plan${mode === 'preview' ? ' (preview: this run does not deploy)' : ''}`,
    ...(mode === 'push' ? [`Follow [Promote verified build](https://github.com/DuganLabs/public/actions/workflows/promote.yml) for ${E.GITHUB_SHA} to see the queue, holds and serving receipts. A green build cannot close release cards.`] : []),
    force ? `Override active: **${force}**. Every non-blocked stage is selected.` : 'No override. The table shows selection before release holds.',
    '',
    '| App | Staging | Production |', '|---|---|---|', rows, '',
  ].join('\n');
  if (E.GITHUB_STEP_SUMMARY) appendFileSync(E.GITHUB_STEP_SUMMARY, `${text}\n`);
  else console.log(text);
}

async function main() {
  const apps = JSON.parse(E.APPS || '[]');
  const repo = E.REPO || E.GITHUB_REPOSITORY;
  const token = E.GH_TOKEN || E.GITHUB_TOKEN;
  const sha = E.GITHUB_SHA || 'HEAD';
  const eventName = E.EVENT_NAME || E.GITHUB_EVENT_NAME || '';
  const mode = eventName === 'pull_request' ? 'preview' : eventName;
  const runId = `${E.GITHUB_RUN_ID || 'local'}-${E.GITHUB_RUN_ATTEMPT || '1'}`;
  const labels = eventName === 'push' ? await prLabels(repo, sha, token) : [];
  const force = forceReason({ eventName, forceInput: E.FORCE_INPUT, skipVar: E.SKIP_VAR, commitMessage: eventName === 'push' ? commitMessage(sha) : '', labels });
  const result = await reviewPlan({ apps, force, runId, lookup: makeLookup(repo, token, apps.includes('t4bs-game')) }, eventName);
  summary(result, force, mode);
  const automatic = automaticPlan(result, force, eventName);
  if (automatic.review) {
    const notice = 'T4BS Pages and any co-selected tenant Worker are held in both environments. Review scope: ' + automatic.review.scope;
    console.log('::notice::' + notice);
    if (E.GITHUB_STEP_SUMMARY) appendFileSync(E.GITHUB_STEP_SUMMARY, '\n**' + notice + '**\n');
    emit('t4bs_review', automatic.review);
  }
  emit('staging_apps', automatic.staging_apps);
  emit('production_apps', automatic.production_apps);
  emit('any_deploy', String(result.staging_apps.length + result.production_apps.length > 0));
  const keys = Object.fromEntries(STAGES.map(stage => [stage, Object.fromEntries(
    Object.entries(result.keys[stage]).filter(([app]) => automatic[stage + '_apps'].includes(app)),
  )]));
  emit('deploy_keys', keys);
}

if (import.meta.main) {
  main().catch((e) => {
    const apps = JSON.parse(E.APPS || '[]');
    if (apps.includes('t4bs-game')) {
      console.error('::error::T4BS selection unknown. Stop before either deployment job.');
      process.exitCode = 1;
      return;
    }
    console.error(`::warning::deploy plan failed (${String(e.message ?? e).slice(0, 120)}); selecting all affected apps for review`);
    emit('staging_apps', apps);
    emit('production_apps', apps);
    emit('any_deploy', String(apps.length > 0));
    emit('deploy_keys', { staging: {}, production: {} });
  });
}
