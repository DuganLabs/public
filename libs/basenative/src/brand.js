// Brand system: one primary color per site -> the whole light + dark theme, with
// contrast enforced here instead of hand-picked per site. Pure functions only (no
// I/O), so the Worker, the build script and the tests share one implementation.
export const SURFACE_LIGHT = '#fbfbfa'; // page background, light
export const SURFACE_DARK = '#0b0c0e'; // page background, dark
export const CARD_LIGHT = '#ffffff';
export const CARD_DARK = '#131418';
export const TAB_LIGHT = '#ffffff'; // browser tab strip, light (favicon sits on it)
export const TAB_DARK = '#1f1f1f'; // browser tab strip, dark
export const INK_DARK = '#0c0c0e'; // near-black ink used on bright fills

const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function hexToRgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
export const rgbToHex = (rgb) => '#' + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

export function hexToHsl(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export function hslToHex([h, s, l]) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

// OKLab / OKLCH (Bjorn Ottosson). ensureOnTint steps OKLCH lightness only, so a brand keeps its hue.
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** #rrggbb -> [L (0..1), C, h (degrees, 0..360)] in OKLCH. */
export function hexToOklch(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(a, bb), ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360];
}

function oklchToLinear(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const inGamut = (rgb) => rgb.every((v) => v >= -1e-6 && v <= 1 + 1e-6);

/** [L, C, h] -> #rrggbb. Chroma is clamped (bisection, hue and lightness fixed) until the color fits sRGB. */
export function oklchToHex([L, C, h]) {
  const l = clamp(L, 0, 1);
  let c = C;
  if (!inGamut(oklchToLinear(l, c, h))) {
    let lo = 0;
    let hi = c;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear(l, mid, h))) lo = mid; else hi = mid;
    }
    c = lo;
  }
  return rgbToHex(oklchToLinear(l, c, h).map((v) => fromLinear(clamp(v, 0, 1)) * 255));
}

