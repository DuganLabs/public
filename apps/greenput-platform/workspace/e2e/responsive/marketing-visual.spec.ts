/**
 * Visual and layout gate for every greenput.com route.
 *
 * Shared shell, calls to action, and decoded product imagery at phone and desktop.
 * Full-page screenshots are available with --update-snapshots=all.
 * Overflow and metric labels: 320, 375, 390, 430, 768, 1280.
 * "Best practices" must stay one centered line at 320 — a wrap or a
 * left-aligned second line fails this test.
 * axe: serious and critical violations block the route.
 */
/* eslint-disable playwright/no-conditional-in-test, playwright/valid-title --
   Titles are the route slug. The rule only accepts a string literal. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { readCraft, readLabels } from './craft';
import marketingWorker from '../../apps/marketing/src/worker/index';
import { GUIDES } from '../../apps/marketing/src/worker/geo/guides';
import { serveWorker, type WorkerServer } from './worker-server';

const axePath = 'node_modules/axe-core/axe.js';

const ROUTES = [
  '/',
  '/features',
  '/pricing',
  '/contact',
  '/about',
  '/technology',
  '/ai',
  '/investors',
  '/privacy',
  '/terms',
  ...GUIDES.map((guide) => guide.path),
  '/no-such-page',
];

const LAYOUT_WIDTHS = [320, 375, 390, 430, 768, 1280] as const;
const CONTRACTS: Record<string, { screenshot: string; action?: string }> = {
  '/': { screenshot: 'jobs', action: '/contact' },
  '/features': { screenshot: 'today' },
  '/about': { screenshot: 'scheduling-week', action: '/contact' },
  '/ai': {
    screenshot: 'scheduling-week',
    action: 'https://app.greenput.com/onboarding',
  },
};
const SHOT_WIDTHS = [320, 768, 1280] as const;
const SCHEMES = ['light', 'dark'] as const;

function slug(route: string): string {
  if (route === '/') return 'home';
  return route.replace(/^\//, '').replace(/\//g, '-');
}

async function visit(
  page: Page,
  url: string,
  width: number,
  colorScheme: (typeof SCHEMES)[number],
): Promise<void> {
  await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
  await page.goto(url, { waitUntil: 'load' });
}

async function readAxe(page: Page, source: string): Promise<string[]> {
  // Run the trusted local audit through Playwright while the page retains its CSP.
  await page.evaluate(source);
  return page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: {
        run: (node: Document) => Promise<{
          violations: Array<{
            id: string;
            impact: string | null;
            help: string;
            nodes: Array<{ html: string }>;
          }>;
        }>;
      };
    };
    const { violations } = await axe.run(document);
    return violations
      .filter(({ impact }) => impact === 'serious' || impact === 'critical')
      .map(
        ({ impact, id, help, nodes }) =>
          `${impact} ${id}: ${help} :: ${nodes[0]?.html.slice(0, 140) ?? ''}`,
      );
  });
}

async function checkShell(page: Page, phone: boolean): Promise<void> {
  const header = page.getByRole('banner');
  const footer = page.getByRole('contentinfo');
  const main = page.getByRole('main');
  const primary = header.getByRole('navigation', { name: 'Primary' });
  const menu = primary.getByRole('button', { name: 'Menu' });

  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(
    footer.getByRole('navigation', { name: 'Footer' }),
  ).toBeVisible();
  for (const landmark of [header, footer]) {
    const brand = landmark.getByRole('link', { name: 'GreenPut home' });
    await expect(brand).toHaveAttribute('href', '/');
    const mark = await brand.locator('svg').evaluate((svg) => {
      const use = svg.querySelector('use');
      const box = use?.getBBox();
      const rect = svg.getBoundingClientRect();
      return (
        !!box?.width &&
        !!box.height &&
        rect.width > 0 &&
        rect.height > 0 &&
        use?.getAttribute('href') === '#i-greenput'
      );
    });
    expect(mark, 'Visible GreenPut mark in both shell landmarks').toBe(true);
  }

  if (!phone) {
    await expect(menu).toBeHidden();
    await expect(
      primary.getByRole('link', { name: 'Features' }),
    ).toHaveAttribute('href', '/features');
    await expect(
      primary.getByRole('link', { name: 'Get started' }),
    ).toHaveAttribute('href', 'https://app.greenput.com/onboarding');
    return;
  }

  const skip = page.getByRole('link', { name: 'Skip to content' });
  const panel = primary.locator('#site-menu');
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await expect(skip).toHaveAttribute('href', '#main');
  await expect(main).toHaveAttribute('id', 'main');
  await page.keyboard.press('Tab');
  await expect(
    header.getByRole('link', { name: 'GreenPut home' }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Tab');
  const features = panel.getByRole('link', { name: 'Features' });
  await expect(features).toBeFocused();
  await expect(features).toHaveAttribute('href', '/features');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(menu).toBeFocused();

  const tabbar = page.getByRole('navigation', { name: 'Main sections' });
  await expect(tabbar.getByRole('link', { name: 'Home' })).toHaveAttribute(
    'href',
    '/',
  );
}

async function checkContent(page: Page, route: string): Promise<void> {
  const main = page.getByRole('main');
  const contract = CONTRACTS[route];
  if (contract) {
    await expect(
      main.locator(`img[src="/screens/${contract.screenshot}.webp"]`).first(),
    ).toBeVisible();
  }
  if (contract?.action) {
    await expect(
      main.locator(`a[variant="accent"][href="${contract.action}"]`).first(),
    ).toBeVisible();
  }

  const issues = await main.evaluate(async (content) => {
    const images = [
      ...content.querySelectorAll<HTMLImageElement>('img[src^="/screens/"]'),
    ].filter((image) => image.getClientRects().length > 0);
    const frames = await Promise.all(
      images.map(async (image) => {
        try {
          image.loading = 'eager';
          await image.decode();
        } catch {
          return `Image failed to decode: ${image.getAttribute('src')}`;
        }
        const imageBox = image.getBoundingClientRect();
        const figure = image.closest('figure');
        const clipped =
          figure && /^(hidden|clip)$/.test(getComputedStyle(figure).overflowX);
        // A responsive crop can deliberately extend the image beyond its figure.
        const { left, right, top, bottom, width, height } = clipped
          ? figure.getBoundingClientRect()
          : imageBox;
        if (
          !image.alt.trim() ||
          !image.naturalWidth ||
          !image.naturalHeight ||
          width < 1 ||
          height < 1 ||
          left < -1 ||
          right > innerWidth + 1 ||
          imageBox.left >= right ||
          imageBox.right <= left ||
          imageBox.top >= bottom ||
          imageBox.bottom <= top
        ) {
          return `Image lacks a usable frame or name: ${image.getAttribute('src')} at ${innerWidth}px (bounds: ${left.toFixed(1)}→${right.toFixed(1)}, ${width.toFixed(1)}×${height.toFixed(1)}, alt: ${!!image.alt.trim()})`;
        }
        return null;
      }),
    );
    const out = frames.filter((item) => item !== null);
    for (const action of content.querySelectorAll<HTMLAnchorElement>(
      'a[variant="accent"]',
    )) {
      const { left, right, width, height } = action.getBoundingClientRect();
      if (
        !action.textContent?.trim() ||
        width < 44 ||
        height < 44 ||
        left < -1 ||
        right > innerWidth + 1
      ) {
        out.push(
          `Action lacks a usable frame or name: ${action.getAttribute('href')}`,
        );
      }
    }
    return out;
  });
  expect(issues, issues.join('\n')).toEqual([]);
}

test.describe('marketing visual contract', () => {
  test.describe.configure({ timeout: 300_000 });
  let server: WorkerServer;
  let axeSource: string;

  test.beforeAll(async () => {
    axeSource = await readFile(axePath, 'utf8');
    server = await serveWorker(marketingWorker, {
      hostname: 'greenput.com',
      assetsDir: join(process.cwd(), 'apps/marketing/assets'),
    });
  });

  test.afterAll(async () => {
    await server?.close();
  });

  for (const route of ROUTES) {
    test(slug(route), async ({ page }, testInfo) => {
      const failures: string[] = [];
      for (const width of LAYOUT_WIDTHS) {
        await visit(page, server.origin + route, width, 'light');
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
        const craft = await readCraft(page, width);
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
        if (route === '/technology' && width === 320) {
          const best = labels.find((label) => label.text === 'Best practices');
          if (!best) failures.push('Best practices label missing at 320');
        }
      }

      for (const scheme of SCHEMES) {
        const phone = scheme === 'dark';
        if (phone) await visit(page, server.origin + route, 320, scheme);
        await checkShell(page, phone);
        await checkContent(page, route);
        const violations = await readAxe(page, axeSource);
        if (violations.length) {
          failures.push(`${route} axe ${scheme}: ${violations.join(' | ')}`);
        }
      }

      expect(failures, failures.join('\n')).toEqual([]);

      // The existing snapshot refresh uses the CLI's "changed" preset.
      const update = testInfo.config.updateSnapshots;
      if (update !== 'all' && update !== 'changed') return;

      for (const scheme of SCHEMES) {
        for (const width of SHOT_WIDTHS) {
          await visit(page, server.origin + route, width, scheme);
          await page.evaluate(async () => {
            const images = [...document.images].map((image) => {
              image.loading = 'eager';
              return image.decode();
            });
            await Promise.allSettled([...images, document.fonts.ready]);
            window.scrollTo(0, 0);
          });
          const name = `${slug(route)}-${width}-${scheme}.png`;
          await expect.soft(page).toHaveScreenshot(name, {
            animations: 'disabled',
            caret: 'hide',
            maxDiffPixelRatio: 0.02,
          });
        }
      }
    });
  }
});
