#!/usr/bin/env node
// CI gate for the PM verify scripts (tools/pm/verify-t*.mjs). Used by .github/workflows/ci.yml.
//  (a) The verify self-test (tools/pm/verify-failclosed.test.mjs) always runs and always gates.
//  (b) A verify-tNN script gates CI only when its card is in the Done column of its board. The board
//      column is the status; words like [DONE] or [VERIFIED] in a card title are ignored.
//      Cards not in Done run too, but their result is a non-blocking summary line.
// Which board a script belongs to comes from tools/pm/verify-cards.json (card ids repeat across boards).
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, appendFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Column (lower case) that holds card `id` on a board, or null when the card is not on it. */
export function cardColumn(boardText, id) {
  let column = null;
  for (const raw of boardText.split(/\r?\n/)) {
    const h = raw.match(/^##\s+(.+?)\s*$/);
    if (h) { column = h[1].toLowerCase(); continue; }
    const c = raw.match(/^-\s+(T[0-9A-Za-z]+)\s/);
    if (c && c[1] === id) return column;
  }
  return null;
}

export const GATING_COLUMNS = new Set(['done']);

/** { gates, column } for a script. Unknown script, board or card never gates, and says why. */
export function gateFor(script, map, root = ROOT) {
  const m = map[script];
  if (!m) return { gates: false, column: null, why: 'no board mapping' };
  const board = path.join(root, 'apps', m.board, 'pm', 'BOARD.md');
  if (!existsSync(board)) return { gates: false, column: null, why: 'board not found: ' + m.board };
  const column = cardColumn(readFileSync(board, 'utf8'), m.card);
  if (!column) return { gates: false, column: null, why: m.board + '/' + m.card + ' not on its board' };
  return { gates: GATING_COLUMNS.has(column), column, why: m.board + '/' + m.card + ' is in ' + column };
}

function run(args) {
  const p = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
  return { code: p.status ?? 1, out: (p.stdout ?? '') + (p.stderr ?? '') };
}

// Keep child output private. Surface only the IDs from the verifier's check headers.
export function failedCheckIds(output) {
  return [...output.matchAll(/^  \[(?:FAIL|WARNING|SKIPPED|BLANK)\] (AC\d+[a-z]?)\b/gm)].map((match) => match[1]);
}

export function main(log = console.log) {
  let failed = false;
  const selfTests = [
    'tools/pm/verify-failclosed.test.mjs', 'tools/pm/verify-ci.test.mjs',
    'tools/pm/pilot-intake.test.mjs', 'tools/pm/pilot-settlement.test.mjs',
    'tools/pm/private-request.test.mjs',
  ];
  for (const selfTest of selfTests) {
  if (existsSync(path.join(ROOT, selfTest))) {
    const r = run(['--test', selfTest]);
    const ok = r.code === 0;
    log((ok ? 'PASS' : 'FAIL') + ' self-test ' + selfTest + ' (always gates)');
    if (!ok) { failed = true; log(r.out.split('\n').filter((l) => /not ok|fail/.test(l)).slice(0, 10).join('\n')); }
  } else {
    log('FAIL self-test ' + selfTest + ' is missing (always gates)');
    failed = true;
  }
  }

  const mapPath = path.join(ROOT, 'tools/pm/verify-cards.json');
  const map = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, 'utf8')) : {};
  const scripts = readdirSync(path.join(ROOT, 'tools/pm')).filter((f) => /^verify-t.*\.mjs$/.test(f)).sort();
  const summary = [];
  for (const s of scripts) {
    const g = gateFor(s, map);
    const r = run([path.join('tools/pm', s)]);
    const ok = r.code === 0;
    const verdict = (r.out.match(/: (VERIFIED|FAILED|INCOMPLETE)\b/) ?? [])[1] ?? (ok ? 'exit 0' : 'exit ' + r.code);
    const mode = g.gates ? 'GATES' : 'non-blocking';
    const ids = !ok && g.gates ? failedCheckIds(r.out) : [];
    const detail = ids.length ? ' (' + ids.join(', ') + ')' : '';
    const line = (ok ? 'PASS' : 'FAIL') + ' ' + s + ': ' + verdict + detail + ' [' + mode + '; ' + g.why + ']';
    log(line);
    summary.push(line);
    if (!ok && g.gates) failed = true;
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### PM verify scripts\n\n' + summary.map((l) => '- ' + l).join('\n') + '\n'); } catch { /* summary is optional */ }
  }
  log(failed ? 'verify gate: FAILED' : 'verify gate: OK');
  return failed ? 1 : 0;
}

const isMain = (argv1, metaUrl) => {
  try {
    const a = realpathSync(path.resolve(argv1));
    const b = realpathSync(fileURLToPath(metaUrl));
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    return path.resolve(argv1) === fileURLToPath(metaUrl);
  }
};
if (process.argv[1] && isMain(process.argv[1], import.meta.url)) process.exit(main());
