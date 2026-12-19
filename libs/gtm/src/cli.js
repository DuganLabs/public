#!/usr/bin/env node
// duganlabs T21 / brief F19 + T22 / brief F20: CLI for the GTM container-as-code generator.
// Offline by default. publish/rollback are dry-run unless --live is passed, and even --live makes
// no GTM API call from this CLI (no transport is wired in T22; GTM stays off on every live site).
//
//   node libs/gtm/src/cli.js validate                         validate base + every opted-in override
//   node libs/gtm/src/cli.js list                             list opted-in apps
//   node libs/gtm/src/cli.js generate [--app <app>] [--env <dev|stg|prd>] [--out <dir>]
//   node libs/gtm/src/cli.js diff [--app <app>] [--env <e>] [--baseline <dir>]   structural diff vs <dir>/<app>.<env>.json
//   node libs/gtm/src/cli.js publish --app <app> --env <e> --pr <n> [--commit <sha>] [--promoted-from <e>] [--live]
//   node libs/gtm/src/cli.js drift [--app <app>] [--env <e>] [--snapshot <file|dir>] [--live] [--auto-revert] [--format markdown|json|both]
//   node libs/gtm/src/cli.js rollback --app <app> --env <e> --to <versionId> --pr <n> --reason <text> [--commit <sha>] [--live]
//
// Exit code 1 on any validation error. drift: 0 clean/no-op, 1 error (fail closed), 2 drift, 3 consent downgrade.
// drift --live reads read-only credentials by NAME only and is refused: no fetcher is wired (zero live GTM API calls).
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ENVIRONMENTS, GtmError, LIB_ROOT, canonicalJson, generateAll, generateContainer, loadSources, validateContainerVersion } from './generate.js';
import { diffContainers, formatDiff } from './diff.js';
import { planPublish, planRollback, renderPlan } from './publish.js';
import { detectDrift, formatDriftReport, renderDriftJson, snapshotEntries } from './drift.js';

const NL = String.fromCharCode(10);
const VALUE_FLAGS = ['app', 'env', 'out', 'root', 'baseline', 'pr', 'commit', 'promoted-from', 'to', 'reason', 'snapshot', 'format'];

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') && VALUE_FLAGS.includes(a.slice(2))) opts[a.slice(2)] = argv[++i];
    else if (a === '--live') opts.live = true;
    else if (a === '--dry-run') opts.live = false;
    else if (a === '--auto-revert') opts['auto-revert'] = true;
    else opts._.push(a);
  }
  return opts;
}

export async function runDrift(opts, io, envVars, sources, optedIn) {
  let snapshots = null;
  if (opts.snapshot !== undefined) {
    const p = resolve(opts.snapshot);
    if (!existsSync(p)) throw new GtmError('snapshot not found: ' + opts.snapshot);
    const files = statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.json')).sort().map((f) => join(p, f)) : [p];
    snapshots = [];
    for (const f of files) {
      const m = /([a-z0-9-]+)\.(dev|stg|prd)\.json$/.exec(f);
      let doc;
      try { doc = JSON.parse(readFileSync(f, 'utf8')); } catch { throw new GtmError('snapshot is not valid JSON: ' + f.split('/').pop()); }
      snapshots.push(...snapshotEntries(doc, m ? { app: m[1], environment: m[2] } : {}));
    }
  }
  const format = opts.format ?? 'markdown';
  if (!['markdown', 'json', 'both'].includes(format)) throw new GtmError('--format must be markdown, json or both');
  const { report, exitCode } = await detectDrift(sources, { app: opts.app, env: opts.env, snapshots, live: opts.live === true && opts.snapshot === undefined, envVars, autoRevert: opts['auto-revert'] === true, pr: opts.pr, commit: opts.commit });
  if (opts.live === true && opts.snapshot !== undefined) throw new GtmError('use either --snapshot or --live, not both');
  let text = '';
  if (format !== 'json') text += formatDriftReport(report, envVars);
  if (format !== 'markdown') text += renderDriftJson(report, envVars);
  if (exitCode === 0) io.out(text); else io.err(text);
  return exitCode;
}

