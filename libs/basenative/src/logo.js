// Logo artwork composers. A mark is one artwork on a 64 grid (src/marks/<key>.js) drawn in
// currentColor; this file turns it into the three things the sites need:
//   tile    rounded square in the brand fill with the mark in ink (nav, login, apple-touch-icon)
//   glyph   the mark alone on transparent (favicon, logo lockup)
// A mark may also carry `small`: a simplified glyph on a 16 grid for 16-24 px (favicons, tabs).
// Header marks, lockups and the apple-touch-icon keep the full mark. All text-free, so output never depends on a font.
import { marks } from './marks/index.js';
import { deriveTheme, isHex } from './brand.js';
const GROUP = 'fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"';
const NS = 'xmlns="http://www.w3.org/2000/svg"';

export const hasMark = (c) => !!(c.brand?.mark && Object.hasOwn(marks, c.brand.mark));
const body = (c) => marks[c.brand.mark].body;

/** Small-size glyph: simplified, pixel-snapped on a 16 grid (1 unit = 1 px at 16 px), for 16-24 px. */
export const SMALL_GRID = 16;
export const hasSmallMark = (c) => hasMark(c) && !!marks[c.brand.mark].small;
const SMALL_SCALE = 64 / SMALL_GRID;
const SMALL_GROUP = `fill="currentColor" stroke="none" transform="scale(${SMALL_SCALE})"`;

/** The group that draws the mark: the small glyph when asked for and available, else the full mark. */
const markGroup = (c, small, { before = '', after = '' } = {}) => (small && hasSmallMark(c)
  ? `<g ${before}${SMALL_GROUP}${after}>${marks[c.brand.mark].small}</g>`
  : `<g ${before}${GROUP}${after}>${body(c)}</g>`);

/** Mark alone, transparent, in one color. `size` omitted -> scales to its container. `small` -> the 16-24 px glyph when the mark has one. */
export function glyphSvg(c, { color = 'currentColor', size, small = false } = {}) {
  const dim = size ? ` width="${size}" height="${size}"` : '';
  return `<svg ${NS} viewBox="0 0 64 64"${dim} role="img" aria-label="${c.name} logo">${markGroup(c, small, { after: ` color="${color}"` })}</svg>`;
}

/** Brand tile with the mark knocked out in ink. */
export function tileSvg(c, { fill, ink, size, radius = 16 } = {}) {
  const dim = size ? ` width="${size}" height="${size}"` : '';
  return `<svg ${NS} viewBox="0 0 64 64"${dim}><rect width="64" height="64" rx="${radius}" fill="${fill}"/><g transform="translate(6.4 6.4) scale(.8)" ${GROUP} color="${ink}">${body(c)}</g></svg>`;
}

/** The BaseNative monogram tile retains its brand colors in either scheme. */
export function basenativeTileColors(c) {
  const brand = c.brand;
  return brand?.mark === 'basenative' && isHex(brand.primary) && isHex(brand.secondary)
    ? { fill: brand.primary, ink: brand.secondary }
    : null;
}

/** Inline tile for page chrome. Other marks follow the page's theme colors. */
export function inlineMark(c) {
  const colors = basenativeTileColors(c);
  if (colors) {
    return tileSvg(c, colors).replace('<svg ', '<svg class="mk" aria-hidden="true" focusable="false" ');
  }
  return `<svg class="mk" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect class="mk-t" width="64" height="64" rx="16"/><g class="mk-g" transform="translate(6.4 6.4) scale(.8)" ${GROUP}>${body(c)}</g></svg>`;
}

export const FAVICON_LIGHT = '#000000';
export const FAVICON_DARK = '#ffffff';

// Use new paths for both candidates. Changing only the query would still
// hit the legacy wildcard Worker's /favicon.svg and /favicon.ico handlers.
export const GREENPUT_FAVICON_PATH = '/favicon-gp-v1.svg';
export const GREENPUT_ICO_PATH = '/favicon-gp-v1.ico';
export const GREENPUT_ICON_LINKS = `<link rel="icon" href="${GREENPUT_ICO_PATH}" type="image/x-icon">
<link rel="icon" href="${GREENPUT_FAVICON_PATH}" type="image/svg+xml" sizes="any">`;

export function greenputIconPath(path) {
  if (path === GREENPUT_FAVICON_PATH) return '/favicon.svg';
  if (path === GREENPUT_ICO_PATH) return '/favicon.ico';
  return path;
}

/** The default is a transparent monochrome glyph. Use the small path at tab scale. */
export function faviconSvg(c) {
  const colors = basenativeTileColors(c);
  if (colors) {
    const { fill, ink } = colors;
    return `<svg ${NS} viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="14" fill="${fill}" stroke="${ink}" stroke-width="4"/><g transform="translate(4 4) scale(.875)" color="${ink}">${markGroup(c, true)}</g></svg>`;
  }
  if (c.brand?.mark === 'greenput' && isHex(c.brand.primary) && isHex(c.brand.secondary)) {
    // A custom tab strip can be light even when the document prefers dark.
    // Keep the mint tile, its dark edge and the GP ink together in either mode.
    const { accent, accentDark, accentInkDark } = deriveTheme(c.brand.primary, c.brand.secondary);
    return `<svg ${NS} viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="14" fill="${accentDark}" stroke="${accent}" stroke-width="4"/><g transform="translate(4 4) scale(.875)" color="${accentInkDark}">${markGroup(c, true)}</g></svg>`;
  }
  return `<svg ${NS} viewBox="0 0 64 64"><style>.g{color:${FAVICON_LIGHT}}@media(prefers-color-scheme:dark){.g{color:${FAVICON_DARK}}}</style>${markGroup(c, true, { before: 'class="g" ' })}</svg>`;
}
