/**
 * WCAG 2.x relative-luminance and contrast maths, plus a resolver that walks
 * `var()` chains through a block of CSS custom-property declarations.
 *
 * Supports 6-digit hex (`#rrggbb`), 3-digit hex (`#rgb`), CSS Color 4
 * `rgb(r g b)` / `rgb(r g b / a)`, and legacy `rgba(r, g, b, a)` composited
 * over an opaque background hex.
 */

/** Body text, WCAG 2.2 SC 1.4.3 Contrast (Minimum). */
export const AA_TEXT = 4.5;

/** Large text (>=24px, or >=18.66px bold), same SC. */
export const AA_LARGE = 3;

/** SC 1.4.11 Non-text Contrast — control boundaries, focus indicators, icons. */
export const AA_NONTEXT = 3;

const PROP_NAME = /^--[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const VAR_CALL = /^var\(([^)]*)\)$/i;
const HEX_6 = /^#[0-9a-f]{6}$/i;
const HEX_3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const RGB_SPACE = /^rgb\(\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s*\/\s*([\d.]+%?))?\s*\)$/i;
const RGB_COMMA = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([\d.]+%?))?\s*\)$/i;

/**
 * Normalise `#rgb` or `#rrggbb` to uppercase `#RRGGBB`, or return null.
 * @param {string} raw
 * @returns {string | null}
 */
function parseHex(raw) {
  if (HEX_6.test(raw)) return raw.toUpperCase();
  const short = HEX_3.exec(raw);
  if (short) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toUpperCase();
  }
  return null;
}

/** @param {string} hex */
function hexToRgb(hex) {
  const norm = parseHex(hex);
  if (!norm) throw new Error(`Expected #rgb or #rrggbb, got "${hex}"`);
  const n = Number.parseInt(norm.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** @param {number} r @param {number} g @param {number} b */
function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Parse a colour literal (`#rgb`, `#rrggbb`, `rgb(r g b / a)`, `rgba(r, g, b, a)`),
 * compositing translucent colours over `overBg` (`#rgb` or `#rrggbb`) when alpha < 1.
 *
 * @param {string} raw
 * @param {string} [overBg]
 * @returns {string | null} uppercase `#RRGGBB`, or null if not a supported colour literal
 */
export function parseCssColor(raw, overBg) {
  const s = raw.trim();
  const hex = parseHex(s);
  if (hex) return hex;

  const m = RGB_SPACE.exec(s) || RGB_COMMA.exec(s);
  if (!m) return null;
  const r = Number(m[1]);
  const g = Number(m[2]);
  const b = Number(m[3]);
  if (r > 255 || g > 255 || b > 255) return null;

  let alpha = 1;
  if (m[4] !== undefined) {
    alpha = m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) return null;
  }

  if (alpha >= 1) return rgbToHex(r, g, b);
  if (!overBg) {
    throw new Error(`Translucent colour "${s}" requires a background colour to composite`);
  }
  const [br, bg, bb] = hexToRgb(overBg);
  return rgbToHex(r * alpha + br * (1 - alpha), g * alpha + bg * (1 - alpha), b * alpha + bb * (1 - alpha));
}

/**
 * Extracts `--name: value` declarations from a CSS text block.
 *
 * @param {string} css
 * @returns {Map<string, string>}
 */
export function parseCustomProperties(css) {
  const out = new Map();
  for (const chunk of css.split(/[;{}]/)) {
    const colon = chunk.indexOf(':');
    if (colon === -1) continue;
    const head = chunk.slice(0, colon);
    const start = head.lastIndexOf('--');
    if (start === -1) continue;
    const name = head.slice(start).trim();
    const value = chunk.slice(colon + 1).trim();
    if (PROP_NAME.test(name) && value !== '') out.set(name, value);
  }
  return out;
}

/**
 * Follows `var(--a)` chains until a colour literal (`#rrggbb`, `#rgb`, or
 * `rgb(...)` / `rgba(...)` composited over `overBg`) is reached.
 *
 * @param {string} name
 * @param {Map<string, string>} props
 * @param {ReadonlySet<string>} [seen]
 * @param {string} [overBg]
 * @returns {string} an uppercase `#RRGGBB`
 */
export function resolveColor(name, props, seen = new Set(), overBg = undefined) {
  if (seen.has(name)) {
    throw new Error(`Cyclic custom property reference at ${name}`);
  }
  const raw = props.get(name);
  if (raw === undefined) {
    throw new Error(`Unknown custom property ${name}`);
  }
  const varMatch = VAR_CALL.exec(raw);
  if (varMatch) {
    const inner = varMatch[1];
    const comma = inner.indexOf(',');
    const alias = (comma === -1 ? inner : inner.slice(0, comma)).trim();
    const fallback = comma === -1 ? undefined : inner.slice(comma + 1).trim();
    if (!PROP_NAME.test(alias)) {
      throw new Error(`${name} is not a plain hex colour (got "${raw}")`);
    }
    if (props.has(alias)) {
      return resolveColor(alias, props, new Set([...seen, name]), overBg);
    }
    if (fallback !== undefined) {
      const parsedFb = parseCssColor(fallback, overBg);
      if (parsedFb) return parsedFb;
    }
    throw new Error(`Unknown custom property ${alias} (referenced by ${name})`);
  }
  const parsed = parseCssColor(raw, overBg);
  if (!parsed) {
    throw new Error(`${name} is not a plain hex colour (got "${raw}")`);
  }
  return parsed;
}

/**
 * The sRGB transfer function, per WCAG 2.x relative luminance.
 *
 * @param {number} value 0-255
 * @returns {number}
 */
function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * WCAG relative luminance of a `#rrggbb` or `#rgb` colour.
 *
 * @param {string} hex
 * @returns {number} 0 (black) to 1 (white)
 */
export function relativeLuminance(hex) {
  const norm = parseHex(hex);
  if (!norm) {
    throw new Error(`relativeLuminance expects #rrggbb or #rgb, got "${hex}"`);
  }
  const [r, g, b] = hexToRgb(norm);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/**
 * WCAG contrast ratio between two colours (`#rrggbb`, `#rgb`, or opaque `rgb(...)`;
 * translucent foreground `rgb(r g b / a)` is composited over `background`), 1 to 21.
 *
 * @param {string} foreground
 * @param {string} background
 * @returns {number}
 */
export function contrastRatio(foreground, background) {
  const bgHex = parseCssColor(background);
  if (!bgHex) {
    throw new Error(`contrastRatio expects a valid background colour, got "${background}"`);
  }
  const fgHex = parseCssColor(foreground, bgHex);
  if (!fgHex) {
    throw new Error(`contrastRatio expects a valid foreground colour, got "${foreground}"`);
  }
  const a = relativeLuminance(fgHex);
  const b = relativeLuminance(bgHex);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}
