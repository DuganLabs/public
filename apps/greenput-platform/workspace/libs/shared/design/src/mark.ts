import {
  platformMark,
  platformTile,
  platformTint,
  platformInk,
} from './brand.generated.js';

/** The GreenPut mark for first-party sprite sheets. */
export const platformSymbol = platformTile
  .replace('<svg ', '<symbol id="i-greenput" ')
  .replace('var(--color-tint)', platformTint)
  .replace('var(--color-text-on-tint)', platformInk)
  .replace('</svg>', '</symbol>');

/** Compatibility options for first-party marks. Merchant imagery is separate. */
export interface MarkOptions {
  readonly size?: number;
  /** Tile background, formerly the leaf fill. */
  readonly leaf?: string;
  /** Monogram foreground. */
  readonly cut?: string;
  readonly title?: string;
}

function attr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;');
}

/** Keep the familiar name and colours for callers of the original design API. */
export function greenputMark(options: MarkOptions = {}): string {
  const {
    size = 24,
    leaf = 'var(--gp-mark)',
    cut = 'var(--gp-surface-ink)',
    title,
  } = options;
  const mark = platformMark(size)
    .replace('var(--color-tint)', () => attr(leaf))
    .replace('var(--color-text-on-tint)', () => attr(cut));
  return title
    ? mark.replace(
        'aria-hidden="true"',
        () => `role="img" aria-label="${attr(title)}"`,
      )
    : mark;
}

/**
 * A contractor's stand-in mark when they have not uploaded a logo: their
 * initials cut into a leaf-green tile. Deterministic, generated at render
 * time, and better than showing every tenant the same generic tick.
 */
export function initialsFor(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const first = words[0];
  const last = words[words.length - 1];
  if (first === undefined || last === undefined) return '?';
  if (words.length === 1) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

/**
 * A drawn "service drop" — the overhead line, weatherhead, meter and gable a
 * homeowner recognises as their own house. It carries the micro-site hero in
 * place of a stock photograph of a stranger in a hard hat.
 *
 * Intrinsic width/height are set as attributes, not just a viewBox: the
 * browser then reserves the right box before any stylesheet lands (no layout
 * shift next to the LCP headline), and the drawing is exempt from the
 * critical-CSS `svg:not([width]):not([height])` sizing fallback.
 */
export const HOUSE_LINE_SVG = `<svg viewBox="0 0 220 150" width="220" height="150" fill="none" aria-hidden="true" data-gp-house><path d="M20 148V70l52-40 52 40v78" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" opacity="0.85"/><path d="M8 78 72 28l64 50" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="58" y="96" width="28" height="52" stroke="currentColor" stroke-width="2" opacity="0.7"/><rect x="34" y="88" width="16" height="16" stroke="currentColor" stroke-width="2" opacity="0.55"/><rect x="94" y="88" width="16" height="16" stroke="currentColor" stroke-width="2" opacity="0.55"/><circle cx="132" cy="92" r="9" stroke="currentColor" stroke-width="2" opacity="0.8"/><path d="M132 83v-13" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.8"/><path d="M132 70c24 0 44 -6 66 -18" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.55"/><path d="M198 52v96" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" opacity="0.7"/><path d="M188 58h20" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.7"/><path d="M0 148h220" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.4"/></svg>`;

/** A drawn bolt — the one piece of ornament the system allows itself. */
export const BOLT_SVG = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13.5 2 4 13.5h6L9.5 22 20 10.5h-6.5L13.5 2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
