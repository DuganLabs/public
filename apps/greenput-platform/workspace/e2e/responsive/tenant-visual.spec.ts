/**
 * Check each tenant page for reflow, rhythm, target geometry and accessibility.
 * Keep Linux pixel checks for the shared chrome and the missing-page layout.
 * Check service-dependent pages against the actual published and empty states.
 */
/* eslint-disable playwright/no-conditional-in-test --
   One test sweeps every width and collects every failure before asserting. */
import { expect, test } from '@playwright/test';
import tenantWorker from '../../apps/tenant-site/src/index';
import { readCraft, readLabels } from './craft';
import { tenantStubEnv } from './tenant-env';
import { serveWorker, type WorkerServer } from './worker-server';

const axePath = 'node_modules/axe-core/axe.js';

const ROUTES = ['/', '/services', '/about', '/contact', '/no-such-page'];

const LAYOUT_WIDTHS = [320, 375, 390, 430, 768, 1280] as const;
const SHOT_WIDTHS = [320, 768, 1280] as const;
const SCHEMES = ['light', 'dark'] as const;

function slug(route: string): string {
  if (route === '/') return 'home';
  return route.replace(/^\//, '').replace(/\//g, '-');
}

test.describe('tenant visual contract', () => {
  test.describe.configure({ timeout: 300_000 });
  test.use({ bypassCSP: true });
  let server: WorkerServer;

  test.beforeAll(async () => {
    server = await serveWorker(tenantWorker, {
      hostname: 'demo.greenput.com',
      env: tenantStubEnv(),
    });
  });

  test.afterAll(async () => {
    await server?.close();
  });

  for (const route of ROUTES) {
    test(`${slug(route)} layout`, async ({ page }) => {
      const failures: string[] = [];
      for (const width of LAYOUT_WIDTHS) {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({
          colorScheme: 'light',
          reducedMotion: 'reduce',
        });
        await page.goto(server.origin + route, { waitUntil: 'load' });
        const overflow = await page.evaluate(() => {
          const root = document.documentElement;
          const offenders: string[] = [];
          const walk = (el: Element): void => {
            const cs = getComputedStyle(el);
            if (
              cs.overflowX !== 'visible' &&
              cs.overflowX !== 'clip' &&
              (cs.overflowX === 'auto' ||
                cs.overflowX === 'scroll' ||
                cs.overflowX === 'hidden')
            ) {
              return;
            }
            if (
              el.clientWidth > 0 &&
              el.scrollWidth > el.clientWidth + 1 &&
              cs.overflowX === 'visible'
            ) {
              const bn = el.getAttribute('data-bn');
              const text = (el.textContent ?? '')
                .trim()
                .replace(/\s+/g, ' ')
                .slice(0, 42);
              offenders.push(
                `${el.tagName.toLowerCase()}${bn ? `[data-bn="${bn}"]` : ''} ${el.scrollWidth}>${el.clientWidth} "${text}"`,
              );
            }
            if (offenders.length > 8) return;
            for (const child of el.children) walk(child);
          };
          walk(document.body);
          return {
            page:
              root.scrollWidth > window.innerWidth + 1
                ? root.scrollWidth - window.innerWidth
                : 0,
            offenders: offenders.slice(0, 8),
          };
        });
        if (overflow.page > 0) {
          failures.push(`${route} @${width} page overflow +${overflow.page}px`);
        }
        if (overflow.offenders.length) {
          failures.push(
            `${route} @${width} scrollWidth>clientWidth: ${overflow.offenders.join('; ')}`,
          );
        }
        const craft = await readCraft(page, width, 'all');
        for (const item of craft) failures.push(`${route} @${width} ${item}`);
        const labels = await readLabels(page);
        for (const label of labels) {
          const centered = label.textAlign === 'center' || label.delta <= 1;
          const tracking =
            label.letterSpacing === '0px' || label.letterSpacing === 'normal';
          if (
            label.lines !== 1 ||
            !centered ||
            label.textTransform !== 'none' ||
            !tracking ||
            label.whiteSpace !== 'nowrap' ||
            label.scrollWidth > label.clientWidth + 1
          ) {
            failures.push(
              `${route} @${width} label "${label.text}" lines=${label.lines} align=${label.textAlign} delta=${label.delta.toFixed(1)} transform=${label.textTransform} spacing=${label.letterSpacing} white=${label.whiteSpace} scroll=${label.scrollWidth} client=${label.clientWidth}`,
            );
          }
        }
      }

      await page.setViewportSize({ width: 1280, height: 900 });
      await page.emulateMedia({
        colorScheme: 'light',
        reducedMotion: 'reduce',
      });
      await page.goto(server.origin + route, { waitUntil: 'load' });
      await page.addScriptTag({ path: axePath });
      const lightAxe = await page.evaluate(async () => {
        const axe = (
          window as unknown as {
            axe: {
              run: (node: Document) => Promise<{
                violations: Array<{
                  id: string;
                  impact: string | null;
                  help: string;
                }>;
              }>;
            };
          }
        ).axe;
        const result = await axe.run(document);
        return result.violations
          .filter(
            (item) => item.impact === 'serious' || item.impact === 'critical',
          )
          .map((item) => {
            const sample = (
              item as { nodes?: Array<{ html?: string }> }
            ).nodes?.[0]?.html?.slice(0, 140);
            return `${item.impact} ${item.id}: ${item.help} :: ${sample ?? ''}`;
          });
      });
      if (lightAxe.length) {
        failures.push(`${route} axe light: ${lightAxe.join(' | ')}`);
      }

      await page.setViewportSize({ width: 320, height: 844 });
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await page.goto(server.origin + route, { waitUntil: 'load' });
      await page.addScriptTag({ path: axePath });
      const darkAxe = await page.evaluate(async () => {
        const axe = (
          window as unknown as {
            axe: {
              run: (node: Document) => Promise<{
                violations: Array<{
                  id: string;
                  impact: string | null;
                  help: string;
                }>;
              }>;
            };
          }
        ).axe;
        const result = await axe.run(document);
        return result.violations
          .filter(
            (item) => item.impact === 'serious' || item.impact === 'critical',
          )
          .map((item) => {
            const sample = (
              item as { nodes?: Array<{ html?: string }> }
            ).nodes?.[0]?.html?.slice(0, 140);
            return `${item.impact} ${item.id}: ${item.help} :: ${sample ?? ''}`;
          });
      });
      if (darkAxe.length) {
        failures.push(`${route} axe dark: ${darkAxe.join(' | ')}`);
      }

      expect(failures, failures.join('\n')).toEqual([]);
    });
  }

  for (const route of ['/about', '/no-such-page']) {
    test(`${slug(route)} screenshots`, async ({ page }) => {
      for (const scheme of SCHEMES) {
        await page.emulateMedia({
          colorScheme: scheme,
          reducedMotion: 'reduce',
        });
        for (const width of SHOT_WIDTHS) {
          await page.setViewportSize({
            width,
            height: width === 1280 ? 900 : 844,
          });
          await page.goto(server.origin + route, { waitUntil: 'load' });
          await page.evaluate(async () => {
            await document.fonts.ready;
          });
          await page.evaluate(() => window.scrollTo(0, 0));
          await expect
            .soft(page)
            .toHaveScreenshot(`${slug(route)}-${width}-${scheme}.png`, {
              animations: 'disabled',
              caret: 'hide',
              maxDiffPixelRatio: 0.02,
            });
        }
      }
    });
  }

  test('published choices and contact fallback agree across the storefront', async ({
    page,
  }) => {
    const priced = await serveWorker(tenantWorker, {
      hostname: 'demo.greenput.com',
      env: tenantStubEnv({ quote: true }),
    });
    try {
      for (const [width, colorScheme] of [
        [320, 'dark'],
        [1280, 'light'],
      ] as const) {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        for (const origin of [priced.origin, server.origin]) {
          const active = origin === priced.origin;
          await page.goto(origin + '/');
          const offers = page.locator('main a[href="/quote"]');
          expect((await offers.count()) > 0).toBe(active);
          await page.goto(origin + '/contact');
          const option = page.locator(
            'select[name="serviceType"] option[value="ev-charger-install"]',
          );
          await expect(option).toHaveCount(active ? 1 : 0);
        }
        for (const path of ['/services', '/quote']) {
          const choice = page.locator('main form[action="/quote/start"]');
          await page.goto(server.origin + path);
          await expect(choice).toHaveCount(0);
          await expect(
            page.locator('main a[href="/contact"]').first(),
          ).toBeVisible();
          await page.goto(priced.origin + path);
          await expect(choice).toHaveCount(1);
          await expect(choice.locator('input[name=flow]')).toHaveValue(
            'ev-charger-install',
          );
          const button = choice.getByRole('button', {
            name: 'Check pricing',
          });
          await expect(button).toBeVisible();
          await button.focus();
          await expect(button).toBeFocused();
          const spacing = await choice.evaluate((form) => {
            const heading = form.closest('li')!.querySelector('h2')!;
            return (
              form.getBoundingClientRect().top -
              heading.getBoundingClientRect().bottom
            );
          });
          expect(spacing).toBeGreaterThan(0);
        }
      }
    } finally {
      await priced.close();
    }
  });
});
