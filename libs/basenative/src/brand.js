import { brandTypeTokens } from './identity.js';
import { PAGE_LIGHT_GUARD, PAGE_DARK_ROOT } from './appearance.js';
import { contrastRatio } from '@basenative/theme/contrast';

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

export function contrast(a, b) {
  return contrastRatio(a, b);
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


// CIEDE2000 between two #rrggbb colours (sRGB, D65). Used by ensureFill to keep a moved fill inside the F6 fidelity gate.
function labOf(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => toLinear(v / 255));
  const xyz = [0.4124564 * r + 0.3575761 * g + 0.1804375 * b, 0.2126729 * r + 0.7151522 * g + 0.072175 * b, 0.0193339 * r + 0.119192 * g + 0.9503041 * b];
  const [fx, fy, fz] = [xyz[0] / 0.95047, xyz[1], xyz[2] / 1.08883].map((t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116));
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
export function deltaE2000(x, y) {
  const [L1, a1, b1] = labOf(x);
  const [L2, a2, b2] = labOf(y);
  const rad = Math.PI / 180;
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1 = Math.hypot(a1p, b1);
  const C2 = Math.hypot(a2p, b2);
  const hp = (b, a) => (b === 0 && a === 0 ? 0 : ((Math.atan2(b, a) / rad) + 360) % 360);
  const h1 = hp(b1, a1p);
  const h2 = hp(b2, a2p);
  let dh = 0;
  if (C1 * C2 !== 0) { dh = h2 - h1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh * rad) / 2);
  const Lb = (L1 + L2) / 2;
  const Cbp = (C1 + C2) / 2;
  let hb = h1 + h2;
  if (C1 * C2 !== 0) hb = Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const Rt = -Math.sin(2 * 30 * Math.exp(-(((hb - 275) / 25) ** 2)) * rad) * 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
  const dl = (L2 - L1) / Sl;
  const dc = (C2 - C1) / (1 + 0.045 * Cbp);
  const dhh = dH / (1 + 0.015 * Cbp * T);
  return Math.sqrt(dl ** 2 + dc ** 2 + dhh ** 2 + Rt * dc * dhh);
}

/** WCAG 1.4.11: a filled primary control against the page. */
export const FILL_MIN = 3;
/** basenative F6 design AC 3: the largest DeltaE2000 a moved fill may sit from its Dec 5 sheet colour. */
export const FILL_MAX_DE = 10;

/**
 * A filled primary must reach FILL_MIN:1 against every page surface. Steps OKLCH lightness only (hue and chroma fixed, chroma
 * clamped to sRGB). When the 3:1 colour is within FILL_MAX_DE of the sheet colour it becomes the fill. When it is not (a bright
 * yellow would turn olive), the sheet fill stays and the 3:1 colour is returned as a 1px ring (F6 design AC 1 fallback).
 * Returns { fill, ring: null } when hex already passes.
 */
export function ensureFill(hex, surfaces, direction) {
  const ok = (h) => surfaces.every((bg) => contrast(h, bg) >= FILL_MIN);
  if (ok(hex)) return { fill: hex, ring: null };
  const [l, c, h] = hexToOklch(hex);
  const sign = direction === 'lighten' ? 1 : -1;
  let step = null;
  for (let i = 1; i <= 400 && step === null; i++) {
    const nl = l + sign * i * 0.0025;
    if (nl < 0 || nl > 1) break;
    const next = oklchToHex([nl, c, h]);
    if (ok(next)) step = next;
  }
  if (step === null) step = direction === 'lighten' ? '#ffffff' : '#000000';
  return deltaE2000(hex, step) <= FILL_MAX_DE ? { fill: step, ring: null } : { fill: hex, ring: step };
}

/**
 * Full theme from a brand primary (and an optional secondary used as the dark-mode
 * accent). Light: accent fills buttons and tiles with accentInk on top; accentStrong
 * is the text/focus/outline color on light surfaces. Dark: the same three roles.
 */
