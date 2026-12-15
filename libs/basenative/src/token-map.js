// Coming-soon token map (basenative T7 / brief F5).
// Every named coming-soon color token maps onto one BaseNative `--color-*` role,
// or is listed as having no role. Spacing literals map onto `--spacing-*` (or
// are listed as off-scale). Values are the sheet defaults; per-site brand
// accents override `--accent*` at runtime in render.js. T8 consumes this map.
// Do not invent tokens. The BaseNative sheet accent (`--color-tint` #e8920a)
// stays the product-UI default; site brand fills override the same roles.

export const RULE_BN_PREFIX = `--bn-* is retired. The one token sheet uses category-first names (--color-*, --spacing-*, --size-*, --font-*, --shadow-*, --layer-*, --motion-*, --material-*, --palette-*, --number-*). Do not add --bn-* aliases in tokens.css, in @basenative/theme, or in the libs/basenative page stylesheet (src/styles.js). The one leftover is tokensCss() in libs/basenative/src/tokens.js, which still emits a --bn-* tier (ADR 0008 P2); nothing renders it, and T8 renames or drops it. The theme package bridges a theme onto those same roles (the CTI+ bridge in bridge.css); it is not a --bn-* ladder, and tokens-legacy.css is gone. Apps still pinned to BaseNative 2.x may declare --bn-* locally until they move to 3.x.`;

/** Path of the written rule, relative to the monorepo root. */
export const RULE_BN_PREFIX_DOC = 'apps/basenative-framework/workspace/DESIGN.md';

/**
 * @typedef {'exact' | 'drift' | 'brand' | 'unmapped'} Match
 * @typedef {{ token: string, role: string | null, usage: string, light?: { comingSoon: string, baseNative: string }, dark?: { comingSoon: string, baseNative: string }, match: Match, notes: string }} ColorRow
 */

