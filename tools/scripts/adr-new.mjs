#!/usr/bin/env node
// Create the next architecture decision record from the MADR template.
//   pnpm adr:new "Title"
//   node tools/scripts/adr-new.mjs "Title"
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TEMPLATE_FILE,
  kebabCase,
  todayDate,
  padNumber,
  listAdrs,
  nextNumber,
  renderReadme,
} from './adr-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADR_DIR = join(ROOT, 'docs', 'adr');

const title = process.argv.slice(2).join(' ').trim();
if (!title || title.startsWith('-')) {
  console.error('usage: pnpm adr:new "Title"');
  process.exit(2);
}

mkdirSync(ADR_DIR, { recursive: true });
const adrs = listAdrs(ROOT);
const number = padNumber(nextNumber(adrs));
const slug = kebabCase(title);
const file = `${number}-${slug}.md`;
const dest = join(ADR_DIR, file);
const templatePath = join(ADR_DIR, TEMPLATE_FILE);
const template = readFileSync(templatePath, 'utf8');
const date = todayDate();
const body = template
  .replaceAll('{NNNN}', number)
  .replaceAll('{TITLE}', title)
  .replaceAll('{DATE}', date)
  .replaceAll('{STATUS}', 'Proposed');
writeFileSync(dest, body.endsWith('\n') ? body : `${body}\n`);
const updated = listAdrs(ROOT);
writeFileSync(join(ADR_DIR, 'README.md'), renderReadme(updated));
console.log(`wrote docs/adr/${file}`);
console.log('updated docs/adr/README.md');
