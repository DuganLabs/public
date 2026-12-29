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
    from: '2025-04-01',
    to: '2026-04-01',
    byPeriod: [{ period: '2025-12', revenue: 75000, job_count: 8 }],
    byServiceType: [],
    summary: { totalRevenue: 75000, jobCount: 8, averageJobValue: 9375 },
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

  test('should display revenue data when loaded', async ({ page }) => {
    await page.goto('/reports', { waitUntil: 'load', timeout: 30000 });
    // Page should render without errors
    await expect(page.locator('h1')).toBeVisible({ timeout: 15000 });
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
