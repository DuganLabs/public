import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * pendingbusiness/T6 brand shell. The full acceptance check, including byte
 * equality with apps/pendingbusiness/www/brand and the browser scroll measurement,
 * is tools/pm/verify-t6-pb-brand-shell.mjs at the repo root; this suite keeps the
 * parts that can break inside this workspace red in its own CI.
 */
const SRC = resolve(process.cwd(), 'src');
const BRAND_DIR = resolve(
  process.cwd(),
  '../../../../../../services/tenant-site/tenants/pendingbusiness/brand',
);
const css = readFileSync(resolve(SRC, 'styles.css'), 'utf8');
const brandCss = readFileSync(resolve(BRAND_DIR, 'brand.pendingbusiness.css'), 'utf8');
const brandSheet = JSON.parse(
  readFileSync(resolve(BRAND_DIR, 'brand.pendingbusiness.json'), 'utf8'),
) as {
  brand: { primary: string };
  light: Record<string, string>;
  dark: Record<string, string>;
  themeColors: { light: string; dark: string };
};
const pages = readdirSync(SRC).filter(f => f.endsWith('.html'));

function lum(hex: string): number {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
function mixHex(a: string, b: string, weightA: number): string {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16)) as [number, number, number];
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16)) as [number, number, number];
  return (
    '#' +
    [0, 1, 2]
      .map(i =>
        Math.round(pa[i]! * weightA + pb[i]! * (1 - weightA))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
const lightBrandBlock = /^:root \{([^}]*)\}/m.exec(brandCss)?.[1] ?? '';
const darkBrandBlock =
  /@media \(prefers-color-scheme: dark\) \{\s*:root(?::not\(\[data-theme="light"\]\))? \{([^}]*)\}/.exec(
    brandCss,
  )?.[1] ?? '';
const brandToken = (block: string, label: string, name: string): string => {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(block);
  if (!m) throw new Error(`${label} brand token --${name} missing`);
  return m[1]!;
};
const light = (name: string): string => brandToken(lightBrandBlock, 'light', name);
const dark = (name: string): string => brandToken(darkBrandBlock, 'dark', name);
const lightSurfaces = (): Record<string, string> => ({
  bg: light('color-background'),
  surface: light('color-background-grouped-2'),
  'surface-2': light('color-background-grouped-2'),
  'surface-3': mixHex(light('color-text-label'), light('color-background-grouped-2'), 0.08),
});
const darkSurfaces = (): Record<string, string> => ({
  bg: dark('color-background'),
  surface: dark('color-background-grouped-2'),
  'surface-2': dark('color-background-grouped-2'),
  'surface-3': mixHex(dark('color-text-label'), dark('color-background-grouped-2'), 0.08),
});
const ROLE_TOKENS = [
  'color-text-label',
  'color-text-label-2',
  'color-text-label-3',
  'color-success-strong',
  'color-danger-strong',
  'color-warning-strong',
  'color-tint',
] as const;

describe('light theme', () => {
  it('follows the OS: color-scheme is light dark and styles.css consumes canonical brand tokens', () => {
    expect(css).toMatch(/color-scheme:\s*light dark/);
    expect(css).not.toMatch(/color-scheme:\s*dark\s*;/);
    expect(lightBrandBlock).not.toBe('');
    expect(darkBrandBlock).not.toBe('');
    expect(css).toMatch(/--bg:\s*var\(--color-background\)/);
    expect(css).toMatch(/--surface:\s*var\(--color-background-grouped-2\)/);
    expect(css).toMatch(/--ink:\s*var\(--color-text-label\)/);
    expect(css).toMatch(/--gain:\s*var\(--color-success-strong\)/);
    expect(css).toMatch(/--loss:\s*var\(--color-danger-strong\)/);
    expect(css).toMatch(/--caution:\s*var\(--color-warning-strong\)/);
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\)/);
  });

  for (const role of ROLE_TOKENS) {
    it(`light --${role} is AA body text on every surface`, () => {
      for (const [name, hex] of Object.entries(lightSurfaces())) {
        const r = contrast(light(role), hex);
        expect(r, `${role} on ${name} = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it('keeps button text readable and UI pairs at 3:1 in light', () => {
    expect(contrast(light('color-text-on-tint'), light('color-tint'))).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(light('color-background'), light('color-danger-strong')),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(light('color-background'), light('color-success-strong')),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(light('color-text-label-2'), light('color-background-grouped-2')),
    ).toBeGreaterThanOrEqual(3);
  });
});

describe('page head', () => {
  it('has five pages', () =>
    expect(pages.sort()).toEqual([
      'account.html',
      'app.html',
      'index.html',
      'settings.html',
      'welcome.html',
    ]));

  for (const page of pages) {
    it(`${page}: uses brand placeholders and links the brand stylesheet and icon set`, () => {
      const h = readFileSync(resolve(SRC, page), 'utf8').replace(/\s+/g, ' ');
      expect(h).toContain('<!--brand:theme-color-->');
      expect(h).toContain('<!--brand:mask-icon-->');
      expect(h).toContain('href="/brand.pendingbusiness.css"');
      expect(h).toContain('<meta name="color-scheme" content="light dark"');
      expect(h).toContain('href="/favicon.ico"');
      expect(h).toContain('rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"');
      expect(h).toContain('https://private.pendingbusiness.com/og-default.png');
    });
  }

  it('ships every icon the pages link', () => {
    for (const f of [
      'favicon.svg',
      'favicon-light.png',
      'favicon-dark.png',
      'favicon.ico',
      'apple-touch-icon.png',
      'og-default.png',
    ]) {
      expect(existsSync(resolve(SRC, 'public', f)), f).toBe(true);
    }
  });
});

/**
 * pendingbusiness/T10 (brief F8, CDO decision 2026-12-14): the private shell follows
 * the pendingbusiness brand block in apps/pendingbusiness/www/content.json via the
 * generated brand.pendingbusiness.css / brand.pendingbusiness.json sheets. Primary
 * #475569; dark tint derived at #808fa5; theme-color injected by scripts/build.mjs.
 */
const brand = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      '../../../../../../services/tenant-site/tenants/pendingbusiness/content.json',
    ),
    'utf8',
  ),
).brand as { primary: string };

describe('pendingbusiness brand block (T10)', () => {
  it('reads the brand block primary as #475569', () =>
    expect(brand.primary.toLowerCase()).toBe('#475569'));

  it('light --color-tint is the brand primary', () =>
    expect(light('color-tint').toLowerCase()).toBe(brand.primary.toLowerCase()));

  it('does not keep the old steel-cyan or teal accents', () => {
    for (const old of ['#6fb7ce', '#0a6683']) {
      expect(css.toLowerCase()).not.toContain(old);
      expect(brandCss.toLowerCase()).not.toContain(old);
    }
  });

  it('dark --color-tint is the canonical derived #808fa5 lifted to 4.5:1 on every dark surface', () => {
    expect(dark('color-tint').toLowerCase()).toBe(brandSheet.dark.tint!.toLowerCase());
    expect(dark('color-tint').toLowerCase()).toBe('#808fa5');
    for (const [name, hex] of Object.entries(darkSurfaces())) {
      const r = contrast(dark('color-tint'), hex);
      expect(r, `dark color-tint on ${name} = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
    const hue = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [
        number,
        number,
        number,
      ];
      const max = Math.max(r, g, b);
      const d = max - Math.min(r, g, b);
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (h * 60 + 360) % 360;
    };
    expect(Math.abs(hue(dark('color-tint')) - hue(brand.primary))).toBeLessThan(6);
  });

  it('keeps button text at 4.5:1 and UI pairs at 3:1 in light and dark', () => {
    expect(contrast(light('color-text-on-tint'), light('color-tint'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark('color-text-on-tint'), dark('color-tint'))).toBeGreaterThanOrEqual(4.5);
    for (const [name, hex] of Object.entries(lightSurfaces())) {
      expect(
        contrast(light('color-tint'), hex),
        `light focus ring on ${name}`,
      ).toBeGreaterThanOrEqual(3);
    }
    for (const [name, hex] of Object.entries(darkSurfaces())) {
      expect(
        contrast(dark('color-tint'), hex),
        `dark focus ring on ${name}`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps the accent out of the gain/loss/caution triad in both themes', () => {
    for (const role of ['color-success-strong', 'color-danger-strong', 'color-warning-strong']) {
      expect(light('color-tint').toLowerCase()).not.toBe(light(role).toLowerCase());
      expect(dark('color-tint').toLowerCase()).not.toBe(dark(role).toLowerCase());
    }
  });

  for (const page of pages) {
    it(`${page}: delegates theme-color and mask-icon to build.mjs placeholders with no hardcoded values`, () => {
      const h = readFileSync(resolve(SRC, page), 'utf8');
      expect(h).toContain('<!--brand:theme-color-->');
      expect(h).toContain('<!--brand:mask-icon-->');
      expect(h).not.toMatch(/<meta name="theme-color"[^>]*>/);
      expect(h).not.toMatch(/<link rel="mask-icon"[^>]*>/);
    });
  }

  it('scripts/build.mjs injects theme-color, mask-icon, and manifest colors from brand.pendingbusiness.json', () => {
    const build = readFileSync(resolve(process.cwd(), 'scripts/build.mjs'), 'utf8');
    expect(build).toContain("replace('<!--brand:theme-color-->', themeColorMeta)");
    expect(build).toContain("replace('<!--brand:mask-icon-->', maskIconLink)");
    expect(build).toContain('brand.themeColors.light');
    expect(build).toContain('brand.themeColors.dark');
    expect(build).toContain('brand.light.textLabel');
    expect(build).toContain('theme_color: brand.themeColors.dark');
    expect(build).toContain('background_color: brand.dark.background');
  });
});
