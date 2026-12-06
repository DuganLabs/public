// Dev preview: render every mark (tile + glyph, light + dark) to one PNG sheet.
import { Resvg } from '@resvg/resvg-js';
import { appDir, siteNames } from '../deploy/app-dir.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { withBrand } from '../../libs/coming-soon/src/brand.js';
import { glyphSvg, tileSvg, faviconSvg } from '../../libs/coming-soon/src/logo.js';
import { faviconColors } from '../../libs/coming-soon/src/brand.js';
const out = process.argv[2] ?? 'dist/brand-preview';
mkdirSync(out, { recursive: true });
const apps = ['duganlabs','greenput','basenative','warrendugan','warrenmd','hipowerinc','t4bs','boxsized','pendingbusiness','theduganhouse','visitnorthwood'];
const cell = 220;
let svg = '';
apps.forEach((a, i) => {
  const c = withBrand(JSON.parse(readFileSync(`${appDir(a)}/content.json`, 'utf8')));
  const f = faviconColors(c.theme);
  const x = (i % 4) * cell, y = Math.floor(i / 4) * 2 * cell;
  svg += `<g transform="translate(${x} ${y})"><rect width="${cell}" height="${cell}" fill="#fbfbfa"/><g transform="translate(14 14)">${tileSvg(c, { fill: c.theme.accent, ink: c.theme.accentInk, size: 96 })}</g><g transform="translate(120 14)">${glyphSvg(c, { color: f.light, size: 80 })}</g><g transform="translate(120 110)">${glyphSvg(c, { color: f.light, size: 16 })}</g><text x="14" y="140" font-size="13" font-family="Helvetica" fill="#333">${a}</text></g>`;
  svg += `<g transform="translate(${x} ${y + cell})"><rect width="${cell}" height="${cell}" fill="#0b0c0e"/><g transform="translate(14 14)">${tileSvg(c, { fill: c.theme.accentDark, ink: c.theme.accentInkDark, size: 96 })}</g><g transform="translate(120 14)">${glyphSvg(c, { color: f.dark, size: 80 })}</g><g transform="translate(120 110)">${glyphSvg(c, { color: f.dark, size: 16 })}</g></g>`;
});
const W = cell * 4, H = cell * 2 * 3;
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${svg}</svg>`;
writeFileSync(`${out}/marks.svg`, sheet);
writeFileSync(`${out}/marks.png`, new Resvg(sheet, { fitTo: { mode: 'width', value: W * 2 } }).render().asPng());
console.log('wrote', `${out}/marks.png`);
