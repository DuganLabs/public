#!/usr/bin/env node
// node tools/pm/on-merge.mjs --url https://github.com/DuganLabs/public/pull/123 \
//   --title-file title.txt --body-file body.txt [--write] [--root .] [--github-output "$GITHUB_OUTPUT"]
//
// When a pull request merges to main, CI runs this. It sets pr: on each named card and appends the
// URL to prs: on each named brief by rewriting only those card and brief files (the generated board views
// and pm.generated.js are not committed, so nothing else changes). Status and column do not change. Unknown ids are not created.
// With no PM: line, it writes nothing. Stdout is JSON (no source body, no secrets). A one-line
// summary goes to stderr. --write is the only path that touches the tree.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { readAll } from './lib.mjs';
import { serializeCard, serializeBrief } from '../../libs/pm/src/model.js';
import { applyMergeProof } from '../../libs/pm/src/merge.js';

function putIfChanged(path, next) {
  const prev = readFileSync(path, 'utf8');
  if (prev === next) return false;
  writeFileSync(path, next);
  return true;
}

/** Write only the card and brief files that gained proof (one file per item, so this follow-up cannot conflict with any other PR). Returns paths whose bytes changed. */
export function writeChanged(root, { pms, updates }) {
  const written = [];
  for (const u of updates) {
    const pm = pms.find((p) => p.app === u.app);
    if (u.field === 'prs') {
      const b = pm.briefs.find((x) => x.id === u.id);
      const briefPath = join(root, 'apps', u.app, 'pm', 'briefs', b.file);
      if (putIfChanged(briefPath, serializeBrief(b))) written.push(briefPath);
    } else {
      const c = pm.project.backlog.find((x) => x.id === u.id);
      const cardPath = join(root, 'apps', u.app, 'pm', 'cards', `${c.id}.md`);
      if (putIfChanged(cardPath, serializeCard(c))) written.push(cardPath);
    }
  }
  return written;
}

export function run({ root = '.', url, title = '', body = '', write = false, sync = null }) {
  const { pms, errors } = readAll(root);
  if (errors.length) throw new Error(errors.join('\n'));
  const result = applyMergeProof(pms, { url, title, body });
  const written = [];
  if (write && result.changed) {
    written.push(...writeChanged(root, result));
    const regenerate = sync ?? (() => execFileSync(process.execPath, ['tools/pm/sync.mjs'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] }));
    regenerate(root);
  }
  return { ...result, written };
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function main() {
  const url = arg('url');
  if (!url) {
    console.error('usage: node tools/pm/on-merge.mjs --url <pull-url> [--title-file f] [--body-file f] [--write]');
    process.exit(2);
  }
  const title = arg('title-file') ? readFileSync(arg('title-file'), 'utf8') : (arg('title') ?? '');
  const body = arg('body-file') ? readFileSync(arg('body-file'), 'utf8') : (arg('body') ?? '');
  const result = run({ root: arg('root') ?? '.', url, title, body, write: process.argv.includes('--write') });
  const out = {
    changed: result.changed,
    updates: result.updates,
    skipped: result.skipped,
    message: result.message,
    followUp: result.followUp,
  };
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  const ghOut = arg('github-output');
  if (ghOut) appendFileSync(ghOut, `changed=${result.changed}\n`);
  const updates = result.updates.map((u) => `${u.app}/${u.id}:${u.field}`).join(',') || '-';
  const skipped = result.skipped.map((s) => `${s.app}/${s.id}`).join(',') || '-';
  console.error(`pm-merge: changed=${result.changed} updates=${updates} skipped=${skipped}`);
}

if (process.argv[1]?.endsWith('on-merge.mjs')) main();
