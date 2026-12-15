// Per-brand accent-strong fidelity table: OKLCH hue drift, CIEDE2000 and lowest contrast, before the stepping (the Dec 5 sheet hex) and after.
// Usage: node tools/brand/hue-report.mjs [path/to/brand.js] [--json]   (default: libs/basenative/src/brand.js)
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { appDir, siteNames } from '../deploy/app-dir.mjs';
import { fidelity } from './color-metrics.mjs';

const args = process.argv.slice(2);
const modPath = args.find((a) => !a.startsWith('--')) ?? 'libs/basenative/src/brand.js';
const { deriveTheme, contrast, SURFACE_DARK } = await import(pathToFileURL(resolve(modPath)).href);

export function rows() {
  const out = [];
  for (const app of siteNames()) {
    const { brand } = JSON.parse(readFileSync(appDir(app) + '/content.json', 'utf8'));
    const t = deriveTheme(brand.primary, brand.secondary);
    const darkSheet = brand.secondary && contrast(brand.secondary, SURFACE_DARK) >= 4.5 ? brand.secondary : brand.primary;
    out.push({ app, scheme: 'light', ...fidelity(brand.primary.toLowerCase(), t.accentStrong, 'light') });
    out.push({ app, scheme: 'dark', ...fidelity(darkSheet.toLowerCase(), t.accentStrongDark, 'dark') });
  }
  return out;
}
const r = rows();
if (args.includes('--json')) console.log(JSON.stringify(r, null, 1));
else {
  console.log('| brand | scheme | sheet hex | sheet min contrast | --accent-strong | hue drift (deg) | dE2000 | min contrast |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const x of r) console.log('| ' + [x.app, x.scheme, x.sheet, x.sheetMin.toFixed(2), x.strong, x.hue.toFixed(2), x.dE.toFixed(1), x.min.toFixed(2)].join(' | ') + ' |');
}