/** @type {ColorRow[]} */
export const COLOR_ROLES = [
  {
    token: '--bg',
    role: '--color-background',
    usage: 'Page background',
    light: { comingSoon: '#fbfbfa', baseNative: '#ffffff' },
    dark: { comingSoon: '#0b0c0e', baseNative: '#000000' },
    match: 'drift',
    notes: 'Coming-soon is a warm off-white / near-black; the BaseNative sheet is pure white / black. Same as brand.js SURFACE_LIGHT / SURFACE_DARK.',
  },
  {
    token: '--surface',
    role: '--color-background-grouped-2',
    usage: 'Card and raised surface',
    light: { comingSoon: '#ffffff', baseNative: '#ffffff' },
    dark: { comingSoon: '#131418', baseNative: '#1c1c1e' },
    match: 'drift',
    notes: 'Light matches. Dark: coming-soon #131418 vs BaseNative grouped card #1c1c1e (one of the three dark surfaces the audit recorded). Same as brand.js CARD_LIGHT / CARD_DARK. Legacy alias: --color-surface → --color-background, which is the page, not the card; use the grouped-2 role.',
  },
  {
    token: '--fg',
    role: '--color-text-label',
    usage: 'Primary text',
    light: { comingSoon: '#0b0c0e', baseNative: '#000000' },
    dark: { comingSoon: '#f3f4f6', baseNative: '#ffffff' },
    match: 'drift',
    notes: 'Near-black / near-white vs pure black / white. Legacy alias: --color-text.',
  },
  {
    token: '--muted',
    role: '--color-text-label-2',
    usage: 'Secondary text',
    light: { comingSoon: '#565a63', baseNative: '#545458' },
    dark: { comingSoon: '#a3a7b0', baseNative: '#d1d1d6' },
    match: 'drift',
    notes: 'Light is close. Dark coming-soon is noticeably dimmer than the BaseNative secondary label. Legacy alias: --color-text-muted.',
  },
  {
    token: '--faint',
    role: '--color-text-label-3',
    usage: 'Tertiary text, placeholders, footer',
    light: { comingSoon: '#656972', baseNative: '#5c5c61' },
    dark: { comingSoon: '#9499a3', baseNative: '#aeaeb2' },
    match: 'drift',
    notes: 'Used for placeholders as well; --color-text-label-placeholder is the dedicated placeholder role (alpha grey) but coming-soon shares one solid color.',
  },
  {
    token: '--line',
    role: '--color-border-separator',
    usage: 'Hairline divider and default borders',
    light: { comingSoon: 'rgba(12,14,18,.1)', baseNative: 'rgb(60 60 67 / 0.29)' },
    dark: { comingSoon: 'rgba(255,255,255,.09)', baseNative: 'rgb(84 84 88 / 0.6)' },
    match: 'drift',
    notes: 'Same role (separator), much lower alpha on the coming-soon side. Legacy alias: --color-border.',
  },
  {
    token: '--line-strong',
    role: '--color-border-separator-opaque',
    usage: 'Stronger rule (window dots, footer underline)',
    light: { comingSoon: 'rgba(12,14,18,.22)', baseNative: '#76767d' },
    dark: { comingSoon: 'rgba(255,255,255,.22)', baseNative: '#8e8e93' },
    match: 'drift',
    notes: 'Coming-soon keeps a translucent strong line; the BaseNative role is an opaque separator. Legacy alias: --color-border-strong.',
  },
  {
    token: '--control-border',
    role: '--color-border-separator-opaque',
    usage: 'Control and field outline (needs 3:1)',
    light: { comingSoon: '#71757f', baseNative: '#76767d' },
    dark: { comingSoon: '#8b909b', baseNative: '#8e8e93' },
    match: 'drift',
    notes: 'Closest opaque border role. Light and dark are both a few steps off. Shares the role with --line-strong; values differ, listed as drift.',
  },
  {
    token: '--accent',
    role: '--color-tint',
    usage: 'Brand fill (buttons, tiles, mark)',
    light: { comingSoon: '#1d1d1f', baseNative: '#e8920a' },
    dark: { comingSoon: '#1d1d1f', baseNative: '#e8920a' },
    match: 'brand',
    notes: 'styles.js fallback is neutral #1d1d1f; render.js overwrites both modes from brand.primary / deriveTheme (basenative.com uses #f5c518). The BaseNative sheet tint stays #e8920a (its own amber, not generic Apple blue). T8 must override --color-tint from the site brand, not change the sheet default.',
  },
  {
    token: '--accent-ink',
    role: '--color-text-on-tint',
    usage: 'Ink on the brand fill',
    light: { comingSoon: '#ffffff', baseNative: '#0c0b09' },
    dark: { comingSoon: '#ffffff', baseNative: '#0c0b09' },
    match: 'brand',
    notes: 'Sheet default ink is near-black for the amber fill. Coming-soon fallback ink is white for the dark fallback fill; deriveTheme picks white or #0c0c0e per fill contrast. T8 overrides --color-text-on-tint from inkFor(fill).',
  },
  {
    token: '--accent-strong',
    role: '--color-tint-strong',
    usage: 'Brand as text, focus, and outline on surfaces',
    light: { comingSoon: '#1d1d1f', baseNative: '#8f5804' },
    dark: { comingSoon: '#1d1d1f', baseNative: '#ffb340' },
    match: 'brand',
    notes: 'Sheet uses a darker (light) / lighter (dark) tint so text meets 4.5:1. Coming-soon deriveTheme does the same per site (accentStrong / accentDark). T8 overrides --color-tint-strong from that theme. Never paint text with --color-tint.',
  },
  {
    token: '--accent-soft',
    role: '--color-tint-fill',
    usage: 'Soft brand wash (icon tiles, pills, pulses)',
    light: { comingSoon: 'rgba(29,29,31,.08)', baseNative: 'rgb(232 146 10 / 0.12)' },
    dark: { comingSoon: 'rgba(29,29,31,.08)', baseNative: 'rgb(255 159 10 / 0.18)' },
    match: 'brand',
    notes: 'styles.js fallback is 8% of the fallback accent; render.js sets 10% of accentStrong (light) and 16% of accentStrongDark (dark). T8 overrides --color-tint-fill from the site theme.',
  },
  {
    token: '--ok',
    role: '--color-success-strong',
    usage: 'Success text and icons',
    light: { comingSoon: '#11743f', baseNative: '#1c7230' },
    dark: { comingSoon: '#5bd08f', baseNative: '#30d158' },
    match: 'drift',
    notes: 'Same role; coming-soon is a bit greener/brighter in both modes.',
  },
  {
    token: '--err',
    role: '--color-danger-strong',
    usage: 'Error text and invalid borders',
    light: { comingSoon: '#b4231b', baseNative: '#c80013' },
    dark: { comingSoon: '#ff8a80', baseNative: '#ff6961' },
    match: 'drift',
    notes: 'Same role; coming-soon light is slightly browner, dark is slightly paler. Fills would use --color-danger-solid, which coming-soon does not have.',
  },
  {
    token: '--glow-a',
    role: null,
    usage: 'Hero backdrop glow (primary stop), set in render.js',
    light: { comingSoon: 'rgba(accent, 0.13)', baseNative: '' },
    dark: { comingSoon: 'rgba(accentDark, 0.18)', baseNative: '' },
    match: 'unmapped',
    notes: 'Brand atmosphere, not a system color role. No --color-* counterpart. T8 must not invent a glow token; keep these as local derived values or drop them.',
  },
  {
    token: '--glow-b',
    role: null,
    usage: 'Hero backdrop glow (secondary stop), set in render.js',
    light: { comingSoon: 'rgba(accent, 0.07)', baseNative: '' },
    dark: { comingSoon: 'rgba(accentDark, 0.08)', baseNative: '' },
    match: 'unmapped',
    notes: 'Same as --glow-a. Warren’s bar is at most one subtle backdrop glow; T8 decides whether to keep a single stop.',
  },
];

