// Brand asset generator (dev-time; output is committed under apps/<d>/brand/).
// Wordmark and OG text are converted to outlines with opentype.js from Inter (OFL,
// @fontsource/inter), so every SVG here is font-independent and byte-deterministic.
// PNGs are rasterised with resvg. CI does not rasterise: libs/greenput/test/brand.test.mjs
// recomputes the SVG sources and compares their hashes with the committed ones.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import opentype from 'opentype.js';
import { Resvg } from '@resvg/resvg-js';
import { withBrand, faviconColors, themeColors, SURFACE_DARK } from '../../libs/basenative/src/brand.js';
import { basenativeTileColors, glyphSvg, tileSvg, faviconSvg, hasSmallMark } from '../../libs/basenative/src/logo.js';

const require = createRequire(import.meta.url);
const fontDir = require.resolve('@fontsource/inter/package.json').replace(/package\.json$/, 'files/');
const load = (w) => {
  const b = readFileSync(fontDir + `inter-latin-${w}-normal.woff`);
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const SEMI = load(600);
const BOLD = load(700);

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);

/** Lay out text glyph by glyph (kerning, no GSUB: opentype.js cannot run Inter's contextual lookups). */
function layout(font, text, x, y, size) {
  const scale = size / font.unitsPerEm;
  let cx = x;
  let prev = null;
  const d = [];
  for (const ch of text) {
    const g = font.charToGlyph(ch);
    if (prev) cx += font.getKerningValue(prev, g) * scale;
    d.push(g.getPath(cx, y, size).toPathData(2));
    cx += g.advanceWidth * scale;
    prev = g;
  }
  return { d: d.join(''), width: cx - x };
}
const textPath = layout;
const advance = (font, text, size) => layout(font, text, 0, 0, size).width;

// duganlabs/T13 (F11): a word wider than the line (no break opportunity) is split so it never runs past maxWidth.
function splitLong(font, word, size, maxWidth) {
  if (advance(font, word, size) <= maxWidth) return [word];
  const parts = [];
  let cur = '';
  for (const ch of word) {
    if (cur && advance(font, cur + ch, size) > maxWidth) { parts.push(cur); cur = ch; }
    else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}

/** Trim text until text + ellipsis fits maxWidth. */
function ellipsize(font, text, size, maxWidth) {
  let last = text;
  while (last.length > 1 && advance(font, last + '…', size) > maxWidth) last = last.slice(0, -1);
  return last.replace(/[\s,.;:]+$/, '') + '…';
}

export function wrap(font, text, size, maxWidth, maxLines) {
  const words = text.split(/\s+/).filter(Boolean).flatMap((w) => splitLong(font, w, size, maxWidth));
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (advance(font, next, size) <= maxWidth || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  // More lines than fit, or a single line that still overflows: end with an ellipsis, never clip.
  if (lines.length > maxLines || (lines.length === 1 && advance(font, lines[0], size) > maxWidth)) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = ellipsize(font, kept[maxLines - 1], size, maxWidth);
    return kept;
  }
  return lines;
}

/** 1200x630 branded OG card: dark surface, brand glow, tile mark + wordmark, title, description, domain. */
export function ogSvg(c, { title, description }) {
  const t = c.theme;
  const W = 1200;
  const H = 630;
  const left = 88;
  const maxW = 1024;
  let size = 76;
  let lines = wrap(BOLD, title, size, maxW, 3);
  while (lines.length > 2 && size > 56) { size -= 4; lines = wrap(BOLD, title, size, maxW, 3); }
  const lh = Math.round(size * 1.14);
  const titleY = 268;
  const titlePaths = lines.map((ln, i) => `<path d="${textPath(BOLD, ln, left, titleY + i * lh, size).d}" fill="#f3f4f6"/>`).join('');
  const descLines = wrap(SEMI, description, 30, maxW, 2);
  const descY = titleY + (lines.length - 1) * lh + 72;
  const descPaths = descLines.map((ln, i) => `<path d="${textPath(SEMI, ln, left, descY + i * 42, 30).d}" fill="#a3a7b0"/>`).join('');
  const word = textPath(SEMI, c.name, left + 88, 125, 38);
  const dom = textPath(SEMI, c.domain, left, 566, 26);
  const tile = basenativeTileColors(c) ?? { fill: t.accentDark, ink: t.accentInkDark };
  const mark = tileSvg(c, { ...tile, size: 64 }).replace('<svg ', `<svg x="${left}" y="76" `);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><radialGradient id="a" cx="14%" cy="12%" r="70%"><stop offset="0" stop-color="${t.accentDark}" stop-opacity=".26"/><stop offset="1" stop-color="${t.accentDark}" stop-opacity="0"/></radialGradient><radialGradient id="b" cx="100%" cy="100%" r="55%"><stop offset="0" stop-color="${t.accentDark}" stop-opacity=".13"/><stop offset="1" stop-color="${t.accentDark}" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="${SURFACE_DARK}"/><rect width="${W}" height="${H}" fill="url(#a)"/><rect width="${W}" height="${H}" fill="url(#b)"/><rect width="10" height="${H}" fill="${t.accentDark}"/>${mark}<path d="${word.d}" fill="#f3f4f6"/>${titlePaths}${descPaths}<path d="${dom.d}" fill="#9499a3"/></svg>`;
}

/** Horizontal lockup: mark + wordmark outlines, for light or dark surfaces. */
export function lockupSvg(c, mode) {
  const f = faviconColors(c.theme);
  const color = mode === 'dark' ? f.dark : f.light;
  const ink = mode === 'dark' ? '#f3f4f6' : '#0b0c0e';
  const size = 44;
  const word = textPath(SEMI, c.name, 84, 52, size);
  const w = Math.ceil(84 + word.width + 8);
  const tile = basenativeTileColors(c);
  const mark = (tile ? tileSvg(c, { ...tile, size: 64 }) : glyphSvg(c, { color, size: 64 })).replace(' role="img" aria-label="' + c.name + ' logo"', '').replace('<svg ', '<svg x="0" y="0" ');
  const bg = mode === 'dark' ? `<rect width="${w}" height="72" fill="${SURFACE_DARK}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="72" viewBox="0 0 ${w} 72" role="img" aria-label="${esc(c.name)} logo (draft)">${bg}<g transform="translate(4 4)">${mark}</g><path d="${word.d}" fill="${ink}"/></svg>`;
}

// F10 / duganlabs T12: /favicon.ico is the fallback for browsers that pick the ICO (Chrome does,
// light and dark) or ignore media on rel=icon. A black mark is invisible on a dark tab strip, so the
// ICO uses a mid-contrast neutral gray: #7e7e7e is the gray whose WCAG contrast is equal on the
// light tab strip #ffffff (4.06:1) and the dark tab strip #1f1f1f (4.06:1). GreenPut instead carries its own contrasting tile.
export const FAVICON_ICO_NEUTRAL = '#7e7e7e';

export const png = (svg, width) => new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: false } }).render().asPng();

