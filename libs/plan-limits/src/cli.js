#!/usr/bin/env node
// plan-limits CLI: validate | render [--write] | check   [--as-of YYYY-MM-DD] [--max-age-days N] [--warn-stale]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry, validateRegistry } from './validate.js';
import { renderMarkdown, OUTPUT_PATH } from './render.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dataPath = resolve(ROOT, opt('--data') ?? 'libs/plan-limits/data/plan-limits.json');
const outPath = resolve(ROOT, opt('--out') ?? OUTPUT_PATH);

function usage() {
  console.error('usage: cli.js <validate|render [--write]|check> [--as-of YYYY-MM-DD] [--max-age-days N] [--warn-stale]');
  return 2;
}

function validate() {
  let reg;
  try {
    reg = loadRegistry(dataPath);
  } catch (err) {
    console.error(`plan-limits: cannot read registry: ${err.message}`);
    return { code: 1 };
  }
  const maxAge = opt('--max-age-days');
  const res = validateRegistry(reg, {
    asOfDate: opt('--as-of'),
    maxAgeDays: maxAge !== undefined ? Number(maxAge) : undefined,
    staleFails: !args.includes('--warn-stale'),
  });
  for (const w of res.warnings) console.warn('plan-limits: warning: ' + w);
  for (const e of res.errors) console.error('plan-limits: error: ' + e);
  return { code: res.ok ? 0 : 1, reg };
}

let code;
if (cmd === 'validate') {
  const v = validate();
  if (v.code === 0) console.log(`plan-limits: ok  ${v.reg.entries.length} entries valid`);
  code = v.code;
} else if (cmd === 'render') {
  const v = validate();
  if (v.code !== 0) code = v.code;
  else {
    const md = renderMarkdown(v.reg);
    if (args.includes('--write')) {
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, md);
      console.log('plan-limits: wrote ' + OUTPUT_PATH);
    } else process.stdout.write(md);
    code = 0;
  }
} else if (cmd === 'check') {
  const v = validate();
  code = v.code;
  if (v.code === 0) {
    const md = renderMarkdown(v.reg);
    const have = existsSync(outPath) ? readFileSync(outPath, 'utf8') : null;
    if (have === md) console.log('plan-limits: ok  registry valid and ' + OUTPUT_PATH + ' matches render');
    else {
      console.error('plan-limits: error: ' + OUTPUT_PATH + (have === null ? ' is missing' : ' drifted from the deterministic render') + '; run: node libs/plan-limits/src/cli.js render --write');
      code = 1;
    }
  }
} else code = usage();
process.exit(code);
