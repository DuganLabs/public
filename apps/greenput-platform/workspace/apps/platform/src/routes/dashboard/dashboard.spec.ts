import { afterEach, assert, describe, expect, it } from 'vitest';
import type { DashboardStats, Job } from '@greenput/shared/models';
import { renderDashboardRoute } from './dashboard.js';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../../test/helpers.js';

const STATS: DashboardStats = {
  leads: { thisMonth: 24, growth: 12 },
  jobs: { active: 8, dueThisWeek: 3 },
  // Integer cents, which is what /api/dashboard/stats returns: it is
  // SUM(jobs.total), and jobs.total is cents once migration 023 has run. This
  // fixture said 18450 and the tile asserted "$18,450" — the fixture was in
  // dollars and the reader agreed with it, so between them they hid that the
  // tile had no /100.
  revenue: { thisMonth: 1845000, growth: -5 },
  conversion: { rate: 64 },
  activity: [
    {
      id: '1',
      entity_type: 'lead',
      entity_id: '1',
      action: 'created',
      meta: null,
      created_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
      first_name: 'Mike',
      last_name: 'Torres',
    },
    {
      id: '2',
      entity_type: 'job',
      entity_id: '2',
      action: 'completed',
      meta: null,
      created_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      first_name: 'Sarah',
      last_name: 'Chen',
    },
  ],
};

