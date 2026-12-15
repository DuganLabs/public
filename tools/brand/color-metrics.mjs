// Independent color math for brand checks (sRGB, WCAG 2 contrast, OKLCH hue, CIEDE2000). Deliberately does not import
// libs/basenative/src/brand.js, so a bug there cannot hide from the checks that measure it (basenative T16, brief F12).
export const SURFACE = { light: ['#fbfbfa', '#ffffff'], dark: ['#0b0c0e', '#131418'] }; // page bg and card, per scheme
export const TINT_ALPHA = { light: 0.1, dark: 0.16 }; // --accent-soft alpha (libs/basenative/src/render.js)

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => { const [r, g, b] = rgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export function wcag(a, b) { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }

/** #rrggbb -> { L, C, h } in OKLCH (h in degrees). */
export function oklch(hex) {
  const [r, g, b] = rgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C: Math.hypot(a, bb), h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}
/** Smallest angle between two hues, in degrees. */
export function hueDelta(a, b) { const d = Math.abs(oklch(a).h - oklch(b).h) % 360; return d > 180 ? 360 - d : d; }

function lab(hex) {
  const [r, g, b] = rgb(hex).map(lin);
  const xyz = [0.4124564 * r + 0.3575761 * g + 0.1804375 * b, 0.2126729 * r + 0.7151522 * g + 0.072175 * b, 0.0193339 * r + 0.119192 * g + 0.9503041 * b];
  const [fx, fy, fz] = [xyz[0] / 0.95047, xyz[1], xyz[2] / 1.08883].map((t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116));
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
/** CIEDE2000 between two #rrggbb colors. */
export function deltaE2000(x, y) {
  const [L1, a1, b1] = lab(x);
  const [L2, a2, b2] = lab(y);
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

/** Text color `fg` over a surface, plus over its own accent-soft tint on that surface: the lowest WCAG ratio for a scheme. */
export function minContrast(fg, scheme) {
  const a = TINT_ALPHA[scheme];
  const mix = (bg) => '#' + rgb(fg).map((v, i) => Math.round(a * v + (1 - a) * rgb(bg)[i]).toString(16).padStart(2, '0')).join('');
  return Math.min(...SURFACE[scheme].flatMap((bg) => [wcag(fg, bg), wcag(fg, mix(bg))]));
}

/** Fidelity of an adjusted accent-strong against its Dec 5 sheet hex (basenative F6 design AC 3, with the CDO amendment of Dec 14). */
export function fidelity(sheet, strong, scheme) {
  return { sheet, strong, hue: hueDelta(sheet, strong), dE: deltaE2000(sheet, strong), min: minContrast(strong, scheme), sheetMin: minContrast(sheet, scheme) };
}
