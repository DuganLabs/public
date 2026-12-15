#!/usr/bin/env node
/**
 * Layout and naming rules from ADR 0009 (docs/adr/0009-monorepo-layout-and-naming.md), as code.
 *
 *   node tools/deploy/layout-check.mjs [--map]     the committed map obeys the rules (default; the unit test runs this)
 *   node tools/deploy/layout-check.mjs --repo      every Nx project, Worker, Pages project and product directory in the
 *                                                  repo is listed in the map
 *   node tools/deploy/layout-check.mjs --names     every Nx project is named by the rule for the directory it lives in,
 *                                                  unless the map lists it as not yet renamed (the check F28 wires into CI)
 *   node tools/deploy/layout-check.mjs --status    done / total per kind
 *   node tools/deploy/layout-check.mjs --markdown  the tables the ADR embeds
 *
 * Read-only: it reads git-tracked files and writes nothing. Exit 1 on any problem.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const MAP_PATH = 'docs/adr/0009-layout-map.json';
const BT = String.fromCharCode(96);

export const KINDS = ['dir', 'nx', 'worker', 'pages'];
export const TAGS = ['path-only', 'live'];
export const STATUSES = ['done', 'pending', 'deferred', 'retire', 'decision', 'exception'];
/** Lowercase words joined by single hyphens. A dot would be a TLD. */
export const WORD = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PLACEHOLDER = /[*<]/;
/** Second-level directory names that mark a stem folder (apps/<stem>/<sub>). */
const SUBS = new Set(['www', 'private', 'pm', 'api', 'app', 'brand', 'marketing', 'tenant', 'e2e']);

/**
 * Split a repo-relative directory into the parts the rules talk about.
 *   apps/<stem>/<sub>          a site or app: domain stem plus subdomain
 *   apps/<stem>/<sub>/<part>   a package inside an app (worker, pages)
 *   libs/<name>, services/<name>, tools/<name>
 */
export function parseDir(dir) {
  const p = dir.split('/').filter(Boolean);
  if (p[0] === 'apps' && p.length >= 3) return { root: 'apps', stem: p[1], sub: p[2], part: p[3] ?? null };
  if (['libs', 'services', 'tools'].includes(p[0]) && p.length === 2) return { root: p[0], name: p[1] };
  return null;
}

/** The Nx project, Worker and Pages name the rules give a directory. null means the rule does not cover it. */
export function expectedName(dir) {
  const d = parseDir(dir);
  if (!d || d.root === 'tools') return null;
  if (d.root === 'apps') return d.part ? d.stem + '-' + d.sub + '-' + d.part : d.stem + '-' + d.sub;
  return d.name;
}

/** Rule R1: no TLD, no dots, words only. Placeholders and nested-workspace paths are not parsed here. */
export function dirProblems(dir) {
  if (PLACEHOLDER.test(dir)) return [];
  const d = parseDir(dir);
  const out = [];
  if (!d) {
    if (!dir.includes('/workspace/') && dir.split('/').length > 2) out.push('not a layout path: ' + dir);
    return out;
  }
  if (d.root === 'apps') {
    if (!WORD.test(d.stem)) out.push(dir + ': stem "' + d.stem + '" must be lowercase words with no dots (no TLD)');
    if (!WORD.test(d.sub)) out.push(dir + ': subdomain "' + d.sub + '" must be lowercase words with no dots');
    if (/-(com|net|org|io|dev)$/.test(d.stem)) out.push(dir + ': stem "' + d.stem + '" looks like it carries a TLD');
  } else if (!WORD.test(d.name)) out.push(dir + ': name "' + d.name + '" must be lowercase words');
  return out;
}

