#!/usr/bin/env node
// Scheduled TPM + SEM PM loop on local Ollama (duganlabs T8, brief F6).
//
// Usage:
//   node tools/pm/loop.mjs [--dry-run] [--merge] [--model ollama:qwen3:14b] [--app <name>...]
//
// For each app with apps/<app>/pm/product.md:
//   1. node tools/pm/agent.mjs <app> status
//   2. node tools/pm/agent.mjs <app> propose --role tpm --model <ollama:...> [--write]
//   3. node tools/pm/agent.mjs <app> propose --role sem --model <ollama:...> [--write]
//
// Local-only by construction: refuses non-ollama models and strips OPENROUTER_API_KEY from
// child environments so the default pass never calls OpenRouter or reads OPENROUTER_API_KEY.
// Opens at most one PR per changed app (editing only that app's PM source files, verified with
// sync --check) and with --merge squash-merges only after CI checks are green.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pmApps, isGeneratedPath } from './lib.mjs';

export const DEFAULT_MODEL = 'ollama:qwen3:14b';
export const DEFAULT_OLLAMA_HOST = 'http://127.0.0.1:11434';

const FAIL_CONCLUSIONS = new Set(['failure', 'cancelled', 'timed_out', 'startup_failure', 'action_required']);
const PASS_CONCLUSIONS = new Set(['success', 'skipped', 'neutral']);

/** Require a local ollama:<model> specification; refuse OpenRouter or empty models. */
export function validateLocalModel(model) {
  if (typeof model !== 'string' || !model.startsWith('ollama:') || !model.slice('ollama:'.length).trim()) {
    throw new Error(`scheduled PM loop requires a local ollama:<model> (got '${model}'); OpenRouter is not allowed on the default pass`);
  }
  return model;
}

/** Return a child env without OPENROUTER_API_KEY and with normalized OLLAMA_HOST. */
export function sanitizeAgentEnv(baseEnv = process.env) {
  const env = { ...baseEnv };
  delete env.OPENROUTER_API_KEY;
  const rawHost = (env.OLLAMA_HOST || '').trim();
  if (!rawHost) {
    env.OLLAMA_HOST = DEFAULT_OLLAMA_HOST;
  } else if (/^https?:\/\//i.test(rawHost)) {
    env.OLLAMA_HOST = rawHost;
  } else {
    env.OLLAMA_HOST = `http://${rawHost}`;
  }
  return env;
}

/** Classify changed repo-relative paths for a single app pass, ignoring generated PM files. */
export function classifyChangedFiles(app, files) {
  const appPmFiles = [];
  const otherAppPmFiles = [];
  const repoIndexFiles = [];
  const otherFiles = [];
  const appPrefix = `apps/${app}/pm/`;
  for (const raw of files) {
    const f = raw.replace(/^"|"$/g, '').trim();
    if (!f || isGeneratedPath(f)) continue;
    if (f === `${appPrefix}product.md` || f.startsWith(`${appPrefix}cards/`) || f.startsWith(`${appPrefix}briefs/`)) {
      appPmFiles.push(f);
    } else if (/^apps\/([^/]+)\/pm\//.test(f)) {
      const other = f.match(/^apps\/([^/]+)\/pm\//)[1];
      if (other !== app) otherAppPmFiles.push(f);
      else otherFiles.push(f);
    } else if (f.startsWith('repo-index/')) {
      repoIndexFiles.push(f);
    } else {
      otherFiles.push(f);
    }
  }
  return {
    appPmFiles: appPmFiles.sort(),
    otherAppPmFiles: otherAppPmFiles.sort(),
    repoIndexFiles: repoIndexFiles.sort(),
    otherFiles: otherFiles.sort(),
  };
}

/** Evaluate GitHub check-runs for a PR head commit. Requires verify=success and zero failed/pending runs. */
export function evaluateCheckRuns(checkRuns) {
  const runs = Array.isArray(checkRuns) ? checkRuns : [];
  const failed = runs.filter((r) => r.status === 'completed' && FAIL_CONCLUSIONS.has(r.conclusion));
  if (failed.length) return { state: 'failed', failed: failed.map((r) => `${r.name}:${r.conclusion}`) };
  if (!runs.length || runs.some((r) => r.status !== 'completed')) return { state: 'pending', failed: [] };
  const verify = runs.find((r) => r.name === 'verify');
  if (!verify || verify.conclusion !== 'success') return { state: 'pending', failed: [] };
  const nonPass = runs.filter((r) => !PASS_CONCLUSIONS.has(r.conclusion));
  if (nonPass.length) return { state: 'failed', failed: nonPass.map((r) => `${r.name}:${r.conclusion}`) };
  return { state: 'green', failed: [] };
}

async function execOut(cmd, args, { cwd, env }) {
  const { stdout } = await execFileAsync(cmd, args, { cwd, env, encoding: 'utf8', maxBuffer: 16 << 20 });
  return stdout;
}

async function gitStatusFiles(root, env) {
  const out = await execOut('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root, env });
  return out
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => {
      const body = line.slice(3);
      const arrow = body.indexOf(' -> ');
      return arrow >= 0 ? body.slice(arrow + 4) : body;
    });
}

async function inferRepo(root, env) {
  try {
    const url = (await execOut('git', ['remote', 'get-url', 'origin'], { cwd: root, env })).trim();
    const m = url.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/);
    if (m) return m[1];
  } catch { /* ignore */ }
  return '';
}

