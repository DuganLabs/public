// Logo artwork composers. A mark is one artwork on a 64 grid (src/marks/<key>.js) drawn in
// currentColor; this file turns it into the three things the sites need:
//   tile    rounded square in the brand fill with the mark in ink (nav, login, apple-touch-icon)
//   glyph   the mark alone on transparent (favicon, logo lockup)
// All text-free, so output never depends on a font.
import { marks } from './marks/index.js';
const GROUP = 'fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"';
const NS = 'xmlns="http://www.w3.org/2000/svg"';

export const hasMark = (c) => !!(c.brand?.mark && marks[c.brand.mark]);
const body = (c) => marks[c.brand.mark].body;

/** Mark alone, transparent, in one color. `size` omitted -> scales to its container. */
export function glyphSvg(c, { color = 'currentColor', size } = {}) {
  const dim = size ? ` width="${size}" height="${size}"` : '';
  return `<svg ${NS} viewBox="0 0 64 64"${dim} role="img" aria-label="${c.name} logo"><g ${GROUP} color="${color}">${body(c)}</g></svg>`;
}

/** Brand tile with the mark knocked out in ink. */
export function tileSvg(c, { fill, ink, size, radius = 16 } = {}) {
  const dim = size ? ` width="${size}" height="${size}"` : '';
  return `<svg ${NS} viewBox="0 0 64 64"${dim}><rect width="64" height="64" rx="${radius}" fill="${fill}"/><g transform="translate(12.16 12.16) scale(.62)" ${GROUP} color="${ink}">${body(c)}</g></svg>`;
}

/** Inline tile for page chrome; colors come from the page's CSS variables via classes. */
export function inlineMark(c) {
  return `<svg class="mk" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect class="mk-t" width="64" height="64" rx="16"/><g class="mk-g" transform="translate(12.16 12.16) scale(.62)" ${GROUP}>${body(c)}</g></svg>`;
}

export const FAVICON_LIGHT = '#000000';
export const FAVICON_DARK = '#ffffff';

/** Favicon: mark only, transparent, black in light and white in dark. No brand color. */
export function faviconSvg(c) {
  return `<svg ${NS} viewBox="0 0 64 64"><style>.g{color:${FAVICON_LIGHT}}@media(prefers-color-scheme:dark){.g{color:${FAVICON_DARK}}}</style><g class="g" ${GROUP}>${body(c)}</g></svg>`;
}
