import { afterEach, describe, expect, it } from 'vitest';
import { renderReportsRoute } from './reports.js';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../../test/helpers.js';

const REVENUE = {
  period: 'month',
  from: '2025-04-01',
  to: '2026-04-01',
  byPeriod: [
    { period: '2026-02', revenue: 100000, job_count: 4 },
    { period: '2026-03', revenue: 150000, job_count: 6 },
  ],
  byServiceType: [],
  summary: { totalRevenue: 250000, jobCount: 10, averageJobValue: 25000 },
  topCustomers: [
    {
      id: 'c1',
      first_name: 'Alex',
      last_name: 'Reed',
      company: 'Reed Co',
      revenue: 100000,
      job_count: 4,
    },
  ],
};

const NO_JOBS = {
  ...REVENUE,
  byPeriod: [],
  summary: { totalRevenue: 0, jobCount: 0, averageJobValue: 0 },
  topCustomers: [],
};

const PIPELINE = {
  from: '2025-04-01',
  to: '2026-04-01',
  byStatus: [
    { status: 'new', count: 30 },
    { status: 'contacted', count: 20 },
    { status: 'qualified', count: 10 },
    { status: 'converted', count: 6 },
  ],
  bySource: [],
  conversionRate: 20,
  avgTimeToConvert: 4.5,
};

describe('renderReportsRoute', () => {
  let dispose: (() => void) | null = null;
  afterEach(() => {
    dispose?.();
    dispose = null;
  });

  function mount(revenue = () => jsonResponse({ data: REVENUE })) {
    const fake = createFakeFetch();
    fake.respond('/api/reports/revenue', revenue);
    fake.respond('/api/reports/pipeline', () =>
      jsonResponse({ data: PIPELINE }),
    );
    fake.respond('/api/reports/campaigns', () =>
      jsonResponse({ data: { from: '', to: '', campaigns: [] } }),
    );
    fake.respond('/api/reports/technicians', () =>
      jsonResponse({ data: { from: '', to: '', technicians: [] } }),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderReportsRoute(deps);
    dispose = () => {
      view.dispose();
      view.element.remove();
    };
    document.body.append(view.element);
    return view.element;
  }

  it('shows the revenue totals, period amounts and job counts on a shared scale', async () => {
    const root = mount();
    await tick();

    const cards = root.querySelectorAll('[data-bn-summary-card] dd');
    expect(cards[0]?.textContent).toBe('$2,500');
    expect(cards[1]?.textContent).toBe('10');
    expect(cards[2]?.textContent).toBe('$250');
    const table = root.querySelector('[data-bn-table-wrap="comparison"] table');
    expect(table?.querySelector('caption')?.textContent).toBe(
      'Revenue by period',
    );
    const rows = table?.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows?.[0]?.textContent).toContain('2026-02');
    expect(rows?.[0]?.textContent).toContain('4 jobs');
    expect(rows?.[0]?.textContent).toContain('$1,000');
    const tracks = table?.querySelectorAll('progress');
    expect(tracks?.[0]?.getAttribute('value')).toBe('100000');
    expect(tracks?.[0]?.getAttribute('max')).toBe('150000');
    expect(tracks?.[1]?.getAttribute('max')).toBe('150000');
    expect(root.querySelector('[data-bn-empty]')).toBeNull();
  });

  it('replaces an empty chart with a paid-job status and keeps the zero metrics', async () => {
    const root = mount(() => jsonResponse({ data: NO_JOBS }));
    await tick();

    const values = Array.from(
      root.querySelectorAll('dd'),
      (dd) => dd.textContent,
    );
    expect(values).toEqual(['$0', '0', '$0']);
    expect(root.querySelector('[role="status"]')?.textContent).toContain(
      'No paid jobs in this date range.',
    );
    expect(root.querySelector('[data-bn-table-wrap="comparison"]')).toBeNull();
  });

  it('distinguishes zero-value paid jobs and keeps their customer breakdown', async () => {
    const root = mount(() =>
      jsonResponse({
        data: {
          ...NO_JOBS,
          summary: { ...NO_JOBS.summary, jobCount: 4 },
          byPeriod: [{ period: '2026-02', revenue: 0, job_count: 4 }],
          topCustomers: REVENUE.topCustomers.map((c) => ({ ...c, revenue: 0 })),
        },
      }),
    );
    await tick();

    expect(root.querySelector('[role="status"]')?.textContent).toContain(
      'Revenue was $0 for this date range.',
    );
    expect(root.querySelector('[data-bn-table-wrap="comparison"]')).toBeNull();
    expect(root.querySelector('table')?.textContent).toContain('Reed Co');
  });

  it('does not describe a missing breakdown as zero when the summary has revenue', async () => {
    const root = mount(() =>
      jsonResponse({ data: { ...REVENUE, byPeriod: [] } }),
    );
    await tick();

    expect(root.querySelector('[role="status"]')?.textContent).toContain(
      'No revenue breakdown available',
    );
    expect(root.querySelector('dd')?.textContent).toBe('$2,500');
  });

  it('clears the old empty result while loading another range and on error', async () => {
    let failed = false;
    const root = mount(() =>
      failed
        ? jsonResponse({ error: { message: 'Unavailable' } }, { status: 503 })
        : jsonResponse({ data: NO_JOBS }),
    );
    await tick();
    expect(root.querySelector('[data-bn-empty]')).not.toBeNull();

    failed = true;
    const range = root.querySelector<HTMLSelectElement>(
      '[data-testid="reports-range"]',
    );
    if (!range) throw new Error('Missing date range selector');
    range.value = '30d';
    range.dispatchEvent(new Event('change'));
    await Promise.resolve();
    expect(root.querySelector('[role="status"]')?.textContent).toContain(
      'Loading revenue',
    );
    expect(root.querySelector('[data-bn-empty]')).toBeNull();
    await tick();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not load revenue',
    );
    expect(root.querySelector('[data-bn-empty]')).toBeNull();
  });

  it('switches to the pipeline tab and renders the funnel', async () => {
    const root = mount();
    await tick();
    (
      root.querySelector(
        '[data-testid="reports-tab-pipeline"]',
      ) as HTMLButtonElement
    ).click();
    await tick();
    await tick();

    const funnel = root.querySelector('[data-bn-funnel]');
    expect(funnel).not.toBeNull();
    const stages = root.querySelectorAll('[data-bn-funnel-stage]');
    expect(stages).toHaveLength(4);
  });
});
