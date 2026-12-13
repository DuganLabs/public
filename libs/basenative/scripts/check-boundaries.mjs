#!/usr/bin/env node
// One-way rule (ADR 0008): libs/basenative must never depend on GreenPut.
// Run by `nx run basenative-kit:check`, so PR CI (nx affected -t check) runs it
// whenever anything in libs/basenative changes. Fails on an import, export-from,
// dynamic import or require of a GreenPut package or of a path into
// libs/greenput, on a GreenPut package dependency or Nx implicit dependency, and
// on dl-leads internals (the LEADS service binding or its internal host): hosts
// reach storage through adapters such as the PasskeyStore contract instead.
// Only <root>/test/fixtures is skipped: it holds the intentional violations the
// checker's own tests feed it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = resolve(HERE, '..');
export const DEFAULT_GREENPUT_ROOT = resolve(HERE, '../../greenput');

const CODE = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.jsx', '.tsx']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', '.git']);
const FORBIDDEN_PKG = /^@duganlabs\/greenput|^@greenput\//;
const GREENPUT_NX = /^greenput/;
const SPECIFIERS = [
  /\b(?:import|export)\s[^'"`;]*?\bfrom\s*(['"])([^'"]+)\1/g, // import x from '...'; export * from '...'
  /\bimport\s*(['"])([^'"]+)\1/g, // import '...'
  /\b(?:import|require)\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g, // import('...'), require('...')
];
const LEADS_INTERNALS = /leads\.internal|\benv\.LEADS\b/g;
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

function* walk(dir, skip) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (p === skip) continue;
    if (statSync(p).isDirectory()) yield* walk(p, skip);
    else yield p;
  }
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const inside = (p, root) => p === root || p.startsWith(root + sep);

function badSpecifier(spec, file, greenputRoot) {
  if (FORBIDDEN_PKG.test(spec)) return 'GreenPut package';
  if (/(^|\/)libs\/greenput(\/|$)/.test(spec)) return 'path into libs/greenput';
  if ((spec.startsWith('.') || spec.startsWith('/')) && inside(resolve(dirname(file), spec), greenputRoot)) return 'path into libs/greenput';
  return null;
}

/** Every GreenPut reference under root: [{ file, line, spec, reason }]. */
export function findViolations({ root = DEFAULT_ROOT, greenputRoot = DEFAULT_GREENPUT_ROOT } = {}) {
  root = resolve(root);
  greenputRoot = resolve(greenputRoot);
  const out = [];
  let scanned = 0;
  for (const file of walk(root, join(root, 'test', 'fixtures'))) {
    const name = file.slice(file.lastIndexOf(sep) + 1);
    if (name === 'package.json' || name === 'project.json') {
      scanned++;
      const json = JSON.parse(readFileSync(file, 'utf8'));
      for (const field of DEP_FIELDS) {
        for (const dep of Object.keys(json[field] ?? {})) {
          if (FORBIDDEN_PKG.test(dep)) out.push({ file, line: 1, spec: dep, reason: `GreenPut package in ${field}` });
        }
      }
      for (const dep of json.implicitDependencies ?? []) {
        if (GREENPUT_NX.test(dep)) out.push({ file, line: 1, spec: dep, reason: 'GreenPut Nx implicit dependency' });
      }
      continue;
    }
    if (!CODE.has(extname(file))) continue;
    scanned++;
    const text = readFileSync(file, 'utf8');
    for (const re of SPECIFIERS) {
      for (const m of text.matchAll(re)) {
        const reason = badSpecifier(m[2], file, greenputRoot);
        if (reason) out.push({ file, line: lineOf(text, m.index), spec: m[2], reason });
      }
    }
    for (const m of text.matchAll(LEADS_INTERNALS)) out.push({ file, line: lineOf(text, m.index), spec: m[0], reason: 'dl-leads internal' });
  }
  return Object.assign(out, { scanned });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [root = DEFAULT_ROOT, greenputRoot = DEFAULT_GREENPUT_ROOT] = process.argv.slice(2);
  const v = findViolations({ root, greenputRoot });
  if (v.length) {
    console.error(`basenative boundary: ${v.length} violation(s). BaseNative must never depend on GreenPut or dl-leads (ADR 0008); move the piece into libs/basenative or behind an adapter instead.`);
    for (const x of v) console.error(`  ${relative(process.cwd(), x.file)}:${x.line}  ${x.spec}  (${x.reason})`);
    process.exit(1);
  }
  console.log(`basenative boundary: ok (${v.scanned} files scanned)`);
}
