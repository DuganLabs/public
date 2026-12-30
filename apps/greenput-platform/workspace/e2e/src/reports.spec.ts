import { test, expect } from '@playwright/test';

test.use({
  serviceWorkers: 'block',
  ...(process.env['PLAYWRIGHT_CHANNEL']
    ? { channel: process.env['PLAYWRIGHT_CHANNEL'] }
    : {}),
});

const mockUser = {
  data: {
    user: {
      id: 'test-user-1',
      email: 'analyst@example.com',
      firstName: 'Test',
      lastName: 'User',
      role: 'owner',
      workspaceId: 'test-workspace-1',
    },
  },
};

const mockRevenue = {
  data: {
    period: 'month',
    from: '2026-01-01',
    to: '2026-12-31',
    byPeriod: Array.from({ length: 12 }, (_, i) => ({
      period: `2026-${String(i + 1).padStart(2, '0')}`,
      revenue: (i + 1) * 10000,
      job_count: i + 1,
    })),
    byServiceType: [],
    summary: { totalRevenue: 780000, jobCount: 78, averageJobValue: 10000 },
    topCustomers: [],
  },
};

const mockPipeline = {
  data: {
    from: '2025-04-01',
    to: '2026-04-01',
    byStatus: [
      { status: 'new', count: 15 },
      { status: 'converted', count: 5 },
    ],
    bySource: [],
    conversionRate: 33,
    avgTimeToConvert: 5.2,
  },
};