export function deriveTheme(primary, secondary, ring) {
  const accent = primary.toLowerCase();
  const light = ensureFill(accent, [SURFACE_LIGHT, CARD_LIGHT], 'darken');
  // T278216: a valid brand.ring override replaces the computed ring; omitted, the output is unchanged.
  const override = ringOverride(ring);
  // Ink must read on the fill and on the mark tile (--accent, the sheet colour); they differ only when the fill moved.
  const accentInk = [inkFor(accent), inkFor(light.fill)].find((k) => contrast(k, accent) >= 4.5 && contrast(k, light.fill) >= 4.5) ?? inkFor(light.fill);
  const accentStrong = ensureOnTint(accent, [SURFACE_LIGHT, CARD_LIGHT], 0.1, 'darken');
  const darkBase = secondary && contrast(secondary, SURFACE_DARK) >= 4.5 ? secondary : accent;
  const accentDark = ensureOnTint(darkBase.toLowerCase(), [SURFACE_DARK, CARD_DARK], 0.16, 'lighten');
  // Dark needs no fill step: accentDark already reaches 4.5:1 on the dark page, above the 3:1 fill floor.
  return {
    accent,
    accentFill: light.fill,
    ...(override ?? light.ring ? { accentRing: override ?? light.ring } : {}),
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
export const DISPLAY_NAME_LIMIT = 60;

/** basenative F6/F11/F12 hue gate: the largest OKLCH hue drift (degrees) a derived or override colour may sit from the brand primary. */
export const HUE_GATE = 5;

/** Smallest OKLCH hue angle between two #rrggbb colours, in degrees (0..180). */
export function hueDelta(a, b) {
  const d = Math.abs(hexToOklch(a)[2] - hexToOklch(b)[2]) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * basenative T278216: optional per-brand brand.ring (#rrggbb) replaces the computed light-mode ring.
 * Returns the lowercase override, or undefined when omitted or not #rrggbb (validateBrand rejects those).
 */
export const ringOverride = (ring) => (isHex(ring) ? ring.toLowerCase() : undefined);

/** content with `theme` resolved from `brand.primary` (explicit `theme` keys still win). */
export function withBrand(c) {
  if (!c.brand?.primary) return c;
  return { ...c, theme: { ...deriveTheme(c.brand.primary, c.brand.secondary, c.brand.ring), ...(c.theme ?? {}) } };
}

export function validateBrand(brand, name = 'brand') {
  const errors = [];
  const need = (cond, msg) => { if (!cond) errors.push(msg); };
  need(brand && typeof brand === 'object', `${name} must be an object`);
  if (errors.length) return errors;
  need(isHex(brand.primary), `${name}.primary: #rrggbb`);
  if (brand.displayName !== undefined) {
    need(typeof brand.displayName === 'string' && brand.displayName.trim() &&
      brand.displayName.length <= DISPLAY_NAME_LIMIT && !/[<>\p{Cc}\p{Bidi_Control}]/u.test(brand.displayName),
      `${name}.displayName must be a single line of plain text up to ${DISPLAY_NAME_LIMIT} characters`);
  }
  need(brand.secondary === undefined || isHex(brand.secondary), `${name}.secondary: #rrggbb`);
  if (brand.ring !== undefined) {
    // T278216: optional light-mode ring override. Hard errors so no invalid or unused ring ships.
    need(isHex(brand.ring), `${name}.ring: #rrggbb (6 hex digits with a leading #)`);
    if (isHex(brand.ring)) {
      const ring = brand.ring.toLowerCase();
      const onSurface = contrast(ring, SURFACE_LIGHT);
      const onCard = contrast(ring, CARD_LIGHT);
      need(onSurface >= FILL_MIN && onCard >= FILL_MIN, `${name}.ring (${ring}): ${onSurface.toFixed(2)}:1 on ${SURFACE_LIGHT}, ${onCard.toFixed(2)}:1 on ${CARD_LIGHT}; must be >= ${FILL_MIN}:1 on both`);
      if (isHex(brand.primary)) {
        const hue = hueDelta(brand.primary, ring);
        need(hue <= HUE_GATE, `${name}.ring (${ring}): OKLCH hue differs from ${name}.primary (${brand.primary}) by ${hue.toFixed(2)} deg; max +-${HUE_GATE} deg`);
        const fill = ensureFill(brand.primary.toLowerCase(), [SURFACE_LIGHT, CARD_LIGHT], 'darken');
        need(fill.ring !== null, `${name}.ring: redundant override; the ${name}.primary fill already passes ${FILL_MIN}:1 on the light page, so no ring is drawn`);
      }
    }
  }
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
    need(contrast(t.accentFill, SURFACE_LIGHT) >= FILL_MIN && contrast(t.accentFill, CARD_LIGHT) >= FILL_MIN || (t.accentRing && contrast(t.accentRing, SURFACE_LIGHT) >= FILL_MIN && contrast(t.accentRing, CARD_LIGHT) >= FILL_MIN), `${name}: filled primary < 3:1 on the light page and no 3:1 ring`);
    need(contrast(t.accentStrong, SURFACE_LIGHT) >= 4.5, `${name}: derived text color on light < 4.5:1`);
    need(contrast(t.accentDark, SURFACE_DARK) >= 4.5, `${name}: derived text color on dark < 4.5:1`);
    need(contrast(f.light, TAB_LIGHT) >= 3 && contrast(f.dark, TAB_DARK) >= 3, `${name}: favicon mark < 3:1 on a tab strip`);
  }
  return errors;
}

function hexToRgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Emit the canonical, deterministic brand token JSON object for a domain.
 * Validates `brand` first and throws if any rule fails.
 */
export function emitBrandTokens(brand, domain) {
  const errors = validateBrand(brand, domain);
  if (errors.length) {
    throw new Error(`Invalid brand config for ${domain}: ${errors.join('; ')}`);
  }
  const theme = deriveTheme(brand.primary, brand.secondary, brand.ring);
  return {
    domain,
    brand: {
      primary: brand.primary.toLowerCase(),
      secondary: brand.secondary ? brand.secondary.toLowerCase() : null,
      ring: brand.ring ? brand.ring.toLowerCase() : null,
      mark: brand.mark,
    },
    light: {
      tint: theme.accentFill,
      tintRing: theme.accentRing ?? 'transparent',
      textOnTint: theme.accentInk,
      tintStrong: theme.accentStrong,
      tintFill: hexToRgba(theme.accentStrong, 0.1),
      focusRing: theme.accentStrong,
      background: SURFACE_LIGHT,
      backgroundGrouped2: CARD_LIGHT,
      textLabel: '#0b0c0e',
      textLabel2: '#565a63',
      textLabel3: '#656972',
      borderSeparator: 'rgba(12, 14, 18, 0.1)',
      borderSeparatorOpaque: '#71757f',
      successStrong: '#11743f',
      warningStrong: '#9a5b00',
      dangerStrong: '#b4231b',
      infoStrong: '#1d4ed8',
      btnDisabledOpacity: theme.accentRing ? '1' : '0.6',
      btnDisabledMute: theme.accentRing ? '60%' : '100%',
    },
    dark: {
      tint: theme.accentDark,
      tintRing: 'transparent',
      textOnTint: theme.accentInkDark,
      tintStrong: theme.accentStrongDark,
      tintFill: hexToRgba(theme.accentDark, 0.16),
      focusRing: theme.accentStrongDark,
      background: SURFACE_DARK,
      backgroundGrouped2: CARD_DARK,
      textLabel: '#f3f4f6',
      textLabel2: '#a3a7b0',
      textLabel3: '#9499a3',
      borderSeparator: 'rgba(255, 255, 255, 0.09)',
      borderSeparatorOpaque: '#8b909b',
      successStrong: '#5bd08f',
      warningStrong: '#f5b942',
      dangerStrong: '#ff8a80',
      infoStrong: '#60a5fa',
      btnDisabledOpacity: '0.6',
      btnDisabledMute: '100%',
    },
    themeColors: themeColors(theme),
    faviconColors: faviconColors(theme),
  };
}

/**
 * Emit canonical unprefixed BaseNative CSS custom properties (LF line endings, trailing newline).
 * Zero --bn-* tokens (ADR 0011).
 */
export function emitBrandCss(brand, domain, { pageAppearance = false } = {}) {
  const t = emitBrandTokens(brand, domain);
  const { light, dark } = t;
  // Dark token block, shared by the system-preference branch and the explicit
  // data-theme="dark" branch. `indent` keeps both blocks aligned with `:root`.
  const darkTokens = (indent) => [
    `${indent}--color-background: ${dark.background};`,
    `${indent}--color-background-grouped-2: ${dark.backgroundGrouped2};`,
    `${indent}--color-text-label: ${dark.textLabel};`,
    `${indent}--color-text-label-2: ${dark.textLabel2};`,
    `${indent}--color-text-label-3: ${dark.textLabel3};`,
    `${indent}--color-border-separator: ${dark.borderSeparator};`,
    `${indent}--color-border-separator-opaque: ${dark.borderSeparatorOpaque};`,
    `${indent}--color-tint: ${dark.tint};`,
    `${indent}--color-tint-ring: ${dark.tintRing};`,
    `${indent}--color-text-on-tint: ${dark.textOnTint};`,
    `${indent}--color-tint-strong: ${dark.tintStrong};`,
    `${indent}--color-tint-fill: ${dark.tintFill};`,
    `${indent}--color-focus-ring: ${dark.focusRing};`,
    `${indent}--color-success-strong: ${dark.successStrong};`,
    `${indent}--color-warning-strong: ${dark.warningStrong};`,
    `${indent}--color-danger-strong: ${dark.dangerStrong};`,
    `${indent}--color-info-strong: ${dark.infoStrong};`,
    `${indent}--btn-disabled-opacity: ${dark.btnDisabledOpacity};`,
    `${indent}--btn-disabled-mute: ${dark.btnDisabledMute};`,
  ];
  return [
    `/* GENERATED by pnpm brand:build from apps/${domain}/www/content.json — do not edit. */`,
    ':root {',
    ...brandTypeTokens(brand.mark).split(';').filter(Boolean).map((declaration) =>
      '  ' + declaration.replace(':', ': ').replace(/-\.(?=\d)/g, '-0.').replace(/: \.(?=\d)/g, ': 0.') + ';'),
    `  --color-background: ${light.background};`,
    `  --color-background-grouped-2: ${light.backgroundGrouped2};`,
    `  --color-text-label: ${light.textLabel};`,
    `  --color-text-label-2: ${light.textLabel2};`,
    `  --color-text-label-3: ${light.textLabel3};`,
    `  --color-border-separator: ${light.borderSeparator};`,
    `  --color-border-separator-opaque: ${light.borderSeparatorOpaque};`,
    `  --color-tint: ${light.tint};`,
    `  --color-tint-ring: ${light.tintRing};`,
    `  --color-text-on-tint: ${light.textOnTint};`,
    `  --color-tint-strong: ${light.tintStrong};`,
    `  --color-tint-fill: ${light.tintFill};`,
    `  --color-focus-ring: ${light.focusRing};`,
    `  --color-success-strong: ${light.successStrong};`,
    `  --color-warning-strong: ${light.warningStrong};`,
    `  --color-danger-strong: ${light.dangerStrong};`,
    `  --color-info-strong: ${light.infoStrong};`,
    '  --size-target-min: 2.75rem;',
    `  --btn-disabled-opacity: ${light.btnDisabledOpacity};`,
    `  --btn-disabled-mute: ${light.btnDisabledMute};`,
    '}',
    // System dark: apply dark tokens ONLY when the user has not explicitly
    // chosen light via <html data-theme="light">. Without the :not() guard an
    // explicit light choice would be overridden on a dark OS.
    '@media (prefers-color-scheme: dark) {',
    `  :root:not([data-theme="light"])${pageAppearance ? PAGE_LIGHT_GUARD : ''} {`,
    ...darkTokens('    '),
    '  }',
    '}',
    // Explicit dark: <html data-theme="dark"> forces dark tokens regardless of
    // the OS preference. This is what makes the theme toggle work on every
    // domain that consumes brand.<domain>.css.
    pageAppearance ? `:is(:root[data-theme="dark"],${PAGE_DARK_ROOT}) {` : ':root[data-theme="dark"] {',
    ...darkTokens('  '),
    '}',
    '',
  ].join('\n');
}
