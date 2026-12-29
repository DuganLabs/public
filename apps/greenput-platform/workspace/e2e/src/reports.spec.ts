import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockApi } from '../fixtures/api-shapes';

const dates = { from: '2025-01-01', to: '2025-12-31' };
const revenue = {
  ...dates,
  period: 'month',
  byPeriod: Array.from({ length: 12 }, (_, i) => ({
    period: '2025-' + String(i + 1).padStart(2, '0'),
    revenue: (i + 1) * 10000,
    job_count: 2,
  })),
  summary: { totalRevenue: 780000, jobCount: 24, averageJobValue: 32500 },
  byServiceType: [],
  topCustomers: [],
};
const empty = {
  ...revenue,
  byPeriod: [],
  summary: { totalRevenue: 0, jobCount: 0, averageJobValue: 0 },
};

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ context, baseURL, page }) => {
  const origin = new URL(baseURL!);
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(
    !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname),
    'Local synthetic reports only',
  );
  await context.routeWebSocket('**/*', (socket) => socket.close());
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin.origin
      ? route.continue()
      : route.abort(),
  );
  await mockApi(page, [
    ['/api/reports/revenue', { data: revenue }],
    [
      '/api/reports/pipeline',
      {
        data: {
          ...dates,
          byStatus: [],
          bySource: [],
          conversionRate: 0,
          avgTimeToConvert: null,
        },
      },
    ],
    ['/api/reports/campaigns', { data: { ...dates, campaigns: [] } }],
    ['/api/reports/technicians', { data: { ...dates, technicians: [] } }],
  ]);
});

async function box(locator: Locator) {
  return locator.evaluate(
    (el) => el.getBoundingClientRect().toJSON() as DOMRect,
  );
}

async function checkHeader(page: Page, phone: boolean) {
  const header = page.locator('[data-bn-route="reports"] > header');
  const title = header.getByRole('heading', { name: 'Reports' });
  await expect(title).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const lines = (el: Element) =>
    Math.round(
      el.getBoundingClientRect().height /
        parseFloat(getComputedStyle(el).lineHeight),
    );
  expect(await title.evaluate(lines)).toBe(1);
  expect(await header.locator('p').evaluate(lines)).toBeLessThanOrEqual(2);
  const bounds = await box(header);
  const description = await box(header.locator('p'));
  const range = page.getByTestId('reports-range');
  const period = page.getByTestId('reports-period');
  await expect(range).toHaveValue('12m');
  await expect(period).toHaveValue('month');
  if (phone) expect((await box(title)).width).toBeCloseTo(bounds.width, 0);
  for (const field of [range, period]) {
    const rect = await box(field);
    expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
    expect(rect.right).toBeLessThanOrEqual(bounds.right);
    expect(rect.height).toBeGreaterThanOrEqual(44);
    // A select clips its selected text without changing its own scrollWidth.
    const fits = await field.evaluate((el) => {
      const style = getComputedStyle(el);
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = style.fontSize + ' ' + style.fontFamily;
      const available =
        el.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      const label = el.querySelector('option:checked')?.textContent;
      return !!label && ctx.measureText(label).width <= available + 1;
    });
    expect(fits).toBe(true);
    if (phone) expect(rect.top).toBeGreaterThanOrEqual(description.bottom);
  }
  const first = await box(range);
  const second = await box(period);
  expect(first.right <= second.left || first.bottom <= second.top).toBe(true);

  // The document can fit while an inner scroller silently hides Technicians.
  const strip = page.getByRole('tablist', { name: 'Reports' });
  await expect(strip.getByRole('tab')).toHaveText([
    'Revenue',
    'Pipeline',
    'Campaigns',
    'Technicians',
  ]);
  const list = await box(strip);
  expect(list.top).toBeGreaterThanOrEqual(second.bottom);
  expect(list.right).toBeLessThanOrEqual(page.viewportSize()!.width);
  for (const tab of await strip.getByRole('tab').all()) {
    const rect = await box(tab);
    expect(rect.left).toBeGreaterThanOrEqual(list.left);
    expect(rect.right).toBeLessThanOrEqual(list.right);
    expect(rect.height).toBeGreaterThanOrEqual(44);
    expect(await tab.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  }
}

async function contentBottom(page: Page, phone: boolean) {
  return phone
    ? (await box(page.locator('[data-bn-shell-thumbbar]'))).top
    : page.viewportSize()!.height;
}

async function checkNavigation(page: Page, phone: boolean, rows: Locator) {
  if (!phone) {
    await page.getByTestId('shell-nav-settings').click();
    await expect(page.getByRole('group', { name: 'Theme' })).toBeVisible();
    return;
  }
  const selected = page.getByRole('tab', { selected: true });
  await selected.focus();
  const initial = await box(page.getByRole('tablist'));
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const header = await box(page.locator('[data-bn-shell-header]'));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(
    initial.top - header.bottom,
  );
  const footer = await box(page.locator('[data-bn-shell-thumbbar]'));
  const strip = await box(page.getByRole('tablist'));
  expect(strip.top).toBeGreaterThanOrEqual(header.bottom);
  expect(strip.bottom).toBeLessThan(footer.top);
  expect((await box(rows.last())).bottom).toBeLessThanOrEqual(footer.top);
  await expect(selected).toBeFocused();
  await expect(selected).toBeInViewport({ ratio: 1 });
  await page.getByRole('tab', { name: 'Technicians' }).tap();
  await expect(
    page.getByRole('tabpanel', { name: 'Technicians' }),
  ).toBeVisible();
}

for (const width of [320, 390, 430, 1440]) {
  const phone = width < 1024;
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`Reports ${width}px ${colorScheme}`, () => {
      test.use({
        viewport: { width, height: width === 320 ? 640 : 844 },
        colorScheme,
        hasTouch: phone,
        isMobile: phone,
      });

      test('keeps the full heading, filters, tabs and empty result in view', async ({
        page,
      }) => {
        await page.route('**/api/reports/revenue*', (route) =>
          route.fulfill({ json: { data: empty } }),
        );
        await page.goto('/reports');
        await expect(page.locator('[data-bn-summary]')).toContainText('$0');
        await checkHeader(page, phone);
        await expect(page.locator('[data-bn-bar-chart]')).toHaveCount(0);
        const status = page
          .getByRole('status')
          .filter({ hasText: 'No paid jobs' });
        await expect(status).toContainText('date range');
        expect((await box(status)).height).toBeLessThan(120);
        const bottom = await contentBottom(page, phone);
        expect((await box(status)).bottom).toBeLessThanOrEqual(bottom);

        const technicians = page.getByRole('tab', { name: 'Technicians' });
        await technicians.click();
        await expect(
          page.getByRole('tabpanel', { name: 'Technicians' }),
        ).toContainText('No technician data');
        await technicians.press('Home');
        const active = page.getByRole('tab', { selected: true });
        await expect(active).toHaveText('Revenue');
        await expect(active).toBeFocused();
        await active.press('ArrowRight');
        await expect(active).toHaveText('Pipeline');
        await active.press('End');
        await expect(technicians).toBeFocused();
        await expect(technicians).toHaveAttribute('aria-selected', 'true');
      });

      test('shows period amounts and keeps the focused tab and last row clear of both bars', async ({
        page,
      }) => {
        await page.goto('/reports');
        await expect(page.locator('[data-bn-summary]')).toContainText('$7,800');
        const chart = page.getByRole('table', { name: 'Revenue by period' });
        const rows = chart.locator('tbody tr');
        await expect(rows).toHaveCount(12);
        await expect(rows.first()).toContainText('2025-01');
        await expect(rows.last()).toContainText('$1,200');
        const tracks = chart.locator('[data-bn-bar-fill]');
        await expect(tracks).toHaveCount(12);
        expect((await box(tracks.first())).width).toBeGreaterThan(80);
        expect((await box(tracks.last())).width).toBeCloseTo(
          (await box(tracks.first())).width,
          0,
        );
        expect((await box(chart)).right).toBeLessThanOrEqual(width);
        expect(
          await chart
            .locator('td')
            .evaluateAll((cells) =>
              cells.every((cell) => cell.scrollWidth <= cell.clientWidth),
            ),
        ).toBe(true);
        await checkNavigation(page, phone, rows);
      });
    });
  }
}

