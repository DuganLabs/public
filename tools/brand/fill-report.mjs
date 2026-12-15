// Fill-contrast fidelity table and before/after swatch sheet for the filled primary (basenative F6, design ACs 1 and 3).
// Usage: node tools/brand/fill-report.mjs [--json] [--sheet out.png]
// "before" is the Dec 5 sheet hex on the page; "after" is what the button paints now (--accent-fill, plus --accent-ring when used).
// Measured with color-metrics.mjs, which does not import brand.js.
import { readFileSync, writeFileSync } from 'node:fs';
import { appDir, siteNames } from '../deploy/app-dir.mjs';
import { deriveTheme } from '../../libs/basenative/src/brand.js';
import { SURFACE, wcag, deltaE2000, hueDelta } from './color-metrics.mjs';

const args = process.argv.slice(2);
const min = (hex, scheme) => Math.min(...SURFACE[scheme].map((bg) => wcag(hex, bg)));

export function rows() {
  const out = [];
  for (const app of siteNames()) {
    const { brand } = JSON.parse(readFileSync(appDir(app) + '/content.json', 'utf8'));
    const t = deriveTheme(brand.primary, brand.secondary);
    const sheet = brand.primary.toLowerCase();
    for (const [scheme, fill, ring, ink] of [['light', t.accentFill, t.accentRing ?? null, t.accentInk], ['dark', t.accentDark, null, t.accentInkDark]]) {
      const base = scheme === 'light' ? sheet : t.accentDark;
      out.push({ app, scheme, sheet: base, sheetMin: min(base, scheme), fill, ring, fillMin: min(fill, scheme), ringMin: ring ? min(ring, scheme) : null, ink, inkOnFill: wcag(ink, fill), dE: deltaE2000(base, fill), hue: hueDelta(base, fill), ringDE: ring ? deltaE2000(base, ring) : null, ringHue: ring ? hueDelta(base, ring) : null });
    }
  }
  return out;
}

const r = rows();
if (args.includes('--json')) console.log(JSON.stringify(r, null, 1));
else {
  console.log('| brand | scheme | sheet fill | sheet on page | fill | fill on page | ring | ring on page | ink on fill | fill dE2000 | fill hue | ring dE2000 |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const x of r) console.log('| ' + [x.app, x.scheme, x.sheet, x.sheetMin.toFixed(2), x.fill, x.fillMin.toFixed(2), x.ring ?? 'none', x.ringMin ? x.ringMin.toFixed(2) : '-', x.inkOnFill.toFixed(2), x.dE.toFixed(1), x.hue.toFixed(2), x.ringDE ? x.ringDE.toFixed(1) : '-'].join(' | ') + ' |');
}

const sheetOut = args.includes('--sheet') ? args[args.indexOf('--sheet') + 1] : null;
if (sheetOut) {
  const { Resvg } = await import('@resvg/resvg-js');
  const W = 560;
  const H = 70;
  let body = '';
  const btn = (x, y, fill, ring, ink, label) => '<rect x="' + x + '" y="' + y + '" width="120" height="44" rx="11" fill="' + fill + '"' + (ring ? ' stroke="' + ring + '" stroke-width="1" ' : '') + '/><text x="' + (x + 60) + '" y="' + (y + 27) + '" text-anchor="middle" font-family="Helvetica" font-size="14" font-weight="600" fill="' + ink + '">' + label + '</text>';
  r.filter((x) => x.scheme === 'light').forEach((x, i) => {
    const y = i * H;
    const same = x.fill === x.sheet && !x.ring;
    body += '<rect x="0" y="' + y + '" width="' + W + '" height="' + H + '" fill="#fbfbfa"/><text x="12" y="' + (y + 18) + '" font-family="Helvetica" font-size="12" fill="#333">' + x.app + ' (light)</text>';
    body += btn(150, y + 12, x.sheet, null, x.ink, 'before ' + x.sheetMin.toFixed(2));
    body += btn(290, y + 12, x.fill, x.ring, x.ink, 'after ' + x.fillMin.toFixed(2));
    body += '<text x="425" y="' + (y + 30) + '" font-family="Helvetica" font-size="11" fill="#333">' + (x.ring ? 'ring ' + x.ring + ' ' + x.ringMin.toFixed(2) + ':1' : same ? 'unchanged' : 'dE2000 ' + x.dE.toFixed(1) + ', hue ' + x.hue.toFixed(1)) + '</text>';
  });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + (r.length / 2) * H + '" viewBox="0 0 ' + W + ' ' + (r.length / 2) * H + '">' + body + '</svg>';
  writeFileSync(sheetOut, new Resvg(svg, { fitTo: { mode: 'width', value: W * 2 } }).render().asPng());
  console.log('wrote', sheetOut);
}