function luminance(hex) {
  const c = hexToRgb(hex).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Whichever of white / near-black reads better on `fill`. */
export const inkFor = (fill) => (contrast(fill, '#ffffff') >= contrast(fill, INK_DARK) ? '#ffffff' : INK_DARK);

/**
 * Move `hex` lighter or darker (same hue and saturation) until it reaches `min`:1
 * against every color in `against`. Returns `hex` unchanged when it already passes.
 */
export function ensureContrast(hex, against, min, direction) {
  const list = Array.isArray(against) ? against : [against];
  const ok = (h) => list.every((bg) => contrast(h, bg) >= min);
  if (ok(hex)) return hex;
  const [h, s, l] = hexToHsl(hex);
  for (let i = 1; i <= 100; i++) {
    const next = hslToHex([h, s, clamp(l + (direction === 'lighten' ? i : -i) * 0.01, 0, 1)]);
    if (ok(next)) return next;
  }
  return direction === 'lighten' ? '#ffffff' : '#000000';
}


/**
 * accent-strong must also read on its own soft tint (--accent-soft: the pill, chip and icon-tile background), not only on the bare surface.
 * Steps OKLCH lightness only (hue and chroma fixed, chroma clamped to sRGB), so the brand hue stays within the +-5 deg gate (basenative F6/F11/F12).
 * Returns `hex` unchanged when it already passes.
 */
export function ensureOnTint(hex, surfaces, alpha, direction) {
  const soft = (h, bg) => rgbToHex(hexToRgb(h).map((v, i) => alpha * v + (1 - alpha) * hexToRgb(bg)[i]));
  const ok = (h) => surfaces.every((bg) => contrast(h, bg) >= 4.5 && contrast(h, soft(h, bg)) >= 4.5);
  if (ok(hex)) return hex;
  const [l, c, h] = hexToOklch(hex);
  const sign = direction === 'lighten' ? 1 : -1;
  for (let i = 1; i <= 400; i++) {
    const nl = l + sign * i * 0.0025;
    if (nl < 0 || nl > 1) break;
    const next = oklchToHex([nl, c, h]);
    if (ok(next)) return next;
  }
  return direction === 'lighten' ? '#ffffff' : '#000000';
}

/**
 * Full theme from a brand primary (and an optional secondary used as the dark-mode
 * accent). Light: accent fills buttons and tiles with accentInk on top; accentStrong
 * is the text/focus/outline color on light surfaces. Dark: the same three roles.
 */
export function deriveTheme(primary, secondary) {
  const accent = primary.toLowerCase();
  const accentInk = inkFor(accent);
  const accentStrong = ensureOnTint(accent, [SURFACE_LIGHT, CARD_LIGHT], 0.1, 'darken');
  const darkBase = secondary && contrast(secondary, SURFACE_DARK) >= 4.5 ? secondary : accent;
  const accentDark = ensureOnTint(darkBase.toLowerCase(), [SURFACE_DARK, CARD_DARK], 0.16, 'lighten');
  return {
    accent,
    accentInk,
    accentStrong,
    accentDark,
    accentInkDark: inkFor(accentDark),
    accentStrongDark: accentDark,
  };
}

/** Marks sit on browser chrome with no tile behind them: >= 3:1 (WCAG 1.4.11) on both tab strips. */
export function faviconColors(theme) {
  return {
    light: ensureContrast(theme.accent, TAB_LIGHT, 3, 'darken'),
    dark: ensureContrast(theme.accentDark ?? theme.accent, TAB_DARK, 3, 'lighten'),
  };
}

/** Browser chrome tint: the brand fill in light, the brand over the dark surface in dark. */
export function themeColors(theme) {
  const [r, g, b] = hexToRgb(theme.accentDark ?? theme.accent);
  const [br, bg, bb] = hexToRgb(SURFACE_DARK);
  const mix = (a, bgc) => 0.16 * a + 0.84 * bgc;
  return { light: theme.accent, dark: rgbToHex([mix(r, br), mix(g, bg), mix(b, bb)]) };
}

export const isHex = (v) => typeof v === 'string' && HEX.test(v);

/** content with `theme` resolved from `brand.primary` (explicit `theme` keys still win). */
export function withBrand(c) {
  if (!c.brand?.primary) return c;
  return { ...c, theme: { ...deriveTheme(c.brand.primary, c.brand.secondary), ...(c.theme ?? {}) } };
}

export function validateBrand(brand, name = 'brand') {
  const errors = [];
  const need = (cond, msg) => { if (!cond) errors.push(msg); };
  need(brand && typeof brand === 'object', `${name} must be an object`);
  if (errors.length) return errors;
  need(isHex(brand.primary), `${name}.primary: #rrggbb`);
  need(brand.secondary === undefined || isHex(brand.secondary), `${name}.secondary: #rrggbb`);
  need(typeof brand.mark === 'string' && /^[a-z0-9-]{2,24}$/.test(brand.mark), `${name}.mark: logo mark key`);
  need(typeof brand.description === 'string' && brand.description.length >= 20 && brand.description.length <= 160, `${name}.description: 20-160 chars`);
  need(brand.og === undefined || (brand.og && typeof brand.og === 'object' && (brand.og.title === undefined || (typeof brand.og.title === 'string' && brand.og.title.length <= 80))), `${name}.og.title: <= 80 chars`);
  if (brand.attribution !== undefined) {
    const a = brand.attribution;
    need(a && typeof a.text === 'string' && a.text.length > 0 && a.text.length <= 80, `${name}.attribution.text: 1-80 chars`);
    const links = a?.links ?? {};
    need(typeof links === 'object' && !Array.isArray(links), `${name}.attribution.links: { "Label": "https://..." }`);
    for (const [label, url] of Object.entries(typeof links === 'object' ? links : {})) {
      need(typeof a.text === 'string' && a.text.includes(label), `${name}.attribution.links: "${label}" must appear in text`);
      need(typeof url === 'string' && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s]*)?$/i.test(url), `${name}.attribution.links["${label}"]: https URL`);
    }
  }
  if (isHex(brand.primary)) {
    const t = deriveTheme(brand.primary, isHex(brand.secondary) ? brand.secondary : undefined);
    const f = faviconColors(t);
    need(contrast(t.accent, t.accentInk) >= 4.5, `${name}: ink on primary < 4.5:1`);
    need(contrast(t.accentStrong, SURFACE_LIGHT) >= 4.5, `${name}: derived text color on light < 4.5:1`);
    need(contrast(t.accentDark, SURFACE_DARK) >= 4.5, `${name}: derived text color on dark < 4.5:1`);
    need(contrast(f.light, TAB_LIGHT) >= 3 && contrast(f.dark, TAB_DARK) >= 3, `${name}: favicon mark < 3:1 on a tab strip`);
  }
  return errors;
}
