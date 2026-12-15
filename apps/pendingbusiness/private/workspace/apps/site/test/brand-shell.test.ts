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
const css = readFileSync(resolve(SRC, 'styles.css'), 'utf8');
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
const lightBlock =
  /@media \(prefers-color-scheme: light\) \{\s*:root \{([^}]*)\}/.exec(css)?.[1] ?? '';
const light = (name: string): string => {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(lightBlock);
  if (!m) throw new Error(`light token --${name} missing`);
  return m[1]!;
};

describe('light theme', () => {
  it('follows the OS: color-scheme is light dark and a light override exists', () => {
    expect(css).toMatch(/color-scheme:\s*light dark/);
    expect(css).not.toMatch(/color-scheme:\s*dark\s*;/);
    expect(lightBlock).not.toBe('');
  });

  for (const role of ['ink', 'ink-muted', 'ink-dim', 'gain', 'loss', 'caution', 'accent']) {
    it(`light --${role} is AA body text on every surface`, () => {
      for (const s of ['bg', 'surface', 'surface-2', 'surface-3']) {
        const r = contrast(light(role), light(s));
        expect(r, `${role} on ${s} = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it('keeps button text readable and UI pairs at 3:1 in light', () => {
    expect(contrast(light('accent-ink'), light('accent'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light('bg'), light('loss'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light('bg'), light('gain'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light('ink-muted'), light('surface-2'))).toBeGreaterThanOrEqual(3);
  });
});

describe('page head', () => {
  it('has six pages', () =>
    expect(pages.sort()).toEqual([
      'account.html',
      'app.html',
      'index.html',
      'login.html',
      'settings.html',
      'welcome.html',
    ]));

  for (const page of pages) {
    it(`${page}: theme-color pair from the pendingbusiness brand block, and the icon set`, () => {
      const h = readFileSync(resolve(SRC, page), 'utf8').replace(/\s+/g, ' ');
      expect(h).toContain('content="#475569" media="(prefers-color-scheme: light)"');
      expect(h).toContain('content="#1b1f25" media="(prefers-color-scheme: dark)"');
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
 * the pendingbusiness brand block in apps/pendingbusiness/www/content.json. Primary
 * #475569; theme-color #475569 in light and #1b1f25 in dark.
 */
const brand = JSON.parse(
  readFileSync(resolve(process.cwd(), '../../../../www/content.json'), 'utf8'),
).brand as { primary: string };
const darkBlock = /:root \{([\s\S]*?)color-scheme:/.exec(css)?.[1] ?? '';
const dark = (name: string): string => {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(darkBlock);
  if (!m) throw new Error(`dark token --${name} missing`);
  return m[1]!;
};
const SURFACES = ['bg', 'surface', 'surface-2', 'surface-3'];

describe('pendingbusiness brand block (T10)', () => {
  it('reads the brand block primary as #475569', () =>
    expect(brand.primary.toLowerCase()).toBe('#475569'));

  it('light --accent is the brand primary', () =>
    expect(light('accent').toLowerCase()).toBe(brand.primary.toLowerCase()));

  it('does not keep the old steel-cyan or teal accents', () => {
    for (const old of ['#6fb7ce', '#0a6683']) expect(css.toLowerCase()).not.toContain(old);
  });

  it('dark --accent is the brand slate lifted to 4.5:1 on every dark surface', () => {
    for (const s of SURFACES) {
      const r = contrast(dark('accent'), dark(s));
      expect(r, `dark accent on ${s} = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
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
    expect(Math.abs(hue(dark('accent')) - hue(brand.primary))).toBeLessThan(6);
  });

  it('keeps button text at 4.5:1 and UI pairs at 3:1 in light and dark', () => {
    expect(contrast(light('accent-ink'), light('accent'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark('accent-ink'), dark('accent'))).toBeGreaterThanOrEqual(4.5);
    for (const s of SURFACES) {
      expect(
        contrast(light('accent'), light(s)),
        `light focus ring on ${s}`,
      ).toBeGreaterThanOrEqual(3);
      expect(contrast(dark('accent'), dark(s)), `dark focus ring on ${s}`).toBeGreaterThanOrEqual(
        3,
      );
    }
  });

  it('keeps the accent out of the gain/loss/caution triad in both themes', () => {
    for (const role of ['gain', 'loss', 'caution']) {
      expect(light('accent').toLowerCase()).not.toBe(light(role).toLowerCase());
      expect(dark('accent').toLowerCase()).not.toBe(dark(role).toLowerCase());
    }
  });

  for (const page of pages) {
    it(`${page}: no page-ground theme-color left, one light and one dark theme-color`, () => {
      const h = readFileSync(resolve(SRC, page), 'utf8');
      const tags = h.match(/<meta name="theme-color"[^>]*>/g) ?? [];
      expect(tags).toHaveLength(2);
      expect(h).not.toContain('content="#f4f1ea" media="(prefers-color-scheme: light)"');
      expect(h).not.toContain('content="#0f0e0c" media="(prefers-color-scheme: dark)"');
    });
  }

  it('the install manifest keeps the dark member of the pair', () => {
    const build = readFileSync(resolve(process.cwd(), 'scripts/build.mjs'), 'utf8');
    expect(build).toContain("theme_color: '#1b1f25'");
  });
});
