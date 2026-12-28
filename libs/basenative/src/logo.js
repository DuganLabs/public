// Logo artwork composers. A mark is one artwork on a 64 grid (src/marks/<key>.js) drawn in
// currentColor; this file turns it into the three things the sites need:
//   tile    rounded square in the brand fill with the mark in ink (nav, login, apple-touch-icon)
//   glyph   the mark alone on transparent (favicon, logo lockup)
// A mark may also carry `small`: a simplified glyph on a 16 grid for 16-24 px (favicons, tabs).
// Header marks, lockups and the apple-touch-icon keep the full mark. All text-free, so output never depends on a font.
import { marks } from './marks/index.js';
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

/** Inline tile for page chrome; colors come from the page's CSS variables via classes. */
export function inlineMark(c) {
  return `<svg class="mk" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect class="mk-t" width="64" height="64" rx="16"/><g class="mk-g" transform="translate(6.4 6.4) scale(.8)" ${GROUP}>${body(c)}</g></svg>`;
}

export const FAVICON_LIGHT = '#000000';
export const FAVICON_DARK = '#ffffff';

/** Favicon: mark only, transparent, black in light and white in dark. No brand color. Uses the small glyph when the mark has one. */
export function faviconSvg(c) {
  return `<svg ${NS} viewBox="0 0 64 64"><style>.g{color:${FAVICON_LIGHT}}@media(prefers-color-scheme:dark){.g{color:${FAVICON_DARK}}}</style>${markGroup(c, true, { before: 'class="g" ' })}</svg>`;
}
