import { test, expect } from '@playwright/test';
import { layoutAudit } from './layout-audit.js';

// A tool or reference page's header (title and lede, no hero actions)
// is followed by its content at the header gap: 32px, 40px beside the
// rail. It used to take the full section gap (48/80px), leaving the
// lede adrift above the tool it introduces. Pages with hero actions
// keep the section gap.
const TOOLS = ['/compare/', '/playground/', '/builder/'];
const HEROES = ['/', '/components/'];

for (const width of [393, 1280]) {
  for (const route of [...TOOLS, ...HEROES]) {
    test(`header to content gap on ${route} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route);
      const gap = await page.evaluate(() => {
        const f = document.querySelector(
          'main[data-variant="default"] > figure[data-variant="stacked"]',
        );
        return Math.round(
          f.nextElementSibling.getBoundingClientRect().top - f.getBoundingClientRect().bottom,
        );
      });
      if (TOOLS.includes(route)) expect(gap).toBe(width >= 1024 ? 40 : 32);
      else expect(gap).toBeGreaterThanOrEqual(48);
    });
  }
}

// The docs navigation stays stacked just below 74rem and becomes a
// separate column exactly at the breakpoint.
for (const width of [1183, 1184]) {
  test('reference navigation geometry at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/docs/');
    await expect(page.locator('body[data-active="docs"]')).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    const found = await page.evaluate(layoutAudit);
    const spacing = found.filter(({ rule }) => rule === 'section');
    expect(spacing, JSON.stringify(spacing, null, 1)).toEqual([]);
  });
}