test('shows the revenue failure instead of a chart', async ({ page }) => {
  await page.route('**/api/reports/revenue*', (route) =>
    route.fulfill({
      status: 500,
      json: { error: { message: 'Server error' } },
    }),
  );
  await page.goto('/reports');
  await expect(page.getByRole('alert')).toContainText('Could not load revenue');
  await expect(page.locator('[data-bn-bar-chart]')).toHaveCount(0);
});

test.describe('Authenticated appearance', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
    colorScheme: 'light',
  });

  test('More opens Settings and the theme follows navigation and reloads', async ({
    page,
  }) => {
    const theme = page.locator('fieldset[data-bn="appearance"]');
    async function visit(route: string) {
      await page.getByTestId('shell-menu-toggle').tap();
      await page.getByTestId('shell-mobile-nav-' + route).tap();
      await expect(page).toHaveURL(new RegExp('/' + route + '$'));
    }
    await page.goto('/reports');
    await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
    await expect(page.locator('[data-bn-app-footer]')).toHaveCount(0);
    await expect(theme).toHaveCount(0);
    await visit('settings');
    await expect(theme.getByRole('radio', { name: 'System' })).toBeChecked();
    await theme.locator('label[title="Dark"]').tap();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await visit('reports');
    await expect(theme).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await visit('settings');
    const dark = theme.getByRole('radio', { name: 'Dark' });
    await expect(dark).toBeChecked();
    await dark.press('ArrowLeft');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    const shell = page.locator('[data-bn-shell]');
    const light = await shell.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    await theme.locator('label[title="System"]').tap();
    await expect(shell).not.toHaveCSS('background-color', light);
    await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    expect(
      await page.evaluate(() => localStorage.getItem('bn:appearance')),
    ).toBeNull();
  });
});
