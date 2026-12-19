#!/usr/bin/env node
// duganlabs T18 / brief F16: read-only, zero-spend usage-meter collector CLI.
//
//   node libs/usage/src/cli.js [report] [--json | --markdown | --format json|markdown|both]
//        [--github-actions <file>] [--nx-cloud <file>] [--grok-snapshot <file>] [--local-usage <file>]
//        [--openrouter-key <file> [--openrouter-credits <file>]]
//        [--allow-network] [--now <iso>] [--out <file>]
//
// Offline by default: only local snapshot files are read. --allow-network permits read-only GETs to
// the GitHub billing usage API and OpenRouter /api/v1/key and /api/v1/credits, using credentials from
// the environment (Doppler duganlabs). No request can spend money. Unknown meters are reported, not fatal.
// Exit codes: 0 report written, 2 usage error.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectUsage } from './collect.js';
import { renderJson, renderMarkdown } from './report.js';
import { redact } from './redact.js';

const NL = String.fromCharCode(10);
const FILE_FLAGS = { 'github-actions': 'github', 'nx-cloud': 'nx', 'grok-snapshot': 'grok', 'local-usage': 'local', 'openrouter-key': 'openrouterKey', 'openrouter-credits': 'openrouterCredits' };

export const USAGE = [
  'usage: node libs/usage/src/cli.js [report] [--json | --markdown | --format json|markdown|both]',
  '         [--github-actions <file>] [--nx-cloud <file>] [--grok-snapshot <file>] [--local-usage <file>]',
  '         [--openrouter-key <file> [--openrouter-credits <file>]] [--allow-network] [--now <iso>] [--out <file>]',
  '',
].join(NL);

export function parseArgs(argv) {
  const opts = { _: [], files: {}, format: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const name = a.startsWith('--') ? a.slice(2, eq === -1 ? undefined : eq) : null;
    const inline = eq === -1 ? undefined : a.slice(eq + 1);
    const value = () => { const v = inline !== undefined ? inline : argv[++i]; if (v === undefined || v.startsWith('--')) throw new Error('--' + name + ' needs a value'); return v; };
    if (name && FILE_FLAGS[name]) opts.files[FILE_FLAGS[name]] = value();
    else if (name === 'format') opts.format = value();
    else if (name === 'now') opts.now = value();
    else if (name === 'out') opts.out = value();
    else if (a === '--json') opts.format = 'json';
    else if (a === '--markdown' || a === '--md') opts.format = 'markdown';
    else if (a === '--allow-network') opts.allowNetwork = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a.startsWith('-')) throw new Error('unknown option ' + a);
    else opts._.push(a);
  }
  return opts;
}

export async function run(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }, envVars = process.env, deps = {}) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) { io.err(redact('usage: ' + e.message, envVars) + NL + USAGE); return 2; }
  if (opts.help) { io.out(USAGE); return 0; }
  const cmd = opts._[0] ?? 'report';
  if (cmd !== 'report' || opts._.length > 1) { io.err('usage: unknown command ' + JSON.stringify(opts._.join(' ')) + NL + USAGE); return 2; }
  const format = opts.format ?? 'markdown';
  if (!['json', 'markdown', 'both'].includes(format)) { io.err('usage: --format must be json, markdown or both' + NL); return 2; }
  let now = new Date();
  if (opts.now !== undefined) { now = new Date(opts.now); if (Number.isNaN(now.getTime())) { io.err('usage: --now must be an ISO date' + NL); return 2; } }
  if (opts.files.openrouterCredits && !opts.files.openrouterKey) { io.err('usage: --openrouter-credits needs --openrouter-key' + NL); return 2; }

  const report = await collectUsage({ files: opts.files, allowNetwork: opts.allowNetwork === true, envVars, now, fetchImpl: deps.fetchImpl ?? globalThis.fetch });
  let text = '';
  if (format === 'json' || format === 'both') text += renderJson(report, envVars);
  if (format === 'markdown' || format === 'both') text += (text ? NL : '') + renderMarkdown(report, envVars);
  text = redact(text, envVars);
  if (opts.out) {
    try { writeFileSync(resolve(opts.out), text); } catch { io.err('usage: cannot write --out file' + NL); return 2; }
  } else io.out(text);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    process.stderr.write(redact('usage: unexpected error: ' + (e?.message ?? e), process.env) + NL);
    process.exitCode = 1;
  });
}
