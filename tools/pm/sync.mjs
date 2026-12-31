#!/usr/bin/env node
// node tools/pm/sync.mjs [--check]
// Lints every app's PM files (product.md, cards/, briefs/) and pm/EPICS.md, then writes the GENERATED files:
//   apps/<app>/pm/pm.generated.js   the model the app's Worker imports for /pm
//   apps/<app>/pm/BOARD.md          the kanban view of the app's cards
//   pm/epics.generated.mjs          the parsed pm/EPICS.md for the owner portfolio Worker
//   BOARD.md                        the monorepo rollup (epics, per-app columns, open work, briefs)
// None of them is committed (.gitignore). They are functions of many pull requests, so a committed copy conflicts on
// every merge; the sources are one file per card and per brief, which never conflict. `pnpm install` runs this script
// (postinstall) and CI and the pre-PR guard run it, so the files exist wherever the repo is built.
// --check writes nothing. It exits 1 when a source is invalid, a hand-written legacy BOARD.md is still around, or a
// generated file is tracked by git (CI, via nx run pm:test and tools/ci/guard.sh).
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readAll, generatedFiles, legacyBoards, isGeneratedPath, generatedPm } from './lib.mjs';

const check = process.argv.includes('--check');
export const generated = generatedPm;

const { pms, epics, errors } = readAll('.');
let bad = errors.length;
for (const e of errors) console.error(e);
for (const app of legacyBoards('.')) {
  console.error(`apps/${app}/pm/BOARD.md is a hand-written board: cards live in apps/${app}/pm/cards/<ID>.md now (node tools/pm/migrate-cards.mjs --write moves them)`);
  bad++;
}
let tracked = [];
try {
  tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(isGeneratedPath);
} catch { /* not a git checkout (a packed or copied tree): nothing to compare */ }
for (const f of tracked) {
  console.error(`${f} is generated and must not be committed (git rm --cached ${f}); node tools/pm/sync.mjs regenerates it locally`);
  bad++;
}
if (!errors.length && !bad) {
  if (!check) {
    // Stamp the latest committed PM input, not the render time or an unrelated HEAD.
    // Keep the P5 mirror and raw Git model independent of deployment metadata.
    const paths = ['pm/EPICS.md', 'apps/*/pm/cards/*.md', 'apps/*/pm/briefs/*.md', 'apps/*/pm/product.md'];
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }).trim();
    try {
      if (!git('status','--porcelain','--',...paths) && git('rev-parse','--is-shallow-repository') === 'false') {
        const [revision, at] = git('log','-1','--format=%H %cI','--',...paths).split(' ');
        if (/^[a-f0-9]{40}$/.test(revision) && Number.isFinite(Date.parse(at))) {
          for (const pm of pms) pm.snapshot = {revision, at};
        }
      }
    } catch { /* No source claim for an exported tree. */ }
    for (const [file, out] of generatedFiles({ pms, epics })) writeFileSync(file, out);
  }
  console.log(`pm: ${pms.length} apps, ${epics.length} epics, ${pms.reduce((n, p) => n + p.project.backlog.length, 0)} cards, ${pms.reduce((n, p) => n + p.briefs.length, 0)} briefs ${check ? 'valid' : 'generated (not committed)'}`);
}
process.exit(bad ? 1 : 0);
