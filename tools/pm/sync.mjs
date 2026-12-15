#!/usr/bin/env node
// node tools/pm/sync.mjs [--check] [--no-index]
// Lints every app's PM files (product.md, BOARD.md, briefs/) and pm/EPICS.md, then writes
//   apps/<app>/pm/pm.generated.js   the model the app's Worker imports for /pm
//   BOARD.md                        the monorepo rollup (epics, per-app columns, open work, briefs)
// Then regenerates the repo index (it lists the boards; --no-index skips that).
// --check writes nothing and exits 1 when anything is invalid or stale (CI, via nx run pm:test).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readAll, renderRootBoard, ROOT_BOARD, generatedPm, generatedEpics, EPICS_GENERATED } from './lib.mjs';

const check = process.argv.includes('--check');
export const generated = generatedPm;

const { pms, epics, errors } = readAll('.');
let bad = errors.length;
for (const e of errors) console.error(e);
const outputs = pms.map((pm) => [`apps/${pm.app}/pm/pm.generated.js`, generated(pm)]);
if (!errors.length) outputs.push([EPICS_GENERATED, generatedEpics(epics)], [ROOT_BOARD, renderRootBoard({ pms, epics })]);
for (const [file, out] of outputs) {
  if (check) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== out) { console.error(`${file} is stale: run node tools/pm/sync.mjs`); bad++; }
  } else writeFileSync(file, out);
}
if (!bad) console.log(`pm: ${pms.length} apps, ${epics.length} epics, ${pms.reduce((n, p) => n + p.project.backlog.length, 0)} cards, ${pms.reduce((n, p) => n + p.briefs.length, 0)} briefs ${check ? 'in sync' : 'written'}`);
if (!check && !bad && !process.argv.includes('--no-index')) execFileSync(process.execPath, ['tools/repo-index/build.mjs'], { stdio: 'inherit' });
process.exit(bad ? 1 : 0);
