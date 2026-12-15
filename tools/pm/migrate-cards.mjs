#!/usr/bin/env node
// node tools/pm/migrate-cards.mjs [--write] [--root .] [app...]
// Moves the cards of a hand-written apps/<app>/pm/BOARD.md into apps/<app>/pm/cards/<ID>.md (one file per card, the
// column becomes "- status:"), then deletes that BOARD.md (a generated, uncommitted view replaces it: node tools/pm/sync.mjs).
// Ids and props are kept exactly, so T-numbers stay stable. Without --write it only reports. Safe to re-run: apps whose
// BOARD.md is already generated are skipped, and an existing card file is never overwritten with different text.
// Use it when a branch cut before the move still edits a BOARD.md: rebase, run this on the old board text, drop the board.
import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { parseBoard, serializeCard } from '../../libs/pm/src/model.js';
import { pmApps, isLegacyBoard } from './lib.mjs';

const args = process.argv.slice(2);
const write = args.includes('--write');
const rootAt = args.indexOf('--root');
const root = rootAt >= 0 ? args[rootAt + 1] : '.';
const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--root');

export function migrateApp(app, { root = '.', write = false } = {}) {
  const dir = join(root, 'apps', app, 'pm');
  const boardPath = join(dir, 'BOARD.md');
  if (!existsSync(boardPath)) return { app, action: 'none', cards: 0 };
  const text = readFileSync(boardPath, 'utf8');
  if (!isLegacyBoard(text)) return { app, action: 'already-generated', cards: 0 };
  const { doc, errors } = parseBoard(text, { where: `${app}/pm/BOARD.md` });
  if (errors.length) throw new Error(errors.join('\n'));
  if (doc.milestones.length) throw new Error(`${app}: BOARD.md has ## Milestones, which card files do not carry; move them before migrating`);
  const files = doc.cards.map((c) => {
    const props = { ...c.props };
    delete props.state;
    return [join(dir, 'cards', `${c.id}.md`), serializeCard({ ...c, props })];
  });
  for (const [f, out] of files) if (existsSync(f) && readFileSync(f, 'utf8') !== out) throw new Error(`${f} exists with different text; resolve it first`);
  if (write) {
    mkdirSync(join(dir, 'cards'), { recursive: true });
    for (const [f, out] of files) writeFileSync(f, out);
    unlinkSync(boardPath);
  }
  return { app, action: write ? 'migrated' : 'would-migrate', cards: files.length };
}

if (process.argv[1]?.endsWith('migrate-cards.mjs')) {
  for (const app of pmApps(root).filter((a) => !only.length || only.includes(a))) {
    const r = migrateApp(app, { root, write });
    console.log(`${r.app}: ${r.action}${r.cards ? ` (${r.cards} cards)` : ''}`);
  }
  if (write) console.log('next: node tools/pm/sync.mjs (writes the generated board views), git rm --cached any tracked generated file');
}
