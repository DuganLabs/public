// Fill-contrast fidelity table and before/after swatch sheet for the filled primary (basenative F6, design ACs 1 and 3;
// basenative T144378: the sheet also draws the dark-mode rows and prints the ring DeltaE2000).
// Usage: node tools/brand/fill-report.mjs [--json] [--sheet out.png]
// "before" is the Dec 5 sheet hex on the page; "after" is what the button paints now (--accent-fill, plus --accent-ring when used).
// Dark mode paints --accent-fill: accentDark with --accent-ring: transparent (libs/basenative/src/render.js), so the dark
// "before" is accentDark itself and a dark row reads "dark unchanged" while the F6 fill step stays light-only.
// Measured with color-metrics.mjs, which does not import brand.js.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { appDir, siteNames } from '../deploy/app-dir.mjs';
import { deriveTheme, ringOverride } from '../../libs/basenative/src/brand.js';
import { SURFACE, wcag, deltaE2000, hueDelta } from './color-metrics.mjs';

const min = (hex, scheme) => Math.min(...SURFACE[scheme].map((bg) => wcag(hex, bg)));

export function rows() {
  const out = [];
  for (const app of siteNames()) {
    const { brand } = JSON.parse(readFileSync(appDir(app) + '/content.json', 'utf8'));
    const t = deriveTheme(brand.primary, brand.secondary, brand.ring);
    // T278216: a valid brand.ring replaces the computed light ring and is flagged as an override in every output.
    const override = ringOverride(brand.ring);
    const sheet = brand.primary.toLowerCase();
    for (const [scheme, fill, ring, ink] of [['light', t.accentFill, t.accentRing ?? null, t.accentInk], ['dark', t.accentDark, null, t.accentInkDark]]) {
      const base = scheme === 'light' ? sheet : t.accentDark;
      out.push({ app, scheme, sheet: base, sheetMin: min(base, scheme), fill, ring, fillMin: min(fill, scheme), ringMin: ring ? min(ring, scheme) : null, ink, inkOnFill: wcag(ink, fill), dE: deltaE2000(base, fill), hue: hueDelta(base, fill), ringDE: ring ? deltaE2000(base, ring) : null, ringHue: ring ? hueDelta(base, ring) : null, ...(override && scheme === 'light' ? { ringOverride: true } : {}) });
    }
  }
  return out;
}

export function markdown(r) {
  const lines = [
    '| brand | scheme | sheet fill | sheet on page | fill | fill on page | ring | ring on page | ink on fill | fill dE2000 | fill hue | ring dE2000 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const x of r) lines.push('| ' + [x.app, x.scheme, x.sheet, x.sheetMin.toFixed(2), x.fill, x.fillMin.toFixed(2), x.ring ? x.ring + (x.ringOverride ? ' (override)' : '') : 'none', x.ringMin ? x.ringMin.toFixed(2) : '-', x.inkOnFill.toFixed(2), x.dE.toFixed(1), x.hue.toFixed(2), x.ringDE ? x.ringDE.toFixed(1) : '-'].join(' | ') + ' |');
  return lines.join('\n');
}

// The right-hand note on each swatch row.
export function note(x) {
  const ringDE = x.ringDE != null ? ', ring dE2000 ' + x.ringDE.toFixed(1) : '';
  if (x.ring) return 'ring ' + x.ring + (x.ringOverride ? ' (override)' : '') + ' ' + x.ringMin.toFixed(2) + ':1' + ringDE;
  const same = x.fill === x.sheet;
  if (x.scheme === 'dark') return same ? 'dark unchanged' : 'dE2000 ' + x.dE.toFixed(1) + ', hue ' + x.hue.toFixed(1);
  return same ? 'unchanged' : 'dE2000 ' + x.dE.toFixed(1) + ', hue ' + x.hue.toFixed(1);
}

// Before/after swatch sheet as SVG: one light row and one dark row per brand, in rows() order.
export function sheetSvg(r) {
  const W = 680;
  const H = 70;
  const PAGE = { light: '#fbfbfa', dark: SURFACE.dark[0] };
  const TEXT = { light: '#333', dark: '#d6d6d6' };
  let body = '';
  const btn = (x, y, fill, ring, ink, label) => '<rect x="' + x + '" y="' + y + '" width="120" height="44" rx="11" fill="' + fill + '"' + (ring ? ' stroke="' + ring + '" stroke-width="1" ' : '') + '/><text x="' + (x + 60) + '" y="' + (y + 27) + '" text-anchor="middle" font-family="Helvetica" font-size="14" font-weight="600" fill="' + ink + '">' + label + '</text>';
  r.forEach((x, i) => {
    const y = i * H;
    body += '<rect x="0" y="' + y + '" width="' + W + '" height="' + H + '" fill="' + PAGE[x.scheme] + '"/><text x="12" y="' + (y + 18) + '" font-family="Helvetica" font-size="12" fill="' + TEXT[x.scheme] + '">' + x.app + ' (' + x.scheme + ')</text>';
    body += btn(150, y + 12, x.sheet, null, x.ink, 'before ' + x.sheetMin.toFixed(2));
    body += btn(290, y + 12, x.fill, x.ring, x.ink, 'after ' + x.fillMin.toFixed(2));
    body += '<text x="425" y="' + (y + 30) + '" font-family="Helvetica" font-size="11" fill="' + TEXT[x.scheme] + '">' + note(x) + '</text>';
  });
  const h = r.length * H;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + h + '" viewBox="0 0 ' + W + ' ' + h + '">' + body + '</svg>';
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const r = rows();
  if (args.includes('--json')) console.log(JSON.stringify(r, null, 1));
  else console.log(markdown(r));

  const sheetOut = args.includes('--sheet') ? args[args.indexOf('--sheet') + 1] : null;
  if (sheetOut) {
    const { Resvg } = await import('@resvg/resvg-js');
    writeFileSync(sheetOut, new Resvg(sheetSvg(r), { fitTo: { mode: 'width', value: 680 * 2 } }).render().asPng());
    console.log('wrote', sheetOut);
  }
}