export function run(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }, envVars = process.env) {
  const opts = parseArgs(argv);
  const cmd = opts._[0] ?? 'validate';
  const root = opts.root ? resolve(opts.root) : LIB_ROOT;
  try {
    const sources = loadSources(root);
    const optedIn = [...sources.overrides.keys()].filter((a) => sources.overrides.get(a)?.optIn === true).sort();
    if (opts.env !== undefined && !ENVIRONMENTS.includes(opts.env)) throw new GtmError('unknown environment ' + JSON.stringify(opts.env));
    if (cmd === 'list') {
      io.out(optedIn.length ? optedIn.join(NL) + NL : 'no apps opted in' + NL);
      return 0;
    }
    if (cmd === 'validate') {
      const all = generateAll(sources);
      io.out('libs/gtm: ok (' + optedIn.length + ' opted-in app(s), ' + all.length + ' container version(s) valid)' + NL);
      return 0;
    }
    if (cmd === 'generate') {
      let payloads;
      if (opts.app !== undefined) {
        payloads = (opts.env ? [opts.env] : ENVIRONMENTS).map((e) => generateContainer(sources, opts.app, e)).filter(Boolean);
      } else {
        payloads = generateAll(sources).filter((p) => !opts.env || p.environment === opts.env);
      }
      if (opts.out) {
        const dir = resolve(opts.out);
        mkdirSync(dir, { recursive: true });
        for (const p of payloads) writeFileSync(join(dir, p.app + '.' + p.environment + '.json'), canonicalJson(p));
        io.out('libs/gtm: wrote ' + payloads.length + ' container version(s) to ' + dir + NL);
      } else if (payloads.length === 1) {
        io.out(canonicalJson(payloads[0]));
      } else {
        io.out(canonicalJson(payloads));
      }
      return 0;
    }
    if (cmd === 'diff') {
      generateAll(sources); // validate everything first (fail closed)
      const targets = optedIn.filter((a) => !opts.app || a === opts.app);
      if (opts.app !== undefined && !targets.includes(opts.app)) throw new GtmError('app "' + opts.app + '" has not opted in; nothing to diff');
      if (targets.length === 0) {
        io.out('libs/gtm: diff skipped (no apps opted in; GTM is off on every live site)' + NL);
        return 0;
      }
      let text = '';
      let changed = 0;
      for (const app of targets) {
        for (const env of opts.env ? [opts.env] : ENVIRONMENTS) {
          const after = generateContainer(sources, app, env);
          if (!after) continue;
          let before = null;
          if (opts.baseline) {
            const f = join(resolve(opts.baseline), app + '.' + env + '.json');
            if (existsSync(f)) {
              before = JSON.parse(readFileSync(f, 'utf8'));
              const errs = validateContainerVersion(before);
              if (errs.length) throw new GtmError(errs.map((e) => 'baseline ' + app + '.' + env + '.json: ' + e));
            }
          }
          const d = diffContainers(before, after);
          if (!d.identical) changed++;
          text += formatDiff(d) + NL;
        }
      }
      io.out('## libs/gtm diff (' + targets.length + ' opted-in app(s), ' + changed + ' container version(s) changed)' + NL + NL + text);
      return 0;
    }
    if (cmd === 'drift') return runDrift(opts, io, envVars, sources, optedIn);
    if (cmd === 'publish' || cmd === 'rollback') {
      if (optedIn.length === 0 && opts.app === undefined) {
        io.out('libs/gtm: ' + cmd + ' skipped (no apps opted in; GTM is off on every live site)' + NL);
        return 0;
      }
      if (opts.app === undefined) throw new GtmError(cmd + ' needs --app <app>');
      if (opts.env === undefined) throw new GtmError(cmd + ' needs --env <dev|stg|prd>');
      const common = { app: opts.app, env: opts.env, pr: opts.pr, commit: opts.commit, live: opts.live === true, envVars };
      const plan = cmd === 'publish'
        ? planPublish(sources, { ...common, promotedFrom: opts['promoted-from'] })
        : planRollback(sources, { ...common, to: opts.to, reason: opts.reason });
      if (plan.mode === 'live') throw new GtmError('live ' + cmd + ' is not enabled in this CLI (no GTM API transport is wired; T22 makes zero live GTM API calls)');
      io.out(renderPlan(plan));
      return 0;
    }
    throw new GtmError('unknown command ' + JSON.stringify(cmd) + ' (validate | list | generate | diff | publish | rollback | drift)');
  } catch (e) {
    if (e instanceof GtmError) { io.err(e.message + NL); return 1; }
    throw e;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) Promise.resolve(run(process.argv.slice(2))).then((c) => { process.exitCode = c; });
