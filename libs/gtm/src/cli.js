#!/usr/bin/env node
// duganlabs T21 / brief F19: CLI for the GTM container-as-code generator. Offline only: it writes
// files or stdout and never calls the GTM API (publishing is T22 / brief F20).
//
//   node libs/gtm/src/cli.js validate                         validate base + every opted-in override
//   node libs/gtm/src/cli.js list                             list opted-in apps
//   node libs/gtm/src/cli.js generate [--app <app>] [--env <dev|stg|prd>] [--out <dir>]
//
// generate writes <dir>/<app>.<env>.json (canonical JSON) or prints to stdout when --out is omitted.
// Exit code 1 on any validation error.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ENVIRONMENTS, GtmError, LIB_ROOT, canonicalJson, generateAll, generateContainer, loadSources } from './generate.js';

const NL = String.fromCharCode(10);

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--app' || a === '--env' || a === '--out' || a === '--root') opts[a.slice(2)] = argv[++i];
    else opts._.push(a);
  }
  return opts;
}

export function run(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }) {
  const opts = parseArgs(argv);
  const cmd = opts._[0] ?? 'validate';
  const root = opts.root ? resolve(opts.root) : LIB_ROOT;
  try {
    const sources = loadSources(root);
    const optedIn = [...sources.overrides.keys()].filter((a) => sources.overrides.get(a)?.optIn === true).sort();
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
      if (opts.env !== undefined && !ENVIRONMENTS.includes(opts.env)) throw new GtmError('unknown environment ' + JSON.stringify(opts.env));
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
    throw new GtmError('unknown command ' + JSON.stringify(cmd) + ' (validate | list | generate)');
  } catch (e) {
    if (e instanceof GtmError) { io.err(e.message + NL); return 1; }
    throw e;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = run(process.argv.slice(2));