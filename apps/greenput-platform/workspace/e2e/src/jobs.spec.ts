import { expect, test } from '@playwright/test';
import {
  emptyList,
  jobRow,
  jobsResponse,
  mockApi,
  opportunitiesResponse,
  scheduleResponse,
} from '../fixtures/api-shapes';

// Fixtures come from ../fixtures/api-shapes.ts — a D1 row through the API's own
// serializer. In production every Scheduled cell on this page read "Invalid
// Date" and the calendar had no events, because the API sent `scheduled_start`
// and the page reads `job.scheduledStart`. The old fixture here spelled it
// camelCase anyway and asserted only on the <h1>, so the suite stayed green.

/** Today, so the job lands inside the week the calendar opens on. */
function todayAt(hour: number): string {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

const START = todayAt(10);
const END = todayAt(12);

const ROW = jobRow({
  scheduled_start: START,
  scheduled_end: END,
  total: 265213,
});

function jobs() {
  return jobsResponse([ROW]);
}

test.describe('Jobs Page', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page, [
      ['/api/opportunities', opportunitiesResponse([])],
      // The calendar fetches its own week (GP-006); more specific path first.
      ['/api/jobs/schedule', scheduleResponse([ROW])],
      ['/api/jobs', jobs()],
    ]);
  });

  test('should display the jobs page with data', async ({ page }) => {
    await page.goto('/jobs', { waitUntil: 'load', timeout: 30000 });
    await expect(page.locator('h1')).toContainText('Jobs', { timeout: 15000 });
  });

  test('the Scheduled cell shows a real date, not "Invalid Date"', async ({
    page,
  }) => {
    await page.goto('/jobs', { waitUntil: 'load', timeout: 30000 });
    const row = page.locator('tbody tr').first();
    await expect(row).toContainText('#1001', { timeout: 15000 });
    await expect(row).not.toContainText('Invalid Date');
    // A month-and-day label ("Apr 10"), whatever the runner's locale.
    await expect(row).toContainText(/[A-Z][a-z]{2}\s\d{1,2}/);
    // 265213 cents.
    await expect(row).toContainText('$2,652');
  });

  test('the mobile week is a single named scroll region that shows its events', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 852 });
    await page.goto('/jobs');
    await page.getByTestId('jobs-view-calendar').press('Enter');
    const calendar = page.getByRole('region', { name: /\d{4}/ });
    await expect(calendar).toContainText('HVAC Installation');
    const frame = await calendar.evaluate((element) => {
      const host = element.parentElement;
      const bounds = element.getBoundingClientRect();
      return {
        outerBorder: host && getComputedStyle(host).borderWidth,
        innerBorder: getComputedStyle(element).borderWidth,
        fits: bounds.left >= 0 && bounds.right <= innerWidth,
        scrolls: element.scrollWidth > element.clientWidth,
      };
    });
    expect(frame).toEqual({
      outerBorder: '0px',
      innerBorder: '1px',
      fits: true,
      scrolls: true,
    });
    await calendar.press('ArrowRight');
    await expect
      .poll(() => calendar.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);
  });

  test.describe('New job from a future week', () => {
    test.use({ timezoneId: 'America/Los_Angeles' });

    test('uses the visible local week and recomputes the slot on reopen', async ({
      page,
    }) => {
      // Tuesday afternoon locally, already Wednesday in UTC.
      await page.clock.setFixedTime(new Date('2026-12-30T00:15:00Z'));
      await page.goto('/jobs');
      await page.getByTestId('jobs-view-calendar').press('Enter');
      await page.getByTestId('jobs-next-week').press('Enter');
      await expect(page).toHaveURL(/week=2027-01-03/);
      const start = page.getByTestId('jobs-form-scheduledStart');
      const end = page.getByTestId('jobs-form-scheduledEnd');
      await page.getByTestId('jobs-new').press('Enter');
      await expect(start).toHaveValue('2027-01-03T09:00');
      await expect(end).toHaveValue('2027-01-03T11:00');
      await page.getByRole('button', { name: 'Cancel' }).press('Enter');
      await page.getByTestId('jobs-today').press('Enter');
      await page.getByTestId('jobs-new').press('Enter');
      await expect(start).toHaveValue('2026-12-29T17:00');
      await expect(end).toHaveValue('2026-12-29T19:00');
      await page.getByRole('button', { name: 'Cancel' }).press('Enter');
    });
  });

  test('should show empty state when no jobs', async ({ page }) => {
    await mockApi(page, [
      ['/api/opportunities', opportunitiesResponse([])],
      ['/api/jobs/schedule', scheduleResponse([])],
      ['/api/jobs', emptyList],
    ]);
    await page.goto('/jobs', { waitUntil: 'load', timeout: 30000 });
    await expect(page.locator('h1')).toContainText('Jobs', { timeout: 15000 });
    await expect(page.locator('[data-bn-empty]').first()).toBeVisible({
      timeout: 15000,
    });
  });

  test('should navigate to jobs from dashboard', async ({ page }) => {
    await page.goto('/dashboard', { waitUntil: 'load', timeout: 30000 });
    await page.click('a[href="/jobs"]');
    await expect(page).toHaveURL(/\/jobs/);
  });
});