/** ICO container holding PNG entries (32 and 48 px). */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i;
    head[o] = size; head[o + 1] = size;
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8); head.writeUInt32LE(off, o + 12);
    off += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

export function pagesFor(c) {
  return {
    home: { title: c.brand.og?.title ?? (c.todo ? c.domain : c.headline), description: c.brand.description },
    privacy: { title: 'Privacy', description: `How ${c.name} handles your data.` },
    // duganlabs/T13 (F11): /terms (served on sites with a legalName) gets its own card.
    terms: { title: 'Terms', description: `Terms of service for ${c.name}.` },
  };
}

/** Everything generated for one site. `svg` entries are the hash sources. */
export function buildSite(raw) {
  const c = withBrand(raw);
  const svg = {};
  for (const [key, p] of Object.entries(pagesFor(c))) svg[`og-${key}`] = ogSvg(c, p);
  const basenative = basenativeTileColors(c);
  const touchColors = basenative ?? { fill: c.theme.accent, ink: c.theme.accentInk };
  svg['apple-touch-icon'] = tileSvg(c, { ...touchColors, size: 180, radius: 0 });
  svg.favicon = faviconSvg(c);
  const fixedTile = c.brand.mark === 'greenput' || basenative !== null;
  if (basenative) svg['logo-basenative'] = tileSvg(c, { ...basenative, size: 64 });
  svg['favicon-light'] = fixedTile ? svg.favicon : glyphSvg(c, { color: '#000000', size: 32, small: true }).replace(/ role="img" aria-label="[^"]*"/, '');
  svg['favicon-dark'] = fixedTile ? svg.favicon : glyphSvg(c, { color: '#ffffff', size: 32, small: true }).replace(/ role="img" aria-label="[^"]*"/, '');
  svg['logo-light'] = lockupSvg(c, 'light');
  svg['logo-dark'] = lockupSvg(c, 'dark');
  const files = {
    'og-home.png': png(svg['og-home'], 1200),
    'og-privacy.png': png(svg['og-privacy'], 1200),
    'og-terms.png': png(svg['og-terms'], 1200),
    'apple-touch-icon.png': png(svg['apple-touch-icon'], 180),
    'favicon-light.png': png(svg['favicon-light'], 32),
    'favicon-dark.png': png(svg['favicon-dark'], 32),
    // ICO: 32 and 48 px; marks with a small glyph add a 16 px entry (pixel-snapped) for 16 px tabs.
    'favicon.ico': ico((hasSmallMark(c) ? [16, 32, 48] : [32, 48]).map((size) => ({ size, data: png(fixedTile ? svg.favicon : glyphSvg(c, { color: FAVICON_ICO_NEUTRAL, size, small: true }), size) }))),
    'logo-light.svg': svg['logo-light'],
    'logo-dark.svg': svg['logo-dark'],
    'favicon.svg': svg.favicon,
    ...(basenative ? { 'logo-basenative.svg': svg['logo-basenative'] } : {}),
  };
  return { c, svg, files, hashes: Object.fromEntries(Object.entries(svg).map(([k, v]) => [k, sha(v)])) };
}

export const generatedModule = (files, hashes) => `// GENERATED by tools/brand/build.mjs (pnpm brand:build). Do not edit.
// base64 PNG/ICO bytes served by the site Worker; hashes are of the SVG sources (checked in CI).
export default ${JSON.stringify({
    og: { home: files['og-home.png'].toString('base64'), privacy: files['og-privacy.png'].toString('base64'), terms: files['og-terms.png'].toString('base64') },
    appleTouchIcon: files['apple-touch-icon.png'].toString('base64'),
    faviconIco: files['favicon.ico'].toString('base64'),
    faviconLight: files['favicon-light.png'].toString('base64'),
    faviconDark: files['favicon-dark.png'].toString('base64'),
    hashes,
  }, null, 2)};
`;