/**
 * Named coming-soon tokens that are not colors, mapped onto the same one
 * token system (radius, shadow, z-index).
 * @type {{ token: string, role: string | null, comingSoon: string, baseNative: string, match: Match, notes: string }[]}
 */
export const OTHER_ROLES = [
  {
    token: '--radius',
    role: '--size-radius-container',
    comingSoon: '14px',
    baseNative: '1rem',
    match: 'drift',
    notes: '2px below the container/card radius (16px). Many radii in the sheet are still literals (8px, 10px, 11px, 12px, 20px, 22px, 999px); map 999px to --size-radius-pill and the mid values to --size-radius-md (0.625rem) or --size-radius-lg (0.75rem, deprecated, value kept).',
  },
  {
    token: '--shadow',
    role: '--shadow-raised',
    comingSoon: '0 1px 2px rgba(12,14,18,.04), 0 8px 24px -12px rgba(12,14,18,.12)',
    baseNative: '0 8px 24px rgb(0 0 0 / 0.08)',
    match: 'drift',
    notes: 'Same elevation role (cards). Coming-soon stacks a hairline and a tighter/lighter spread; BaseNative is a single raised shadow (dark: 0 8px 24px rgb(0 0 0 / 0.35)). .panel and .card use a heavier local shadow; map those to --shadow-float (0 12px 32px) and list the remainder as drift. One shadow token system: do not keep a parallel --shadow in coming-soon once T8 lands.',
  },
  {
    token: 'min-height:44px',
    role: '--size-target-min',
    comingSoon: '44px',
    baseNative: '2.75rem',
    match: 'exact',
    notes: 'Also --size-control (2.75rem) for control height. Already met on interactive elements.',
  },
  {
    token: 'border-width:1px',
    role: '--size-border',
    comingSoon: '1px',
    baseNative: '1px',
    match: 'exact',
    notes: 'Hairline 0.5px is --size-hairline; focus outline 2px is --size-border-thick / --shadow-focus-ring.',
  },
  {
    token: 'z-index:100 (.skip)',
    role: '--layer-modal',
    comingSoon: '100',
    baseNative: '40',
    match: 'drift',
    notes: 'Skip link must sit above chrome. The sheet’s top layer is --layer-modal (40), then --layer-overlay (20), --layer-chrome (10), --layer-raised (1). Off-scale 100 is drift; T8 should use --layer-modal rather than invent a layer.',
  },
  {
    token: 'font-family (body)',
    role: '--font-family-text',
    comingSoon: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    baseNative: '-apple-system, BlinkMacSystemFont, \'SF Pro Text\', \'Helvetica Neue\', system-ui, sans-serif',
    match: 'drift',
    notes: 'Same SF Pro Text stack intent; coming-soon adds Inter, Segoe UI, Roboto and Arial. Marketing H1 maps to --font-display-* (clamp is close: coming-soon 2.25rem / 1.4rem + 4vw / 4.25rem vs sheet 2.25rem / 1.25rem + 3vw / 4rem). Body is 1rem / 1.5 vs --font-body-size 1.0625rem (or --font-callout-size 1rem) and --font-leading-normal 1.5. 0.9375rem → --font-subheadline-size; 0.875rem is off-ramp (between subheadline and footnote 0.8125rem); 0.8125rem → --font-footnote-size; 0.75rem → --font-caption-1-size; 0.6875rem → --font-caption-2-size.',
  },
];