describe('renderDashboardRoute', () => {
  let dispose: (() => void) | null = null;

  afterEach(() => {
    dispose?.();
    dispose = null;
  });

  it('renders 4 KPI cards and the activity list once stats arrive', async () => {
    const fake = createFakeFetch();
    fake.respond('/api/dashboard/stats', () => jsonResponse({ data: STATS }));
    const deps = buildTestDeps({ fetch: fake.fetch });

    const view = renderDashboardRoute(deps);
    dispose = view.dispose;

    document.body.append(view.element);
    await tick();
    await tick();

    const cards = view.element.querySelectorAll('[data-bn-kpi-card]');
    expect(cards).toHaveLength(4);
    expect(
      view.element.querySelector('[data-bn-kpi="leads"] dd')?.textContent,
    ).toBe('24');
    expect(
      view.element.querySelector('[data-bn-kpi="jobs"] dd')?.textContent,
    ).toBe('8');
    expect(
      view.element.querySelector('[data-bn-kpi="revenue"] dd')?.textContent,
    ).toBe('$18,450.00');
    expect(
      view.element.querySelector('[data-bn-kpi="conversion"] dd')?.textContent,
    ).toBe('64%');
    expect(
      view.element.querySelector('[data-bn-kpi="conversion"]')?.textContent,
    ).toContain('Leads from the last 90 days');
    expect(
      view.element.querySelector('[data-bn-kpi="jobs"]')?.textContent,
    ).toContain('3 overdue or due in the next 7 days');
    expect(
      view.element.querySelector('[data-bn-kpi="leads"]')?.textContent,
    ).toContain('Since month start (UTC).');

    const items = view.element.querySelectorAll('[data-bn-activity-item]');
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toMatch(/Lead created by Mike Torres/);
  });

  function todayJob(partial: Partial<Job>): Job {
    const now = new Date();
    return {
      id: 'j1',
      opportunityId: 'o1',
      customerId: 'c1',
      jobNumber: 'JOB-001',
      title: 'Panel upgrade',
      status: 'scheduled',
      address: { street: '1 Main', city: 'Town', state: 'CA', zip: '94000' },
      scheduledStart: now.toISOString(),
      scheduledEnd: now.toISOString(),
      lineItems: [],
      total: 250000,
      notes: '',
      createdAt: '2026-04-01T00:00:00Z',
      updatedAt: '2026-04-15T00:00:00Z',
      createdBy: 'u1',
      ...partial,
    };
  }

  it('links to the specific job and returns keyboard focus there after Finish removes its button', async () => {
    const fake = createFakeFetch();
    let job = todayJob({ status: 'in_progress' });
    fake.respond('/api/dashboard/stats', () => jsonResponse({ data: STATS }));
    fake.respond('/api/jobs/j1', () => {
      job = { ...job, status: 'completed' };
      return jsonResponse({ data: job });
    });
    fake.respond('/api/jobs', () => jsonResponse({ data: [job] }));
    const view = renderDashboardRoute(buildTestDeps({ fetch: fake.fetch }));
    dispose = view.dispose;
    document.body.append(view.element);
    await tick();
    await tick();
    const finish = view.element.querySelector<HTMLButtonElement>(
      '[data-testid="run-finish-j1"]',
    );
    assert(finish);
    finish.focus();
    finish.click();
    await tick();
    await tick();
    const row = view.element.querySelector('[data-bn-run-item]');
    const link = row?.querySelector('a[data-bn-row-link]');
    expect(link?.getAttribute('href')).toBe('/jobs/j1?from=today');
    expect(link?.textContent).toContain('Panel upgrade');
    expect(link?.textContent).toContain('JOB-001');
    expect(row?.querySelector('[data-bn-row-actions]')).toBeNull();
    expect(document.activeElement).toBe(link);
    expect(fake.calls.filter((call) => call.method === 'PATCH')).toHaveLength(
      1,
    );
  });

  /* GP-007. The run sheet is the screen a contractor has open on site, so
     the job's next step lives on it: Start on a scheduled job, Finish on a
     running one, and the sheet re-renders from the reloaded list. */
  it('puts Start / Finish on the run sheet and PATCHes the transition', async () => {
    let status: Job['status'] = 'scheduled';
    const fake = createFakeFetch();
    fake.respond('/api/dashboard/stats', () => jsonResponse({ data: STATS }));
    fake.respond('/api/jobs/j1', () => {
      status = 'in_progress';
      return jsonResponse({ data: todayJob({ status }) });
    });
    fake.respond('/api/jobs', () =>
      jsonResponse({
        data: [todayJob({ status })],
        meta: { total: 1, page: 1, perPage: 100 },
      }),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderDashboardRoute(deps);
    dispose = view.dispose;
    document.body.append(view.element);
    await tick();
    await tick();

    const start = view.element.querySelector(
      '[data-testid="run-start-j1"]',
    ) as HTMLElement | null;
    assert(start);
    expect(
      view.element.querySelector('[data-testid="run-finish-j1"]'),
    ).toBeNull();

    start.click();
    await tick();
    await tick();
    const patched = fake.calls.find(
      (call) => call.method === 'PATCH' && call.url.includes('/api/jobs/j1'),
    );
    expect(patched).toBeDefined();
    expect((patched?.body as { status: string }).status).toBe('in_progress');
    expect(typeof (patched?.body as { actualStart?: string }).actualStart).toBe(
      'string',
    );

    // Reloaded: the row now offers Finish and reads as on site.
    await tick();
    expect(
      view.element.querySelector('[data-testid="run-finish-j1"]'),
    ).not.toBeNull();
    expect(
      view.element.querySelector('[data-testid="run-start-j1"]'),
    ).toBeNull();
  });

  it('finishes a reopened job from the run sheet without replacing its recorded interval', async () => {
    const fake = createFakeFetch();
    const row = todayJob({
      status: 'in_progress',
      actualStart: '2026-04-07T10:00:00Z',
      actualEnd: '2026-04-07T11:00:00Z',
    });
    fake.respond('/api/dashboard/stats', () => jsonResponse({ data: STATS }));
    fake.respond('/api/jobs/j1', () =>
      jsonResponse({ data: { ...row, status: 'completed' } }),
    );
    fake.respond('/api/jobs', () => jsonResponse({ data: [row] }));
    const view = renderDashboardRoute(buildTestDeps({ fetch: fake.fetch }));
    dispose = view.dispose;
    document.body.append(view.element);
    await tick();
    await tick();
    const finish = view.element.querySelector<HTMLButtonElement>(
      '[data-testid="run-finish-j1"]',
    );
    assert(finish);
    finish.click();
    await tick();
    await tick();
    expect(fake.calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      status: 'completed',
    });
  });

  it('announces an unconfirmed Start once and lets the operator retry after a fresh read', async () => {
    const fake = createFakeFetch();
    let attempts = 0;
    let status: Job['status'] = 'scheduled';
    fake.respond('/api/dashboard/stats', () => jsonResponse({ data: STATS }));
    fake.respond('/api/jobs/j1', () => {
      if (++attempts === 1) {
        return jsonResponse(
          { error: { code: 'conflict', message: 'Internal detail' } },
          { status: 409 },
        );
      }
      status = 'in_progress';
      return jsonResponse({ data: todayJob({ status }) });
    });
    fake.respond('/api/jobs', () =>
      jsonResponse({
        data: [
          todayJob({ status, total: 28001 }),
          todayJob({ id: 'j2', jobNumber: 'JOB-002', status: 'paid' }),
        ],
      }),
    );
    const view = renderDashboardRoute(buildTestDeps({ fetch: fake.fetch }));
    dispose = view.dispose;
    document.body.appendChild(view.element);
    await tick();
    const sheet = view.element.querySelector(
      '[aria-labelledby="dash-runsheet"]',
    );
    assert(sheet);
    const alert = sheet.querySelector('[role="alert"]');
    const start = () => {
      const control = sheet.querySelector<HTMLButtonElement>(
        '[data-testid="run-start-j1"]',
      );
      assert(control);
      return control;
    };
    const button = start();
    button.focus();
    button.click();
    button.click();
    await tick();
    await tick();
    expect(alert?.textContent).toMatch(/confirm.*Start.*JOB-001/);
    expect(alert?.textContent).not.toContain('Internal detail');
    expect(alert?.hasAttribute('hidden')).toBe(false);
    expect(attempts).toBe(1);
    expect(
      fake.calls.filter(
        (c) => c.method === 'GET' && c.url.includes('/api/jobs'),
      ),
    ).toHaveLength(2);
    expect(start().matches(':disabled, [aria-disabled="true"]')).toBe(false);
    expect(document.activeElement).toBe(start());

    start().click();
    await tick();
    await tick();
    expect(attempts).toBe(2);
    expect(alert?.textContent).toBe('');
    expect(sheet.querySelector('[data-testid="run-finish-j1"]')).not.toBeNull();
    expect(sheet.querySelector('[data-bn-run-meta]')?.textContent).toContain(
      '$280.01',
    );
    expect(
      view.element.querySelector('[data-bn-need-value]')?.textContent,
    ).toBe('$280.01');
    expect(sheet.querySelector('[data-bn-status="paid"]')?.textContent).toBe(
      'Marked paid',
    );
  });

  it('withholds stale Finish actions when the update cannot be rechecked', async () => {
    const fake = createFakeFetch();
    let finished = false;
    fake.respond('/api/dashboard/stats', () => jsonResponse({ data: STATS }));
    fake.respond('/api/jobs/j1', () => {
      finished = true;
      return jsonResponse({ data: todayJob({ status: 'completed' }) });
    });
    fake.respond('/api/jobs', () =>
      finished
        ? jsonResponse({}, { status: 503 })
        : jsonResponse({ data: [todayJob({ status: 'in_progress' })] }),
    );
    const view = renderDashboardRoute(buildTestDeps({ fetch: fake.fetch }));
    dispose = view.dispose;
    document.body.appendChild(view.element);
    await tick();
    const finish = '[data-testid="run-finish-j1"]';
    const button = view.element.querySelector<HTMLButtonElement>(finish);
    assert(button);
    button.click();
    await tick();
    await tick();
    expect(view.element.querySelector('[role="alert"]')?.textContent).toMatch(
      /refresh/i,
    );
    expect(view.element.querySelector(finish)).toBeNull();
    expect(fake.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    expect(
      view.element.querySelector('[data-bn-kpi="jobs"] dd')?.textContent,
    ).toBe('8');
  });

  it('shows the value of jobs marked paid without asserting a payment or inventing an actor', async () => {
    const fake = createFakeFetch();
    const mark = {
      id: 'activity-1',
      entity_type: 'job',
      entity_id: 'j1',
      action: 'paid',
      meta: null,
      created_at: new Date().toISOString(),
      first_name: '',
      last_name: '',
    };
    fake.respond('/api/dashboard/stats', () =>
      jsonResponse({
        data: {
          ...STATS,
          revenue: { thisMonth: 28001, growth: null },
          activity: [
            mark,
            {
              ...mark,
              id: 'activity-2',
              first_name: 'Sample',
              last_name: 'Operator',
            },
          ],
        },
      }),
    );
    fake.respond('/api/jobs', () => jsonResponse({ data: [] }));
    const view = renderDashboardRoute(buildTestDeps({ fetch: fake.fetch }));
    dispose = view.dispose;
    await tick();
    const card = view.element.querySelector('[data-bn-kpi="revenue"]');
    expect(card?.getAttribute('aria-label')).toBe('Jobs marked paid');
    expect(card?.querySelector('dt')?.textContent).toBe('Jobs marked paid');
    expect(card?.querySelector('dd')?.textContent).toBe('$280.01');
    expect(card?.textContent).toContain(
      'Since month start (UTC). This status does not confirm a payment.',
    );
    expect(card?.querySelector('[data-bn-trend]')).toBeNull();
    const activity = view.element.querySelectorAll('[data-bn-activity-text]');
    expect(activity[0]?.textContent).toBe('Job marked paid');
    expect(activity[1]?.textContent).toBe('Job marked paid by Sample Operator');
  });

  it('keeps a zero marked value distinct from an invoiced job with unknown payment status', async () => {
    const fake = createFakeFetch();
    fake.respond('/api/dashboard/stats', () =>
      jsonResponse({
        data: {
          ...STATS,
          revenue: { thisMonth: 0, growth: null },
          activity: [],
        },
      }),
    );
    fake.respond('/api/jobs', () =>
      jsonResponse({ data: [todayJob({ status: 'invoiced', total: 30000 })] }),
    );
    const view = renderDashboardRoute(buildTestDeps({ fetch: fake.fetch }));
    dispose = view.dispose;
    await tick();
    expect(
      view.element.querySelector('[data-bn-kpi="revenue"] dd')?.textContent,
    ).toBe('$0.00');
    expect(
      view.element.querySelector('[data-bn-need-label]')?.textContent,
    ).toBe('invoiced, no paid mark');
    expect(
      view.element.querySelector('[data-bn-need-value]')?.textContent,
    ).toBe('$300.00');
  });

  it('flags a decrease in the value of jobs marked paid', async () => {
    const fake = createFakeFetch();
    fake.respond('/api/dashboard/stats', () => jsonResponse({ data: STATS }));
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderDashboardRoute(deps);
    dispose = view.dispose;

    await tick();
    await tick();

    const revenueMeta = view.element.querySelector(
      '[data-bn-kpi="revenue"] [data-bn-kpi-meta]',
    );
    expect(revenueMeta?.getAttribute('data-bn-trend')).toBe('down');
    expect(revenueMeta?.textContent).toMatch(/-5%/);
  });

  it('shows error state when fetch fails', async () => {
    const fake = createFakeFetch();
    fake.respond(
      '/api/dashboard/stats',
      () =>
        new Response(
          JSON.stringify({ error: { code: 'oops', message: 'kaboom' } }),
          { status: 500, headers: { 'content-type': 'application/json' } },
        ),
    );
    const deps = buildTestDeps({ fetch: fake.fetch });
    const view = renderDashboardRoute(deps);
    dispose = view.dispose;

    await tick();
    await tick();

    const status = view.element.querySelector('[role="status"]');
    expect(status?.hasAttribute('hidden')).toBe(false);
    expect(status?.textContent).toMatch(/Could not load/);
  });

  it("uses the user's first name in the greeting", async () => {
    const fake = createFakeFetch();
    fake.respond('/api/dashboard/stats', () => jsonResponse({ data: STATS }));
    const deps = buildTestDeps({ fetch: fake.fetch });
    deps.auth.setUser({
      id: 'u1',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      role: 'owner',
      workspaceId: 'w1',
    });
    const view = renderDashboardRoute(deps);
    dispose = view.dispose;

    expect(view.element.querySelector('header p')?.textContent).toBe(
      'Welcome back, Jane.',
    );
  });

  /* GP-062. "Week view" landed on the Jobs list; the calendar had no URL. */
  it('points "Week view" at the calendar, not the list', async () => {
    const fake = createFakeFetch();
    fake.respond('/api/dashboard/stats', () => jsonResponse({ data: STATS }));
    const view = renderDashboardRoute(buildTestDeps({ fetch: fake.fetch }));
    dispose = view.dispose;
    document.body.append(view.element);
    await tick();
    expect(
      view.element
        .querySelector('[data-testid="dashboard-open-calendar"]')
        ?.getAttribute('href'),
    ).toBe('/jobs?view=calendar');
  });
});