/** Problems in the map. An empty array means the map obeys the rules. */
export function validateMap(map) {
  const out = [];
  const seen = new Set();
  const byUnit = new Map();
  for (const r of map.rows) {
    const key = r.kind + '|' + r.unit + '|' + r.from;
    if (seen.has(key)) out.push('duplicate row ' + key);
    seen.add(key);
    if (!KINDS.includes(r.kind)) out.push(key + ': unknown kind ' + r.kind);
    if (!TAGS.includes(r.tag)) out.push(key + ': tag must be path-only or live, got ' + r.tag);
    if (!STATUSES.includes(r.status)) out.push(key + ': unknown status ' + r.status);
    const want = r.kind === 'worker' || r.kind === 'pages' ? 'live' : 'path-only';
    if (r.tag !== want) out.push(key + ': a ' + r.kind + ' row is tagged ' + want + ', got ' + r.tag);
    if (r.kind === 'dir') out.push(...dirProblems(r.to));
    if (r.status === 'done' && r.kind !== 'dir' && r.from !== r.to) out.push(key + ': done but from differs from to');
    if (!byUnit.has(r.unit)) byUnit.set(r.unit, []);
    byUnit.get(r.unit).push(r);
  }
  for (const [unit, rows] of byUnit) {
    const dir = rows.find((r) => r.kind === 'dir');
    for (const r of rows) {
      if (r.kind === 'dir' || r.status === 'exception' || r.status === 'retire') continue;
      const from = r.as ?? dir?.to;
      if (!from) {
        out.push(unit + ': ' + r.kind + ' row needs a dir row (or an "as" directory) to derive the rule from');
        continue;
      }
      if (r.as) out.push(...dirProblems(r.as));
      const want = expectedName(from);
      if (want === null) out.push(unit + ': ' + r.kind + ' row on a directory the rule does not cover (' + from + ')');
      else if (r.to !== want) out.push(unit + ': ' + r.kind + ' target "' + r.to + '" should be "' + want + '" for ' + from);
    }
  }
  const ids = new Set((map.exceptions ?? []).map((e) => e.id));
  for (const r of map.rows) {
    const m = /Exception (E\d+)/.exec(r.note ?? '');
    if (r.status === 'exception' && !m) out.push(r.kind + '|' + r.unit + ': an exception row must cite its Exception Ex in the note');
    if (m && !ids.has(m[1])) out.push(r.kind + '|' + r.unit + ': cites ' + m[1] + ', which is not in exceptions');
  }
  for (const e of map.exceptions ?? []) if (!e.reason || e.reason.length < 20) out.push(e.id + ': an exception needs a reason');
  return out;
}

/** done / total per kind. */
export function status(map) {
  const s = {};
  for (const r of map.rows) {
    s[r.kind] ??= { done: 0, total: 0 };
    s[r.kind].total += 1;
    if (r.status === 'done') s[r.kind].done += 1;
  }
  return s;
}

/**
 * The F28 check. projects = [{ name, root }] from the root Nx graph. A project rooted at apps/<stem>/<sub>,
 * libs/<n> or services/<n> must carry the rule's name, unless the map lists its current name as not yet renamed.
 */
export function checkNames(projects, map) {
  const out = [];
  const allowed = new Set(map.rows.filter((r) => r.kind === 'nx' && r.status !== 'done').map((r) => r.from));
  for (const p of projects) {
    const want = expectedName(p.root);
    if (want === null || p.name === want || allowed.has(p.name)) continue;
    out.push(p.root + ': project "' + p.name + '" should be "' + want + '"');
  }
  return out;
}

/** Everything the repo has must be in the map. repo = { projects, workers, pages, dirs }. */
export function checkCoverage(repo, map) {
  const out = [];
  const has = (kind, name) => map.rows.some((r) => r.kind === kind && (r.from === name || r.to === name));
  for (const p of repo.projects) if (!has('nx', p.name)) out.push('Nx project not in the map: ' + p.name + ' (' + p.root + ')');
  for (const w of repo.workers) if (!has('worker', w.replace(/-staging$/, ''))) out.push('Worker not in the map: ' + w);
  for (const g of repo.pages) if (!has('pages', g.replace(/-staging$/, ''))) out.push('Pages project not in the map: ' + g);
  for (const d of repo.dirs) {
    const hit = map.rows.some((r) => r.kind === 'dir' && [r.from, r.to].some((x) => d === x || d.startsWith(x + '/') || (x.includes('<stem>') && d.endsWith('/pm')) || (x.endsWith('/*') && d.startsWith(x.slice(0, -1)))));
    if (!hit) out.push('directory not in the map: ' + d);
  }
  return out;
}

