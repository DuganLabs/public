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

  async function mountReports(revenue = REVENUE) {
    const fake = createFakeFetch();
    fake.respond('/api/reports/revenue', () => jsonResponse({ data: revenue }));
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
    await tick();
    await tick();
    await tick();
    return view.element;
  }

  it('shows revenue totals and readable period values on a common scale', async () => {
    const root = await mountReports();
    const cards = root.querySelectorAll('[data-bn-summary-card] dd');
    expect(cards[0]?.textContent).toBe('$2,500');
    expect(cards[1]?.textContent).toBe('10');
    expect(cards[2]?.textContent).toBe('$250');
    const chart = root.querySelector('[data-bn-bar-chart]');
    expect(chart?.querySelector('caption')?.textContent).toBe(
      'Revenue by period',
    );
    const rows = chart?.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows?.[0]?.textContent).toContain('2026-02');
    expect(rows?.[0]?.textContent).toContain('4 jobs');
    expect(rows?.[0]?.textContent).toContain('$1,000');
    const bars = chart?.querySelectorAll('[data-bn-bar-fill]');
    expect(bars?.[0]?.getAttribute('value')).toBe('100000');
    expect(bars?.[0]?.getAttribute('max')).toBe('150000');
    expect(bars?.[1]?.getAttribute('max')).toBe('150000');
    expect(root.querySelector('[data-bn-empty]')).toBeNull();
  });

  it('keeps zero totals and offers a different range instead of an empty chart', async () => {
    const root = await mountReports({
      ...REVENUE,
      byPeriod: [],
      summary: { totalRevenue: 0, jobCount: 0, averageJobValue: 0 },
      topCustomers: [],
    });
    expect(root.querySelector('[data-bn-summary-card] dd')?.textContent).toBe(
      '$0',
    );
    expect(root.querySelector('[data-bn-bar-chart]')).toBeNull();
    const empty = root.querySelector('[data-bn-empty][role="status"]');
    expect(empty?.textContent).toContain('No paid jobs');
    expect(empty?.textContent).toContain('date range');
  });

  it('switches to the pipeline tab and renders the funnel', async () => {
    const root = await mountReports();
    root
      .querySelector<HTMLButtonElement>('[data-testid="reports-tab-pipeline"]')
      ?.click();
    await tick();
    await tick();

    const funnel = root.querySelector('[data-bn-funnel]');
    expect(funnel).not.toBeNull();
    const stages = root.querySelectorAll('[data-bn-funnel-stage]');
    expect(stages).toHaveLength(4);
  });
});
