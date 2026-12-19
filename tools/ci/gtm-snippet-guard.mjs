#!/usr/bin/env node
// duganlabs T23 / brief F21: CI guard. A raw Google Tag Manager snippet may exist only in the single
// shared loader (libs/greenput/src/loader.js) and its test fixtures (libs/greenput/test/loader.test.mjs).
// Fails when a Google Tag Manager script or noscript URL, or a container id
// (GTM- followed by upper-case letters/digits) appears in any other tracked file.
// Usage: node tools/ci/gtm-snippet-guard.mjs [--root <dir>] [--files]   (--files: args are paths to scan)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ALLOWED = Object.freeze(['libs/greenput/src/loader.js', 'libs/greenput/test/loader.test.mjs']);
export const PATTERNS = Object.freeze([
  new RegExp('googletagmanager\\.com/' + 'gtm\\.js', 'i'),
  new RegExp('googletagmanager\\.com/' + 'ns\\.html', 'i'),
  new RegExp('\\b' + 'GTM' + '-[A-Z0-9]{4,}\\b'),
]);

export function scanText(text) {
  const hits = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const re of PATTERNS) if (re.test(line)) { hits.push({ line: i + 1, text: line.trim().slice(0, 160) }); break; }
  });
  return hits;
}

export function findRawGtmSnippets(root, files) {
  const list = files ?? execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64e6 }).split('\0').filter(Boolean);
  const out = [];
  for (const f of list) {
    const p = f.replace(/\\/g, '/');
    if (ALLOWED.includes(p)) continue;
    let buf;
    try { buf = readFileSync(join(root, f)); } catch { continue; }
    if (buf.includes(0)) continue; // binary
    for (const h of scanText(buf.toString('utf8'))) out.push({ file: p, ...h });
  }
  return out;
}

function main() {
  const args = process.argv.slice(2);
  let root = process.cwd();
  const ri = args.indexOf('--root');
  if (ri >= 0) root = args[ri + 1];
  const hits = findRawGtmSnippets(root);
  if (hits.length) {
    console.error('::error::raw GTM snippet outside the shared loader (libs/greenput/src/loader.js); load GTM only through the loader (duganlabs T23 / F21):');
    for (const h of hits) console.error(h.file + ':' + h.line + ': ' + h.text);
    process.exit(1);
  }
  console.log('gtm-snippet-guard: ok (no raw GTM snippet outside the shared loader)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
