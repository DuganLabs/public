import { contrastRatio, AA_TEXT } from '@basenative/theme/contrast';

// Semantic design tokens for every BaseNative-rendered page. Names follow the
// BaseNative --bn-* tier convention (@basenative/theme); the short aliases
// (--bg, --fg, --control-border, ...) keep the page stylesheet
// working (ADR 0008, P2).
const HEX = /^#[0-9a-fA-F]{6}$/;

export const TOKENS = Object.freeze({
  light: Object.freeze({ bg: '#fbfbfa', surface: '#ffffff', fg: '#0b0c0e', muted: '#565a63', faint: '#656972', border: '#71757f', accent: '#1d1d1f', accentInk: '#ffffff', ok: '#11743f', err: '#b4231b' }),
  dark: Object.freeze({ bg: '#0b0c0e', surface: '#131418', fg: '#f3f4f6', muted: '#a3a7b0', faint: '#9499a3', border: '#8b909b', ok: '#5bd08f', err: '#ff8a80' }),
  radius: '14px',
});

const ALIAS = { border: 'control-border' };
const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** WCAG 2 contrast ratio between two #rrggbb colors (1..21). */
export function contrast(a, b) {
  if (!HEX.test(a) || !HEX.test(b)) throw new TypeError(`contrast: #rrggbb colors required (got ${a}, ${b})`);
  return contrastRatio(a, b);
}

const decls = (set) => Object.entries(set).map(([k, v]) => `--bn-${kebab(k)}:${v}`);
const aliases = (set) => Object.keys(set).map((k) => `--${ALIAS[k] ?? kebab(k)}:var(--bn-${kebab(k)})`);

/**
 * :root CSS for the token set. A brand accent may override the light accent;
 * accent ink on accent must reach WCAG AA (4.5:1) or this throws, so a bad
 * brand color fails the build instead of shipping unreadable buttons.
 */
export function tokensCss({ accent, accentInk } = {}) {
  const light = { ...TOKENS.light };
  if (accent !== undefined) { if (!HEX.test(accent)) throw new TypeError(`accent: #rrggbb (got ${accent})`); light.accent = accent; }
  if (accentInk !== undefined) { if (!HEX.test(accentInk)) throw new TypeError(`accentInk: #rrggbb (got ${accentInk})`); light.accentInk = accentInk; }
  const ratio = contrast(light.accent, light.accentInk);
  if (ratio < AA_TEXT) throw new RangeError(`accentInk ${light.accentInk} on accent ${light.accent} is ${ratio.toFixed(2)}:1; WCAG AA needs 4.5:1`);
  const root = [...decls(light), `--bn-radius:${TOKENS.radius}`, ...aliases(light), '--radius:var(--bn-radius)'];
  return `:root{${root.join(';')}}@media (prefers-color-scheme:dark){:root{${decls(TOKENS.dark).join(';')}}}`;
}
