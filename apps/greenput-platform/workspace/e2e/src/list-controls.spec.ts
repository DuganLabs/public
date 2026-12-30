import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  contrastRatio,
  resolveColor,
} from '../../libs/shared/design/src/contrast';
import {
  inventoryResponse,
  mockApi,
  reviewRow,
  reviewsResponse,
  vehiclesResponse,
} from '../fixtures/api-shapes';

test.use({ serviceWorkers: 'block', hasTouch: true });

async function expectPageFits(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function expectIcon(host: Locator, name: string, count = 1) {
  const icons = host.locator(
    'svg[data-bn="icon"][aria-hidden="true"][focusable="false"]',
  );
  await expect(icons.locator(`use[href="#bn-icon-${name}"]`)).toHaveCount(
    count,
  );
  // A reference to a missing symbol still occupies an 18px box.
  const drawn = await icons.evaluateAll((nodes) =>
    nodes.every((node) => {
      const { width, height } = node.getBoundingClientRect();
      return (
        width === 18 &&
        height === 18 &&
        (node as SVGSVGElement).getBBox().width > 0
      );
    }),
  );
  expect(drawn).toBe(true);
}

const stats = {
  averageRating: 3,
  totalReviews: 1,
  byPlatform: [],
  ratingDistribution: [],
};
const request = {
  id: 'rr1',
  workspaceId: 'w1',
  customerId: 'c1',
  jobId: 'j1',
  channel: 'sms',
  status: 'pending',
  createdAt: '2026-01-01T12:00:00Z',
};

for (const { width, openRequests, filterStock } of [
  {
    width: 390,
    openRequests: (tab: Locator) => tab.tap(),
    filterStock: (label: Locator) => label.tap({ position: { x: 4, y: 3 } }),
  },
  {
    width: 1440,
    openRequests: (tab: Locator) => tab.press('Enter'),
    filterStock: (_label: Locator, checkbox: Locator) =>
      checkbox.press('Space'),
  },
]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`list icons and stock filter at ${width} in ${colorScheme}`, async ({
      page,
      context,
      baseURL,
    }) => {
      const origin = new URL(baseURL ?? 'about:blank');
      // Fixture data must never reach a deployed app.
      // eslint-disable-next-line playwright/no-skipped-test
      test.skip(
        !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname),
        'Local fixtures only',
      );
      await page.setViewportSize({ width, height: 880 });
      await page.emulateMedia({ colorScheme });
      await context.routeWebSocket('**/*', (socket) => socket.close());
      await context.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin.origin
          ? route.continue()
          : route.abort(),
      );
      await mockApi(page, [
        ['/api/reviews/stats', { data: stats }],
        [
          '/api/reviews/requests',
          { data: [request], meta: { total: 1, page: 1, perPage: 25 } },
        ],
        ['/api/reviews', reviewsResponse([reviewRow({ rating: 3 })])],
        ['/api/vehicles', vehiclesResponse()],
        ['/api/inventory', inventoryResponse()],
      ]);

      await page.goto('/reviews');
      const rating = page.getByRole('img', { name: '3 of 5 stars' });
      const monogram = page.locator('[data-bn-platform-icon]');
      await expect(monogram).toHaveText('G');
      await expectIcon(page.locator('[data-bn-stats-icon]'), 'star');
      await expectIcon(rating.locator('[data-bn-star="filled"]'), 'star', 3);
      await expectIcon(rating.locator('[data-bn-star="empty"]'), 'star', 2);
      const empty = rating.locator('[data-bn-star="empty"] svg').first();
      const ink = await empty.evaluate((el) => getComputedStyle(el).stroke);
      const paper = await page
        .locator('[data-bn-review-list] article')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      const colors = new Map([
        ['ink', ink],
        ['paper', paper],
      ]);
      expect(
        contrastRatio(
          resolveColor('ink', colors),
          resolveColor('paper', colors),
        ),
      ).toBeGreaterThanOrEqual(4.5);
      await expect(empty).toHaveCSS('fill', 'none');
      await expect(
        rating.locator('[data-bn-star="filled"] svg').first(),
      ).not.toHaveCSS('fill', 'none');
      await expectPageFits(page);

      await openRequests(page.getByRole('tab', { name: 'Requests' }));
      await expectIcon(
        page.locator('[data-bn-review-list] [data-bn-icon]'),
        'mail',
      );
      await expect(page.getByText(/Greenput does not send it/)).toBeVisible();
      await expectPageFits(page);

      await page.goto('/vehicles');
      await expectIcon(page.locator('[data-bn-vehicle-icon]'), 'truck');
      const status = page.getByRole('combobox', { name: 'Status for Van 1' });
      await expect(status).toBeVisible();
      const source = page.locator('select[data-bn-picker-control][inert]');
      await expect(source).toHaveCount(1);
      const previous = await source.inputValue();
      await status.focus();
      await status.press('Enter');
      await expect(status).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(status).toHaveAttribute('aria-expanded', 'false');
      await expect(status).toBeFocused();
      await expect(source).toHaveValue(previous);
      await expectPageFits(page);

      await page.goto('/inventory');
      const low = page.getByRole('checkbox', { name: 'Low stock only' });
      const label = page.locator('label').filter({ has: low });
      await expect(low).not.toBeChecked();
      expect((await label.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      const filtered = page.waitForRequest((req) => {
        const url = new URL(req.url());
        return (
          url.pathname === '/api/inventory' &&
          url.searchParams.get('lowStock') === 'true'
        );
      });
      await filterStock(label, low);
      await filtered;
      await expect(low).toBeChecked();
      await expectPageFits(page);
    });
  }
}