/**
 * Spacing literals used in coming-soon, mapped onto `--spacing-*`.
 * Only roles that exist on the sheet are named. DESIGN.md still mentions
 * --spacing-16 (4rem) and --spacing-half (0.125rem); those tokens are not
 * in tokens.css or spacing.json — do not invent them.
 * @type {{ comingSoon: string, role: string | null, baseNative: string, match: Match, notes: string }[]}
 */
export const SPACING_ROLES = [
  { comingSoon: '0', role: '--spacing-0', baseNative: '0', match: 'exact', notes: '' },
  { comingSoon: '4px', role: '--spacing-1', baseNative: '0.25rem', match: 'exact', notes: '4px = 0.25rem.' },
  { comingSoon: '8px', role: '--spacing-2', baseNative: '0.5rem', match: 'exact', notes: '8px = 0.5rem.' },
  { comingSoon: '12px', role: '--spacing-3', baseNative: '0.75rem', match: 'exact', notes: '12px = 0.75rem.' },
  { comingSoon: '16px', role: '--spacing-4', baseNative: '1rem', match: 'exact', notes: '16px = 1rem. Also the default page gutter (--spacing-margin).' },
  { comingSoon: '20px', role: '--spacing-5', baseNative: '1.25rem', match: 'exact', notes: '20px = 1.25rem. Also --spacing-margin-wide.' },
  { comingSoon: '24px', role: '--spacing-6', baseNative: '1.5rem', match: 'exact', notes: '24px = 1.5rem. Used as the default .wrap gutter, which is wider than --spacing-margin (1rem). Gutter use is drift against the page-margin roles.' },
  { comingSoon: '32px', role: '--spacing-7', baseNative: '2rem', match: 'exact', notes: '32px = 2rem.' },
  { comingSoon: '40px', role: '--spacing-8', baseNative: '2.5rem', match: 'exact', notes: '40px = 2.5rem. Also the 768px .wrap gutter; BN wide gutter is 1.25rem, so that use is drift.' },
  { comingSoon: '48px', role: '--spacing-12', baseNative: '3rem', match: 'exact', notes: '48px = 3rem. There is no --spacing-9…11.' },
  { comingSoon: '0.25rem', role: '--spacing-1', baseNative: '0.25rem', match: 'exact', notes: '' },
  { comingSoon: '0.5rem', role: '--spacing-2', baseNative: '0.5rem', match: 'exact', notes: '' },
  { comingSoon: '0.75rem', role: '--spacing-3', baseNative: '0.75rem', match: 'exact', notes: '' },
  { comingSoon: '1rem', role: '--spacing-4', baseNative: '1rem', match: 'exact', notes: '' },
  { comingSoon: '1.25rem', role: '--spacing-5', baseNative: '1.25rem', match: 'exact', notes: '' },
  { comingSoon: '1.5rem', role: '--spacing-6', baseNative: '1.5rem', match: 'exact', notes: '' },
  { comingSoon: '2rem', role: '--spacing-7', baseNative: '2rem', match: 'exact', notes: '' },
  { comingSoon: '2.5rem', role: '--spacing-8', baseNative: '2.5rem', match: 'exact', notes: '' },
  { comingSoon: '3rem', role: '--spacing-12', baseNative: '3rem', match: 'exact', notes: '' },
  { comingSoon: 'env(safe-area-inset-*)', role: '--spacing-safe-top/--right/--bottom/--left', baseNative: 'env(safe-area-inset-*, 0px)', match: 'drift', notes: 'Coming-soon often does max(24px, env(...)); T8 should add the safe-area token to --spacing-margin or --spacing-6 rather than invent a gutter token.' },
  { comingSoon: '2px', role: null, baseNative: '', match: 'drift', notes: 'Off scale (below --spacing-1). DESIGN.md mentions --spacing-half (0.125rem) but that token is not on the sheet. Do not invent it. Used for outline-offset and tight shadows.' },
  { comingSoon: '3px', role: null, baseNative: '', match: 'drift', notes: 'Off scale. Used for outline-offset and underline-offset.' },
  { comingSoon: '6px', role: null, baseNative: '', match: 'drift', notes: 'Off scale; between --spacing-1 (4px) and --spacing-2 (8px).' },
  { comingSoon: '10px', role: null, baseNative: '', match: 'drift', notes: 'Off scale; between --spacing-2 (8px) and --spacing-3 (12px).' },
  { comingSoon: '14px', role: null, baseNative: '', match: 'drift', notes: 'Off scale; between --spacing-3 (12px) and --spacing-4 (16px). Also the --radius value.' },
  { comingSoon: '18px', role: null, baseNative: '', match: 'drift', notes: 'Off scale; between --spacing-4 (16px) and --spacing-5 (20px).' },
  { comingSoon: '22px', role: null, baseNative: '', match: 'drift', notes: 'Off scale; between --spacing-5 (20px) and --spacing-6 (24px).' },
  { comingSoon: '28px', role: null, baseNative: '', match: 'drift', notes: 'Off scale; between --spacing-6 (24px) and --spacing-7 (32px). Mark size, not a spacing step.' },
  { comingSoon: '36px', role: null, baseNative: '', match: 'drift', notes: 'Off scale; between --spacing-7 (32px) and --spacing-8 (40px).' },
  { comingSoon: '56px', role: null, baseNative: '', match: 'drift', notes: 'Off scale; between --spacing-8 (2.5rem) and --spacing-12 (3rem) is 40–48px; 56px sits above --spacing-12? 56px=3.5rem, between --spacing-12 (3rem) and --spacing-20 (5rem). No --spacing-16 (4rem) exists on the sheet despite DESIGN.md.' },
  { comingSoon: '64px', role: null, baseNative: '', match: 'drift', notes: '4rem. DESIGN.md lists --spacing-16 4rem, but the token is not in tokens.css or spacing.json. Do not invent it. Nearest real steps: --spacing-12 (3rem) and --spacing-20 (5rem).' },
  { comingSoon: '72px', role: null, baseNative: '', match: 'drift', notes: '4.5rem. Off scale (nav min-height).' },
  { comingSoon: '88px', role: null, baseNative: '', match: 'drift', notes: '5.5rem. Off scale; above --spacing-20 (5rem).' },
  { comingSoon: '96px', role: null, baseNative: '', match: 'drift', notes: '6rem. Off scale.' },
  { comingSoon: '1.75rem', role: null, baseNative: '', match: 'drift', notes: 'Off scale; between --spacing-6 (1.5rem) and --spacing-7 (2rem).' },
  { comingSoon: '2.25rem', role: '--size-control-sm', baseNative: '2.25rem', match: 'exact', notes: 'Used as a type size (h1 clamp min) more than a gap. Size token, not spacing.' },
  { comingSoon: '2.75rem', role: '--size-target-min', baseNative: '2.75rem', match: 'exact', notes: '44px target. Size token, not spacing.' },
  { comingSoon: '3.25rem', role: '--size-control-lg', baseNative: '3.25rem', match: 'exact', notes: 'Size token, not spacing.' },
];

