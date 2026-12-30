import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withScorecard } from '../src/scorecard.js';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const content = { name: 'Example', source: 'example', domain: 'example.com', brand: { primary: '#403aba' } };
const render = withScorecard(() => assert.fail('unexpected route'), { content });
const rows = [
  { domain: 'alpha.example', sent: 1234567, confirmed: 80, pending: 20, intakeMs: [98765] },
  { domain: 'averylongdomainwithoutbreakpoints.example' },
];
const response = await render(new Request('https://private.example.com/scorecard'), {
  LEADS: { fetch: async () => Response.json(rows) },
});
const html = await response.text();

// Measure text, not just the cell boxes. A badge rule once turned each metric
// into a 30px inline grid whose text painted over the adjacent columns.
function checkGeometry(table) {
  const region = table.parentElement;
  const headers = [...table.tHead.rows[0].cells];
  const bounds = headers.map(cell => cell.getBoundingClientRect());
  const problems = [];
  if (document.documentElement.scrollWidth > innerWidth) problems.push('page overflow');
  for (const row of table.rows) {
    if (row.cells.length !== headers.length) problems.push('missing column');
    for (const cell of row.cells) {
      const box = cell.getBoundingClientRect();
      const col = bounds[cell.cellIndex];
      const at = [row.rowIndex, cell.cellIndex];
      if (getComputedStyle(cell).display !== 'table-cell' ||
          Math.abs(col.left - box.left) > 1 || Math.abs(col.right - box.right) > 1) {
        problems.push(['misaligned cell', ...at]);
      }
      const range = document.createRange();
      range.selectNodeContents(cell);
      const lines = [...range.getClientRects()];
      if (!lines.length || lines.some(line => line.left < box.left - 1 || line.right > box.right + 1 ||
          line.top < box.top - 1 || line.bottom > box.bottom + 1)) problems.push(['text overflow', ...at]);
    }
  }
  const left = region.getBoundingClientRect().left + region.clientLeft;
  if (Math.abs(bounds[0].left - left) > 1) problems.push('domain scrolled away');
  if (bounds.slice(1).some(col => col.width > left + region.clientWidth - bounds[0].right + 1)) {
    problems.push('column cannot fit beside domain');
  }
  if (region.scrollLeft > 0 && bounds.at(-1).right > left + region.clientWidth + 1) problems.push('last column clipped');
  return problems;
}

test('scorecard keeps native headers and readable, keyboard-scrollable metrics', async t => {
  // Test native arrow-key movement without racing a pending scroll animation
  // when changing the heading and jumping to the other end of the table.
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-smooth-scrolling'],
  });
  t.after(() => browser.close());
  for (const width of [320, 410, 900, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + ' ' + colorScheme, async t => {
      const page = await browser.newPage({ offline: true, viewport: { width, height: 844 }, colorScheme, reducedMotion: 'reduce' });
      t.after(() => page.close());
      page.setDefaultTimeout(5000);
      await page.setContent(html);
      const table = page.getByRole('table', { name: 'Per domain' });
      assert.equal(await table.locator('thead th[scope="col"]').count(), 14);
      assert.equal(await table.locator('tbody th[scope="row"]').count(), rows.length);
      assert.deepEqual(await table.evaluate(checkGeometry), []);
      const region = page.getByRole('region', { name: 'Per domain' });
      await region.scrollIntoViewIfNeeded();
      await page.locator('main').evaluate(el => el.focus({ preventScroll: true }));
      await page.keyboard.press('Tab');
      assert.ok(await region.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'));
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.activeElement.scrollLeft > 0);

      // Include an unbroken label as well as the real multi-word headings.
      await table.getByRole('columnheader').last().evaluate(el => {
        el.textContent = 'Extended measurement of EndToEndProcessingLatencyWithoutSpaces';
      });
      const end = await region.evaluate(el => {
        el.scrollLeft = el.scrollWidth;
        return el.scrollLeft;
      });
      assert.ok(end > 0);
      assert.deepEqual(await table.evaluate(checkGeometry), []);
      await page.keyboard.press('ArrowLeft');
      await page.waitForFunction(end => document.activeElement.scrollLeft < end, end);
      await page.keyboard.press('Tab');
      assert.ok(await region.evaluate(el => !el.matches(':focus-within')));
    });
  }
});
