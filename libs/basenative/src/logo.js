// Logo artwork composers. A mark is one artwork on a 64 grid (src/marks/<key>.js) drawn in
// currentColor; this file turns it into the three things the sites need:
//   tile    rounded square in the brand fill with the mark in ink (nav, login, apple-touch-icon)
//   glyph   the mark alone on transparent (favicon, logo lockup)
// A mark may also carry `small`: a simplified glyph on a 16 grid for 16-24 px (favicons, tabs).
// Header marks, lockups and the apple-touch-icon keep the full mark. All text-free, so output never depends on a font.
import { marks } from './marks/index.js';
import { contrast, deriveTheme, isHex, TAB_DARK, TAB_LIGHT } from './brand.js';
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

export const BRAND_FAVICON_ALIASES = Object.freeze({
  '/favicon-brand-v2.svg': '/favicon.svg',
  '/favicon-brand-v2.png': '/favicon-light.png',
  '/favicon-brand-v2.ico': '/favicon.ico',
  '/apple-touch-brand-v2.png': '/apple-touch-icon.png',
});

export const COMING_SOON_FAVICON = Object.freeze({
  svg: '/favicon-coming-soon-v1.svg',
  png: '/favicon-coming-soon-v1.png',
  ico: '/favicon-coming-soon-v1.ico',
});

// Only the BaseNative SVGs can have old CDN bytes under the preceding URLs.
export const BASENATIVE_FAVICON = Object.freeze({
  brand: '/favicon-brand-v3.svg',
  lock: '/favicon-coming-soon-v2.svg',
});

const LOCK_PATH = '<path fill-rule="evenodd" d="M5 7V5a3 3 0 0 1 6 0v2h1a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zm2 0h2V5a1 1 0 0 0-2 0z"/>';
const LOCK = `<g ${SMALL_GROUP}>${LOCK_PATH}</g>`;

function faviconTile(c, { fill, ink, ring }, lock) {
  const mark = lock ? LOCK : markGroup(c, c.brand.mark !== 'hipowerinc');
  return `<svg ${NS} viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="14" fill="${fill}" stroke="${ring}" stroke-width="4"/><g transform="translate(4 4) scale(.875)" color="${ink}">${mark}</g></svg>`;
}

/** A branded tab tile, with the alternate lock only on a coming-soon page. */
export function faviconSvg(c, { comingSoon = false } = {}) {
  if (hasMark(c) && isHex(c.brand.primary)) {
    const fixed = basenativeTileColors(c);
    const theme = c.theme ?? deriveTheme(c.brand.primary, c.brand.secondary);
    if (fixed) return faviconTile(c, { ...fixed, ring: fixed.ink }, comingSoon);
    if (c.brand.mark === 'greenput' && isHex(c.brand.secondary)) {
      return faviconTile(c, { fill: theme.accentDark, ink: theme.accentInkDark, ring: theme.accent }, comingSoon);
    }
    const { accent: fill, accentInk: ink } = theme;
    // The tile or its edge must stay visible on either browser tab strip.
    const ring = contrast(fill, TAB_LIGHT) < 3 ? theme.accentStrong
      : contrast(fill, TAB_DARK) < 3 ? theme.accentStrongDark : ink;
    return faviconTile(c, { fill, ink, ring }, comingSoon);
  }
  return `<svg ${NS} viewBox="0 0 64 64"><style>.g{color:${FAVICON_LIGHT}}@media(prefers-color-scheme:dark){.g{color:${FAVICON_DARK}}}</style>${markGroup(c, true, { before: 'class="g" ' })}</svg>`;
}