export const DRIFT = [...COLOR_ROLES, ...OTHER_ROLES]
  .filter((row) => row.match === 'drift' || row.match === 'unmapped' || row.match === 'brand')
  .concat(SPACING_ROLES.filter((row) => row.match === 'drift' || row.match === 'unmapped' || row.match === 'brand'));

export const RETIRED_BN_ALIASES = [
  { alias: '--bn-bg', was: '--bg', role: '--color-background' },
  { alias: '--bn-surface', was: '--surface', role: '--color-background-grouped-2' },
  { alias: '--bn-fg', was: '--fg', role: '--color-text-label' },
  { alias: '--bn-muted', was: '--muted', role: '--color-text-label-2' },
  { alias: '--bn-accent', was: '--accent', role: '--color-tint' },
  { alias: '--bn-accent-ink', was: '--accent-ink', role: '--color-text-on-tint' },
  { alias: '--bn-border', was: '--control-border', role: '--color-border-separator-opaque' },
];

function cell(v) {
  return (v ?? '').replace(/\|/g, '\\|') || '—';
}

export function renderTokenMapMarkdown() {
  const lines = [];
  lines.push('# Coming-soon → BaseNative token map');
  lines.push('');
  lines.push('Source of truth for basenative T7 (brief F5). T8 (coming-soon consumes BaseNative tokens and components) should read this map and `src/token-map.js` rather than invent names.');
  lines.push('');
  lines.push('Rules:');
  lines.push('');
  lines.push('- One token system: map onto existing BaseNative roles for color, spacing, radius, shadow/elevation, z-index (`--layer-*`), type, and size. Do not add a parallel coming-soon token sheet.');
  lines.push('- Read `--color-*` / `--spacing-*` roles, never `--palette-*` steps.');
  lines.push(`- ${RULE_BN_PREFIX}`);
  lines.push('- Keep the BaseNative sheet accent at `--color-tint` `#e8920a` (BaseNative amber, not generic Apple blue). Per-site coming-soon accents override those same roles at runtime from `brand.primary`.');
  lines.push('- No “skittles” palette: one brand accent plus semantic success/danger. `--ok` and `--err` already follow that.');
  lines.push('- Drift is listed, not silently rounded. Visual language does not change in T7; T8 decides what to adopt.');
  lines.push('');
  lines.push('## Color roles');
  lines.push('');
  lines.push('| Coming-soon | BaseNative role | Light (coming-soon → sheet) | Dark (coming-soon → sheet) | Match | Notes |');
  lines.push('|---|---|---|---|---|---|');
  for (const r of COLOR_ROLES) {
    const light = r.light ? `${r.light.comingSoon} → ${r.light.baseNative || '—'}` : '—';
    const dark = r.dark ? `${r.dark.comingSoon} → ${r.dark.baseNative || '—'}` : '—';
    lines.push(`| \`${r.token}\` | ${r.role ? `\`${r.role}\`` : '—'} | ${cell(light)} | ${cell(dark)} | ${r.match} | ${cell(r.notes)} |`);
  }
  lines.push('');
  lines.push('## Spacing roles');
  lines.push('');
  lines.push('Coming-soon has no named spacing tokens; it uses literals. The sheet scale is `--spacing-1` 0.25rem, `-2` 0.5, `-3` 0.75, `-4` 1, `-5` 1.25, `-6` 1.5, `-7` 2, `-8` 2.5, `-12` 3, `-20` 5rem, plus `--spacing-0`, `--spacing-margin` (1rem), `--spacing-margin-wide` (1.25rem), and `--spacing-safe-*`. There is no `--spacing-16` or `--spacing-half` on the sheet.');
  lines.push('');
  lines.push('| Coming-soon literal | BaseNative role | Sheet value | Match | Notes |');
  lines.push('|---|---|---|---|---|');
  for (const r of SPACING_ROLES) {
    lines.push(`| \`${r.comingSoon}\` | ${r.role ? `\`${r.role}\`` : '—'} | ${cell(r.baseNative)} | ${r.match} | ${cell(r.notes)} |`);
  }
  lines.push('');
  lines.push('## Radius, shadow, size, layer, type');
  lines.push('');
  lines.push('| Coming-soon | BaseNative role | Coming-soon value | Sheet value | Match | Notes |');
  lines.push('|---|---|---|---|---|---|');
  for (const r of OTHER_ROLES) {
    lines.push(`| \`${r.token}\` | ${r.role ? `\`${r.role}\`` : '—'} | ${cell(r.comingSoon)} | ${cell(r.baseNative)} | ${r.match} | ${cell(r.notes)} |`);
  }
  lines.push('');
  lines.push('## Retired `--bn-*` aliases');
  lines.push('');
  lines.push('These were declared in `styles.js` and never read. T7 removes them.');
  lines.push('');
  lines.push('| Removed alias | Pointed at | Maps to |');
  lines.push('|---|---|---|');
  for (const r of RETIRED_BN_ALIASES) {
    lines.push(`| \`${r.alias}\` | \`${r.was}\` | \`${r.role}\` |`);
  }
  lines.push('');
  lines.push('## Drift summary');
  lines.push('');
  const colorDrift = COLOR_ROLES.filter((r) => r.match !== 'exact');
  lines.push(`- Color: ${colorDrift.length} of ${COLOR_ROLES.length} rows are drift, brand overrides, or unmapped (glows).`);
  lines.push('- Surfaces: three dark page/card values remain in the wild (coming-soon `#0b0c0e` / `#131418`, BaseNative `#000000` / `#1c1c1e`). T8 should pick the sheet roles and accept the visual delta or document a tolerated override — T7 does not change paint.');
  lines.push('- Accents are brand overrides, not sheet bugs.');
  lines.push('- `--glow-a` and `--glow-b` have no `--color-*` role.');
  lines.push('- Spacing: several literals (2, 3, 6, 10, 14, 18, 22, 28, 36, 56, 64, 72, 88, 96px and 1.75rem) are off the sheet scale. Page gutters (24px / 40px) are wider than `--spacing-margin` / `--spacing-margin-wide`.');
  lines.push('- `--radius` is 14px vs `--size-radius-container` 16px; `--shadow` formulas differ; skip-link `z-index: 100` is above `--layer-modal` (40).');
  return `${lines.join('\n')}\n`;
}
