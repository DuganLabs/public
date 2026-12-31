import { describe, expect, it } from 'vitest';
import { GP_BRAND_LEAF } from './tokens.js';
import {
  GP_PLATFORM_ACCENT_CSS,
  renderBnButton,
  workspaceBrandCss,
} from './platform.js';
import { contrastRatio } from './contrast.js';
import {
  PLATFORM_COMPONENTS_CSS,
  PLATFORM_TOKENS_CSS,
} from './platform-sheet.js';

describe('embedded platform sheet', () => {
  it('shares the same readable button palette between preview and public pages', () => {
    for (const primaryColor of ['#ffffff', '#123456', '#777777', '#000000']) {
      const brand = {
        primaryColor,
        secondaryColor: primaryColor,
        accentColor: '#eeeeee',
      };
      const css = workspaceBrandCss(brand, 'site');
      expect(workspaceBrandCss(brand, 'preview').split('{')[1]).toBe(
        css.split('{')[1],
      );
      const ink = css.match(/--gp-button-fg:(#[0-9a-f]{6})/i)?.[1];
      const hover = css.match(/--gp-button-fill-hover:(#[0-9a-f]{6})/i)?.[1];
      if (!ink || !hover) throw new Error('Missing button tokens');
      expect(contrastRatio(primaryColor, ink)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hover, ink)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('leaves absent or malformed stored tokens out of the public stylesheet', () => {
    expect(workspaceBrandCss({}, 'site')).toBe('');
    expect(
      workspaceBrandCss(
        {
          primaryColor: '#123456;display:none',
          fontFamily: 'Inter</style>',
        },
        'site',
      ),
    ).toBe('');
  });

  it('declares canonical unprefixed tokens with zero --bn-* or raw hex literals', () => {
    expect(PLATFORM_TOKENS_CSS).toContain('--color-background:');
    expect(PLATFORM_TOKENS_CSS).toContain('--color-accent:');
    expect(PLATFORM_TOKENS_CSS).toContain('--size-target-min:');
    expect(PLATFORM_TOKENS_CSS).not.toMatch(/--bn-[a-z0-9-]+:/i);
    expect(PLATFORM_TOKENS_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(PLATFORM_COMPONENTS_CSS).not.toMatch(/--bn-[a-z0-9-]+:/i);
    expect(PLATFORM_COMPONENTS_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(PLATFORM_COMPONENTS_CSS).toContain('[data-bn="bn-button"]');
  });

  it('keeps dark accent and muted ink overrides on screens only', () => {
    expect(GP_PLATFORM_ACCENT_CSS).toContain(
      '@media screen and (prefers-color-scheme: dark)',
    );
    expect(GP_PLATFORM_ACCENT_CSS).toMatch(
      /@media screen \{\s*\[data-theme="dark"\]/,
    );
  });

  it('writes the GreenPut leaf onto the canonical accent token', () => {
    expect(GP_PLATFORM_ACCENT_CSS).toContain(
      `--color-accent: ${GP_BRAND_LEAF};`,
    );
    expect(GP_PLATFORM_ACCENT_CSS).toContain('prefers-color-scheme: dark');
    expect(GP_PLATFORM_ACCENT_CSS).toContain('prefers-contrast: more');
    expect(GP_PLATFORM_ACCENT_CSS).toContain(
      'background: var(--gp-button-fill)',
    );
    expect(GP_PLATFORM_ACCENT_CSS).toContain('color: var(--gp-button-fg)');
    expect(GP_PLATFORM_ACCENT_CSS).toContain(
      'background: var(--gp-button-fill-hover)',
    );
  });

  it('renders semantic button and link elements via in-repo renderBnButton', () => {
    const link = renderBnButton('Sign In', {
      href: 'https://app.greenput.com/login',
      variant: 'bordered',
      size: 'small',
    });
    expect(link).toContain('<a data-bn="bn-button"');
    expect(link).toContain('data-variant="bordered"');
    expect(link).toContain('href="https://app.greenput.com/login"');

    const btn = renderBnButton('Price this now', {
      type: 'submit',
      variant: 'prominent',
      size: 'large',
    });
    expect(btn).toContain('<button data-bn="bn-button"');
    expect(btn).toContain('type="submit"');
  });
});
