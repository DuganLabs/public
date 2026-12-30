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
      email: 'test@greenput.com',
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
      const panel = page.locator('[data-bn-report-panel]');
      const status = panel.getByRole('status');
      await expect(status).toContainText(/no paid jobs/i);
      await expect(status).toBeInViewport({ ratio: 1 });
      await expect(panel.getByRole('img')).toHaveCount(0);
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
      const range = page.getByTestId('reports-range');
      const period = page.getByTestId('reports-period');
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
      await range.selectOption('30d');
      await period.selectOption('quarter');
      await expect(range).toHaveValue('30d');
      await expect(period).toHaveValue('quarter');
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

  for (const width of [320, 1440]) {
    test(`scales revenue on a single baseline at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 852 });
      await page.goto('/reports');
      const chart = page.getByRole('img', { name: 'Revenue by period' });
      const bars = chart.locator('[data-bn-bar-fill]');
      await expect(bars).toHaveCount(12);
      await page.evaluate(() => document.fonts.ready);
      const boxes = await bars.evaluateAll((nodes) =>
        nodes.map((bar) => {
          const { bottom, height } = bar.getBoundingClientRect();
          return { bottom, height };
        }),
      );
      const peak = boxes[11]!;
      expect(peak.height).toBeGreaterThan(100);
      for (const [i, bar] of boxes.entries()) {
        expect(Math.abs(bar.bottom - peak.bottom)).toBeLessThan(1);
        expect(
          Math.abs(bar.height - (peak.height * (i + 1)) / 12),
        ).toBeLessThan(1);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    });
  }

  test('the revenue chart scrolls by keyboard on a phone-sized screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 852 });
    await page.goto('/reports');
    const chart = page.getByRole('img', { name: 'Revenue by period' });
    const last = chart.getByText('2026-12');
    await expect(last).toBeAttached();
    await chart.focus();
    await chart.press('ArrowRight');
    await expect
      .poll(() => chart.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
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