test.describe('Reports Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => {
      const url = route.request().url();
      if (url.includes('/api/auth/me')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockUser),
        });
      }
      if (url.includes('/api/reports/revenue')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockRevenue),
        });
      }
      if (url.includes('/api/reports/pipeline')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockPipeline),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: null }),
      });
    });
  });

  test('should display the reports page', async ({ page }) => {
    await page.goto('/reports', { waitUntil: 'load', timeout: 30000 });
    await expect(page.locator('h1')).toContainText('Reports', {
      timeout: 15000,
    });
  });

  for (const width of [410, 1440]) {
    test(`shows a readable status instead of a blank Revenue chart at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 852 });
      await page.route('**/api/reports/revenue**', (route) =>
        route.fulfill({
          json: {
            data: {
              ...mockRevenue.data,
              byPeriod: [],
              summary: { totalRevenue: 0, jobCount: 0, averageJobValue: 0 },
            },
          },
        }),
      );
      await page.goto('/reports');
      await expect(page.getByTestId('reports-range')).toHaveValue('12m');
      await expect(page.getByTestId('reports-period')).toHaveValue('month');
      const panel = page.getByRole('tabpanel', { name: 'Revenue' });
      const status = panel.getByRole('status');
      await expect(status).toContainText(/no paid jobs/i);
      await expect(status).toBeInViewport({ ratio: 1 });
      await expect(
        panel.getByRole('table', { name: 'Revenue by period' }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    });
  }

  for (const width of [320, 393, 768, 1440]) {
    test(`keeps the heading and controls readable at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 852 });
      await page.goto('/reports');
      const title = page.getByRole('heading', { name: 'Reports', level: 1 });
      const range = page.getByRole('combobox', { name: 'Date range' });
      const period = page.getByRole('combobox', { name: 'Aggregation period' });
      await expect(title).toBeVisible();
      await expect(period).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      // The text can match even when the browser splits it mid-word.
      const lines = await title.evaluate((heading) => {
        const text = document.createRange();
        text.selectNodeContents(heading);
        return new Set(Array.from(text.getClientRects(), (r) => r.top)).size;
      });
      expect(lines).toBe(1);
      const header = page.locator('[data-bn-list-route] > header');
      const description = await header.locator('p').boundingBox();
      const bounds = await header.boundingBox();
      for (const control of [range, period]) {
        const box = await control.boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(box!.x).toBeGreaterThanOrEqual(bounds!.x);
        expect(box!.x + box!.width).toBeLessThanOrEqual(
          bounds!.x + bounds!.width + 1,
        );
        if (width < 600) {
          expect(box!.y).toBeGreaterThanOrEqual(
            description!.y + description!.height,
          );
        } else {
          expect(box!.x).toBeGreaterThanOrEqual(
            description!.x + description!.width,
          );
        }
      }
      const tabs = page.getByRole('tablist');
      await expect(tabs.getByRole('tab')).toHaveCount(4);
      expect(
        await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await range.click();
      await page.getByRole('option', { name: 'Last 30 days' }).click();
      await period.click();
      await page.getByRole('option', { name: 'Quarterly' }).click();
      await expect(range).toHaveText('Last 30 days');
      await expect(period).toHaveText('Quarterly');
      await expect(page.getByTestId('reports-range')).toHaveValue('30d');
      await expect(page.getByTestId('reports-period')).toHaveValue('quarter');
      const technicians = tabs.getByRole('tab', { name: 'Technicians' });
      await technicians.click();
      await expect(technicians).toHaveAttribute('aria-selected', 'true');
    });
  }

  test('fills the final line of the metric summary on a phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/reports');
    const metrics = page.locator('[data-bn-summary="metrics"]');
    const cards = metrics.locator('[data-bn-summary-card]');
    await expect(cards).toHaveCount(3);
    const row = await metrics.boundingBox();
    const last = await cards.last().boundingBox();
    expect(last?.width).toBe(row?.width);
  });

  for (const [width, colorScheme] of [
    [320, 'dark'],
    [1440, 'light'],
  ] as const) {
    test(`pairs the revenue amounts and job counts with a shared scale at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 852 });
      await page.emulateMedia({ colorScheme });
      await page.goto('/reports');
      const table = page.getByRole('table', { name: 'Revenue by period' });
      const rows = table.locator('tbody tr');
      await expect(rows).toHaveCount(12);
      await expect(rows.first()).toContainText('1 job');
      await expect(rows.first()).toContainText('$100');
      await expect(rows.last()).toContainText('12 jobs');
      await expect(rows.last()).toContainText('$1,200');
      const scales = await table.locator('progress').evaluateAll((nodes) =>
        nodes.map((node) => {
          const track = node as HTMLProgressElement;
          return {
            max: track.max,
            value: track.value,
            width: track.getBoundingClientRect().width,
          };
        }),
      );
      expect(scales).toHaveLength(12);
      const first = scales[0]!;
      expect(first.width).toBeGreaterThan(60);
      for (const [i, track] of scales.entries()) {
        expect(track.value).toBe((i + 1) * 10000);
        expect(track.max).toBe(120000);
        expect(track.width).toBeCloseTo(first.width, 0);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await rows.last().scrollIntoViewIfNeeded();
      await expect(rows.last()).toBeInViewport();
    });
  }

  test('moves focus among the persistent Reports tabs with the keyboard', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 852 });
    await page.goto('/reports');
    const tabs = page.getByRole('tablist', { name: 'Reports' });
    const revenue = tabs.getByRole('tab', { name: 'Revenue' });
    const pipeline = tabs.getByRole('tab', { name: 'Pipeline' });
    const technicians = tabs.getByRole('tab', { name: 'Technicians' });
    await revenue.press('ArrowRight');
    await expect(pipeline).toBeFocused();
    await expect(
      page.getByRole('tabpanel', { name: 'Pipeline' }),
    ).toBeVisible();
    await pipeline.press('End');
    await expect(technicians).toBeFocused();
    await expect(technicians).toHaveAttribute('aria-selected', 'true');
    await technicians.press('Home');
    await expect(revenue).toBeFocused();
    await expect(revenue).toHaveAttribute('aria-selected', 'true');
  });

  test('the account action fits while a wider fallback wordmark is in use', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 852 });
    await page.goto('/reports');
    await page.addStyleTag({
      content: `:root { font-size: 200% !important; }
        [data-bn-shell-brand] { font-family: Verdana, "DejaVu Sans", sans-serif !important; }`,
    });
    const header = page.locator('[data-bn-shell-header]');
    const account = header.locator('[data-bn-shell-account]');
    await expect(account).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  });

  test('enlarged text leaves room for pipeline bars and all four tabs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 852 });
    await page.goto('/reports');
    await page.addStyleTag({
      content: ':root { font-size: 200% !important; }',
    });
    await page.getByRole('tab', { name: 'Pipeline' }).click();
    const stages = page.locator('[data-bn-funnel-bar]');
    await expect(stages).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready);
    expect(
      await stages.evaluateAll((bars) =>
        bars.every((bar) => bar.clientWidth > 0),
      ),
    ).toBe(true);
    expect(
      await page
        .getByRole('tab')
        .evaluateAll((tabs) =>
          tabs.every((tab) => tab.scrollWidth <= tab.clientWidth + 1),
        ),
    ).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  });

  test('should show error state when API fails', async ({ page }) => {
    await page.unrouteAll();
    await page.route('**/api/**', (route) => {
      const url = route.request().url();
      if (url.includes('/api/auth/me')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockUser),
        });
      }
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Server error' } }),
      });
    });

    await page.goto('/reports', { waitUntil: 'load', timeout: 30000 });
    // Page should still render even with API errors
    await expect(page.locator('h1')).toBeVisible({ timeout: 15000 });
  });
});
