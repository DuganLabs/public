import { test, expect } from '@playwright/test';

// Compact cards pair labels with a separate value column. Cells with
// code and extra narrow cells put the value below its label. Neither
// layout may run the two together ("StatusAccepted").
// /ai/ carries no table since its scorecard became prose.
const ROUTES = ['/compare/', '/docs/'];

for (const route of ROUTES) {
  for (const width of [320, 393]) {
    test(`restacked cell keys stay separate from values on ${route} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(route);
      const bad = await page.evaluate(() => {
        const out = [];
        let seen = 0;
        for (const key of document.querySelectorAll('main table td > b')) {
          const keyBox = key.getBoundingClientRect();
          if (!keyBox.width) continue;
          const range = document.createRange();
          range.setStartAfter(key);
          range.setEndAfter(key.parentElement.lastChild);
          const rects = [...range.getClientRects()].filter((r) => r.width > 0);
          if (!rects.length) continue;
          seen += 1;
          const sideBySide = getComputedStyle(key.parentElement).display === 'grid';
          if (sideBySide) {
            const left = Math.min(...rects.map((r) => r.left));
            if (left - keyBox.right < 7.5 || rects[0].top >= keyBox.bottom) {
              out.push(`${key.textContent.trim()}: misaligned or touching value`);
            }
          } else if (rects[0].top < keyBox.bottom - 1) {
            out.push(`${key.textContent.trim()}: value overlaps its label`);
          }
          // The next pair must stay distinct, even for multiline values.
          const next = key.parentElement.nextElementSibling;
          const nextKey = next && next.querySelector(':scope > b');
          if (nextKey && nextKey.getBoundingClientRect().width) {
            const within = sideBySide ? 0 : rects[0].top - keyBox.bottom;
            const between = nextKey.getBoundingClientRect().top - Math.max(...rects.map((r) => r.bottom));
            if (between < 8 || between <= within) {
              out.push(`${key.textContent.trim()}: ${Math.round(between)}px to next pair`);
            }
          }
        }
        return { seen, bad: out.slice(0, 5) };
      });
      expect(bad.seen, 'restacked keys measured').toBeGreaterThan(0);
      expect(bad.bad).toEqual([]);
    });
  }
}