const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean);

/** Read the repo: tracked project.json files outside nested workspaces, wrangler names, Pages project names, directories. */
export function readRepo() {
  const projects = [];
  const workers = new Set();
  const pages = new Set();
  const dirs = new Set();
  for (const f of git(['ls-files'])) {
    const seg = f.split('/');
    const base = seg[seg.length - 1];
    if (['apps', 'libs', 'services'].includes(seg[0]) && seg.length > 2) dirs.add(SUBS.has(seg[2]) && seg[0] === 'apps' ? seg.slice(0, 3).join('/') : seg.slice(0, 2).join('/'));
    if (base === 'project.json' && !f.includes('/workspace/')) {
      const j = JSON.parse(readFileSync(join(ROOT, f), 'utf8'));
      projects.push({ name: j.name, root: dirname(f) });
    } else if (base === 'wrangler.toml' && !f.includes('/workspace/examples/') && !f.startsWith('apps/basenative-framework/')) {
      const t = readFileSync(join(ROOT, f), 'utf8');
      const m = t.match(/^name\s*=\s*"([^"]+)"/m);
      if (m && !/pages_build_output_dir/.test(t)) workers.add(m[1]);
    } else if (base === 'deploy.json') {
      const j = JSON.parse(readFileSync(join(ROOT, f), 'utf8'));
      if (j.pagesProject) for (const v of Object.values(j.pagesProject)) pages.add(v);
    } else if (/^\.github\/workflows\/.+\.ya?ml$/.test(f)) {
      const t = readFileSync(join(ROOT, f), 'utf8');
      for (const m of t.matchAll(/--project-name[= ]([a-z0-9-]+)/g)) pages.add(m[1]);
      for (const m of t.matchAll(/pages project create ([a-z0-9-]+)/g)) pages.add(m[1]);
    }
  }
  return { projects, workers: [...workers].sort(), pages: [...pages].sort(), dirs: [...dirs].sort() };
}

/** The tables the ADR embeds, one per kind. */
export function markdown(map) {
  const titles = { dir: 'Directories', nx: 'Nx projects', worker: 'Workers', pages: 'Pages projects' };
  const cell = (s) => String(s ?? '').replace(/\|/g, '\\|');
  const code = (s) => BT + s + BT;
  const lines = [];
  for (const kind of KINDS) {
    lines.push('#### ' + titles[kind], '', '| From | To | Tag | Status | Card | Note |', '|---|---|---|---|---|---|');
    for (const r of map.rows.filter((x) => x.kind === kind)) {
      const cols = [code(r.from), r.from === r.to ? 'same' : code(r.to), r.tag, r.status, r.card ?? '', r.note ?? ''];
      lines.push('| ' + cols.map(cell).join(' | ') + ' |');
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function loadMap() {
  return JSON.parse(readFileSync(join(ROOT, MAP_PATH), 'utf8'));
}

function main(argv) {
  const map = loadMap();
  const mode = argv.find((a) => a.startsWith('--')) ?? '--map';
  let problems = [];
  if (mode === '--map') problems = validateMap(map);
  else if (mode === '--repo') problems = checkCoverage(readRepo(), map);
  else if (mode === '--names') problems = checkNames(readRepo().projects, map);
  else if (mode === '--status') {
    for (const [k, v] of Object.entries(status(map))) console.log(k + ': ' + v.done + '/' + v.total + ' done');
    return 0;
  } else if (mode === '--markdown') {
    console.log(markdown(map));
    return 0;
  } else {
    console.error('usage: layout-check.mjs [--map|--repo|--names|--status|--markdown]');
    return 2;
  }
  for (const p of problems) console.error('layout: ' + p);
  console.log('layout ' + mode.slice(2) + ': ' + (problems.length ? problems.length + ' problem(s)' : 'ok'));
  return problems.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