async function runAgent(root, args, env) {
  const out = await execOut(process.execPath, [join(root, 'tools/pm/agent.mjs'), ...args], { cwd: root, env });
  const trimmed = out.trim();
  try { return JSON.parse(trimmed); } catch {
    // agent.mjs --write invokes sync.mjs with stdio:'inherit', appending a trailing "pm: ..." line after the JSON object.
    const end = trimmed.lastIndexOf('}');
    if (end > 0) return JSON.parse(trimmed.slice(0, end + 1));
    throw new Error(`agent.mjs returned non-JSON output: ${trimmed.slice(0, 200)}`);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function buildPrBody(app, model, tpm, sem, files) {
  const lines = [
    `Scheduled local Ollama PM pass for \`${app}\` using \`${model}\`.`,
    '',
    `- TPM applied: ${tpm.applied?.length ?? 0} (rejected: ${tpm.rejected?.length ?? 0})`,
    `- SEM applied: ${sem.applied?.length ?? 0} (rejected: ${sem.rejected?.length ?? 0})`,
    '',
    'Changed files:',
    ...files.map((f) => `- \`${f}\``),
  ];
  return lines.join('\n') + '\n';
}

/** Run one full status -> tpm -> sem pass for a single app. */
export async function runAppPass({
  root = '.',
  app,
  model = process.env.PM_LOOP_MODEL || DEFAULT_MODEL,
  dryRun = false,
  merge = false,
  base = 'main',
  repo = '',
  ciPollMs = 15_000,
  ciTimeoutMs = 1_200_000,
  skipRepoIndex = false,
  env = process.env,
} = {}) {
  validateLocalModel(model);
  const absRoot = resolve(root);
  const agentEnv = sanitizeAgentEnv(env);
  const branch = `pm/loop-${app}`;
  const writeArgs = dryRun ? [] : ['--write'];

  if (!dryRun) {
    await execOut('git', ['checkout', '-B', branch, base], { cwd: absRoot, env: agentEnv });
  }

  const status = await runAgent(absRoot, [app, 'status'], agentEnv);
  const tpm = await runAgent(absRoot, [app, 'propose', '--role', 'tpm', '--model', model, ...writeArgs], agentEnv);
  const sem = await runAgent(absRoot, [app, 'propose', '--role', 'sem', '--model', model, ...writeArgs], agentEnv);

  if (dryRun) {
    return {
      app,
      dryRun: true,
      model,
      ollamaHost: agentEnv.OLLAMA_HOST,
      status,
      tpm,
      sem,
      wouldChange: (tpm.applied?.length ?? 0) + (sem.applied?.length ?? 0) > 0,
      changed: false,
      files: [],
      pr: null,
      ci: 'skipped',
      merged: false,
    };
  }

  const resetToBase = async () => {
    await execOut('git', ['reset', '--hard'], { cwd: absRoot, env: agentEnv });
    await execOut('git', ['clean', '-fd', '--', `apps/${app}/pm/cards`, `apps/${app}/pm/briefs`], { cwd: absRoot, env: agentEnv });
    await await execOut('git', ['checkout', base], { cwd: absRoot, env: agentEnv });
  };

  let classified = classifyChangedFiles(app, await gitStatusFiles(absRoot, agentEnv));
  if (classified.otherAppPmFiles.length) {
    await resetToBase();
    throw new Error(`refusing: pass for ${app} modified another app PM files: ${classified.otherAppPmFiles.join(', ')}`);
  }
  if (!classified.appPmFiles.length) {
    await resetToBase();
    return {
      app,
      dryRun: false,
      model,
      ollamaHost: agentEnv.OLLAMA_HOST,
      status,
      tpm,
      sem,
      changed: false,
      files: [],
      pr: null,
      ci: 'skipped',
      merged: false,
    };
  }

  // Verify PM sources and generated-file policy before committing.
  await execOut(process.execPath, [join(absRoot, 'tools/pm/sync.mjs'), '--check'], { cwd: absRoot, env: agentEnv });

  // Refresh repo-index only if stale and nx is installed.
  const repoIndexScript = join(absRoot, 'tools/repo-index/build.mjs');
  if (!skipRepoIndex && existsSync(join(absRoot, 'node_modules/nx')) && existsSync(repoIndexScript)) {
    try {
      await execOut(process.execPath, [repoIndexScript, '--check'], { cwd: absRoot, env: agentEnv });
    } catch {
      await execOut(process.execPath, [repoIndexScript], { cwd: absRoot, env: agentEnv });
      classified = classifyChangedFiles(app, await gitStatusFiles(absRoot, agentEnv));
    }
  }

  const toStage = [...classified.appPmFiles, ...classified.repoIndexFiles];
  await execOut('git', ['add', '--', ...toStage], { cwd: absRoot, env: agentEnv });
  const staged = (await execOut('git', ['diff', '--cached', '--name-only'], { cwd: absRoot, env: agentEnv }))
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const stagedCheck = classifyChangedFiles(app, staged);
  if (stagedCheck.otherAppPmFiles.length || stagedCheck.otherFiles.length) {
    await resetToBase();
    throw new Error(`refusing: unexpected staged files for ${app}: ${[...stagedCheck.otherAppPmFiles, ...stagedCheck.otherFiles].join(', ')}`);
  }
  if (!staged.length) {
    await resetToBase();
    return {
      app,
      dryRun: false,
      model,
      ollamaHost: agentEnv.OLLAMA_HOST,
      status,
      tpm,
      sem,
      changed: false,
      files: [],
      pr: null,
      ci: 'skipped',
      merged: false,
    };
  }

  const title = `pm(${app}): scheduled TPM and SEM loop`;
  await execOut('git', ['commit', '-m', title], { cwd: absRoot, env: agentEnv });
  const sha = (await execOut('git', ['rev-parse', 'HEAD'], { cwd: absRoot, env: agentEnv })).trim();
  await execOut('git', ['push', '-u', '--force-with-lease', 'origin', `HEAD:${branch}`], { cwd: absRoot, env: agentEnv });

  const repoSlug = repo || await inferRepo(absRoot, agentEnv);
  const repoArgs = repoSlug ? ['--repo', repoSlug] : [];
  const existing = JSON.parse(
    await execOut('gh', ['pr', 'list', ...repoArgs, '--base', base, '--head', branch, '--state', 'open', '--json', 'number,url'], { cwd: absRoot, env: agentEnv }) || '[]'
  );

  let pr;
  if (existing.length > 0) {
    pr = { number: existing[0].number, url: existing[0].url, created: false };
  } else {
    const body = buildPrBody(app, model, tpm, sem, staged);
    const url = (await execOut('gh', ['pr', 'create', ...repoArgs, '--base', base, '--head', branch, '--title', title, '--body', body], { cwd: absRoot, env: agentEnv })).trim();
    const m = url.match(/\/pull\/(\d+)/);
    let number = m ? Number(m[1]) : null;
    if (!number) {
      const listed = JSON.parse(
        await execOut('gh', ['pr', 'list', ...repoArgs, '--base', base, '--head', branch, '--state', 'open', '--json', 'number,url'], { cwd: absRoot, env: agentEnv }) || '[]'
      );
      number = listed[0]?.number ?? null;
    }
    pr = { number, url, created: true };
  }

  let ci = 'skipped';
  let merged = false;
  if (merge && pr.number) {
    if (!repoSlug) throw new Error('cannot check CI status without --repo or github.com origin remote');
    const deadline = Date.now() + ciTimeoutMs;
    while (true) {
      const payload = JSON.parse(
        await execOut('gh', ['api', `repos/${repoSlug}/commits/${sha}/check-runs?per_page=100`], { cwd: absRoot, env: agentEnv }) || '{}'
      );
      const verdict = evaluateCheckRuns(payload.check_runs);
      if (verdict.state === 'green') {
        ci = 'green';
        await execOut('gh', ['pr', 'merge', String(pr.number), ...repoArgs, '--squash', '--match-head-commit', sha, '--delete-branch'], { cwd: absRoot, env: agentEnv });
        merged = true;
        break;
      }
      if (verdict.state === 'failed') {
        ci = 'failed';
        merged = false;
        break;
      }
      if (Date.now() >= deadline) {
        ci = 'timeout';
        merged = false;
        break;
      }
      await sleep(ciPollMs);
    }
  }

  await execOut('git', ['checkout', base], { cwd: absRoot, env: agentEnv });
  return {
    app,
    dryRun: false,
    model,
    ollamaHost: agentEnv.OLLAMA_HOST,
    status,
    tpm,
    sem,
    changed: true,
    files: staged,
    branch,
    sha,
    pr,
    ci,
    merged,
  };
}

/** Run the scheduled loop across all (or selected) PM apps. */
export async function runLoop(options = {}) {
  const root = resolve(options.root ?? '.');
  const model = validateLocalModel(options.model ?? process.env.PM_LOOP_MODEL ?? DEFAULT_MODEL);
  const dryRun = Boolean(options.dryRun);
  const env = sanitizeAgentEnv(options.env ?? process.env);

  const knownApps = pmApps(root);
  const selectedApps = options.apps?.length ? options.apps : knownApps;
  for (const a of selectedApps) {
    if (!knownApps.includes(a)) throw new Error(`unknown PM app '${a}' (known: ${knownApps.join(', ')})`);
  }

  if (!dryRun) {
    const dirty = (await gitStatusFiles(root, env)).filter((f) => !isGeneratedPath(f));
    if (dirty.length) {
      throw new Error(`refusing non-dry-run loop on dirty working tree: ${dirty.join(', ')}`);
    }
  }

  const apps = [];
  for (const app of selectedApps) {
    const res = await runAppPass({ ...options, root, app, model, dryRun, env });
    apps.push(res);
  }
  return { model, ollamaHost: env.OLLAMA_HOST, dryRun, apps };
}

/** Parse CLI flags for tools/pm/loop.mjs. */
export function parseArgs(argv) {
  const opts = { apps: [], dryRun: false, merge: false, base: 'main', skipRepoIndex: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--merge') opts.merge = true;
    else if (a === '--skip-repo-index') opts.skipRepoIndex = true;
    else if (a === '--model') opts.model = argv[++i];
    else if (a === '--base') opts.base = argv[++i];
    else if (a === '--repo') opts.repo = argv[++i];
    else if (a === '--ci-poll-ms') opts.ciPollMs = Number(argv[++i]);
    else if (a === '--ci-timeout-ms') opts.ciTimeoutMs = Number(argv[++i]);
    else if (a === '--app') {
      const val = argv[++i] || '';
      for (const part of val.split(',').map((s) => s.trim()).filter(Boolean)) opts.apps.push(part);
    } else if (a === '--help' || a === '-h') {
      opts.help = true;
    } else {
      throw new Error(`unknown argument '${a}'`);
    }
  }
  return opts;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.error('usage: node tools/pm/loop.mjs [--dry-run] [--merge] [--model ollama:<name>] [--app <app>] [--base main] [--repo owner/name]');
      process.exit(0);
    }
    const result = await runLoop(opts);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(`loop.mjs: ${err.message}`);
    process.exit(1);
  }
}
