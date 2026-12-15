#!/usr/bin/env node
// node tools/pm/new-card.mjs <app> "<title>" [--status proposed] [--prop key=value]... [--root .]
// Adds apps/<app>/pm/cards/<ID>.md with a collision-free id (prefix T plus six random digits; never max+1, which two
// branches would both pick). Lints the app afterwards and removes the file again when the result is invalid. Prints the id.
// Existing T-numbers are untouched. Adding a card edits no other file, so it cannot conflict with any other PR.
import { writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { newId, serializeCard } from '../../libs/pm/src/model.js';
import { readApp, readEpics } from './lib.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const props = {};
args.forEach((a, i) => {
  if (a !== '--prop') return;
  const m = /^([a-z][a-z0-9_]*)=(.*)$/.exec(args[i + 1] ?? '');
  if (!m) { console.error('--prop wants key=value'); process.exit(2); }
  props[m[1]] = m[2];
});
const positional = args.filter((a, i) => !a.startsWith('--') && !['--status', '--prop', '--root'].includes(args[i - 1]));
const [app, title] = positional;
const root = opt('root', '.');
const status = opt('status', 'proposed');
if (!app || !title) {
  console.error('usage: node tools/pm/new-card.mjs <app> "<title>" [--status proposed|idea|accepted] [--prop key=value]...');
  process.exit(2);
}
const epics = readEpics(root).epics;
const pm = readApp(app, { root, epics });
const id = newId(pm, 'task');
const dir = join(root, 'apps', app, 'pm', 'cards');
const file = join(dir, `${id}.md`);
mkdirSync(dir, { recursive: true });
writeFileSync(file, serializeCard({ id, kind: 'task', status, title: title.trim(), props: { ...props, created: props.created ?? new Date().toISOString().slice(0, 10) } }));
try {
  readApp(app, { root, epics });
} catch (e) {
  unlinkSync(file);
  console.error(e.message);
  process.exit(1);
}
console.log(id);
