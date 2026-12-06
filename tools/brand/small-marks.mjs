#!/usr/bin/env node
// Dev sheet: for each mark with a small glyph, the current (full) mark at 16/24/32 against the small glyph
// at 16/24 and the full mark at 32+, on light and dark tab-strip backgrounds, plus an 8x pixel zoom of the
// real 16 px render. Output is not committed (like preview.mjs); pass a path to keep a copy.
//   node tools/brand/small-marks.mjs [out.png]
import { Resvg } from '@resvg/resvg-js';
import { appDir, siteNames } from '../deploy/app-dir.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { withBrand, TAB_LIGHT, TAB_DARK } from '../../libs/coming-soon/src/brand.js';
import { glyphSvg, hasSmallMark, FAVICON_LIGHT, FAVICON_DARK } from '../../libs/coming-soon/src/logo.js';

const out = process.argv[2] ?? 'dist/brand-preview/small-marks.png';
mkdirSync(dirname(out), { recursive: true });
const apps = ['visitnorthwood', 'hipowerinc', 'warrenmd'];
const FONT = 'Inter, Helvetica, Arial, DejaVu Sans, sans-serif';
const render = (svg, w) => new Resvg(svg, { fitTo: { mode: 'width', value: w } }).render();
const b64 = (svg, w) => render(svg, w).asPng().toString('base64');
const img = (x, y, w, svg) => `<image x="${x}" y="${y}" width="${w}" height="${w}" href="data:image/png;base64,${b64(svg, w)}"/>`;
const text = (x, y, s, fill, size = 11, weight = 400) => `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}">${s}</text>`;

const PANEL_W = 620;
const GUTTER = 150;
const ROW_H = 210;
const HEAD = 64;
let body = '';
apps.forEach((app, i) => {
  const c = withBrand(JSON.parse(readFileSync(`${appDir(app)}/content.json`, 'utf8')));
  if (!hasSmallMark(c)) throw new Error(`${app} has no small glyph`);
  const y0 = HEAD + i * ROW_H;
  body += text(14, y0 + 24, c.name, '#111', 15, 700);
  [['light', TAB_LIGHT, FAVICON_LIGHT, '#444', 0], ['dark', TAB_DARK, FAVICON_DARK, '#c4c4c8', 1]].forEach(([mode, bg, ink, label, k]) => {
    const px = GUTTER + k * PANEL_W;
    body += `<rect x="${px}" y="${y0}" width="${PANEL_W - 14}" height="${ROW_H - 14}" rx="8" fill="${bg}" stroke="${mode === 'light' ? '#d4d4d8' : '#3f3f46'}"/>`;
    body += text(px + 14, y0 + 22, `${mode} tab strip`, label, 12, 700);
    const mark = (small, size) => glyphSvg(c, { color: ink, size, small });
    const baseY = y0 + 84; // icons sit on this baseline
    const row = (x, label1, sizes, small) => {
      body += text(x, y0 + 106, label1, label);
      for (const sz of sizes) { body += img(x, baseY - sz, sz, mark(small, sz)); x += sz + 12; }
    };
    row(px + 14, 'current 16/24/32', [16, 24, 32], false);
    row(px + 180, 'new glyph 16/24', [16, 24], true);
    row(px + 330, 'full mark 32/48 (unchanged)', [32, 48], false);
    // 16 px renders at 5x, pixel for pixel
    const zoom = (small, zx, zy) => {
      const pxs = render(mark(small, 16), 16).pixels;
      let r = `<rect x="${zx - 1}" y="${zy - 1}" width="82" height="82" fill="none" stroke="${label}" stroke-opacity=".3" stroke-dasharray="2 2"/>`;
      for (let j = 0; j < 256; j++) { const a = pxs[j * 4 + 3]; if (a) r += `<rect x="${zx + (j % 16) * 5}" y="${zy + Math.floor(j / 16) * 5}" width="5" height="5" fill="${ink}" opacity="${(a / 255).toFixed(2)}"/>`; }
      return r;
    };
    body += zoom(false, px + 14, y0 + 114) + text(px + 104, y0 + 160, 'current at 16 px, 5x', label);
    body += zoom(true, px + 330, y0 + 114) + text(px + 420, y0 + 160, 'new at 16 px, 5x', label);
  });
});
const W = GUTTER + PANEL_W * 2;
const H = HEAD + apps.length * ROW_H + 10;
const head = text(14, 26, 'Small-size mark glyphs: before / after', '#111', 18, 700) + text(14, 44, 'Full marks stay for 32 px and up. Glyphs are black on light, white on dark, pixel-snapped on a 16 grid, for favicons and tabs (16 to 24 px).', '#555', 11);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#f4f4f5"/>${head}${body}</svg>`;
writeFileSync(out, new Resvg(svg, { fitTo: { mode: 'width', value: W * 2 } }).render().asPng());
console.log('wrote', out);
