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
    it(`${page}: light/dark theme-color pair matching the grounds, and the icon set`, () => {
      const h = readFileSync(resolve(SRC, page), 'utf8').replace(/\s+/g, ' ');
      expect(h).toContain(`content="${light('bg')}" media="(prefers-color-scheme: light)"`);
      expect(h).toContain('content="#0f0e0c" media="(prefers-color-scheme: dark)"');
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
