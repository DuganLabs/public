import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import { dashboardRouter } from './dashboard';

function makeEnv() {
  return {
    DB: {
      prepare: vi.fn().mockReturnValue({
        bind: vi.fn().mockReturnThis(),
        first: vi.fn().mockResolvedValue(null),
        all: vi.fn().mockResolvedValue({ results: [] }),
      }),
    },
    SESSIONS: {},
    ENVIRONMENT: 'development',
  };
}

function makeReq(path: string, workspaceId = 'ws-1') {
  const req = new Request(`https://api.greenput.com/api/dashboard${path}`);
  (req as unknown as Record<string, unknown>)['workspaceId'] = workspaceId;
  return req;
}

describe('dashboardRouter', () => {
  it('exports dashboardRouter with fetch', () => {
    expect(dashboardRouter).toBeDefined();
    expect(typeof dashboardRouter.fetch).toBe('function');
  });
});

describe('GET /api/dashboard/stats', () => {
  it('returns 200 with expected KPI shape', async () => {
    const env = makeEnv();
    const res = await dashboardRouter.fetch(makeReq('/stats'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Record<string, unknown> };
    expect(body.data).toHaveProperty('leads');
    expect(body.data).toHaveProperty('jobs');
    expect(body.data).toHaveProperty('revenue');
    expect(body.data).toHaveProperty('conversion');
    expect(body.data).toHaveProperty('activity');
  });

  it('returns zero values when DB returns null', async () => {
    const env = makeEnv();
    const res = await dashboardRouter.fetch(makeReq('/stats'), env);
    const body = (await res.json()) as {
      data: {
        leads: { thisMonth: number; growth: unknown };
        jobs: { active: number; dueThisWeek: number };
        revenue: { thisMonth: number; growth: unknown };
        conversion: { rate: number };
        activity: unknown[];
      };
    };
    expect(body.data.leads.thisMonth).toBe(0);
    expect(body.data.leads.growth).toBeNull();
    expect(body.data.jobs.active).toBe(0);
    expect(body.data.jobs.dueThisWeek).toBe(0);
    expect(body.data.revenue.thisMonth).toBe(0);
    expect(body.data.conversion.rate).toBe(0);
    expect(Array.isArray(body.data.activity)).toBe(true);
  });

  it('calculates lead growth when last month data exists', async () => {
    const env = makeEnv();
    (env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ total: 30, this_month: 20, last_month: 15 }) // leads
      .mockResolvedValueOnce({ active: 5, due_this_week: 2 }) // jobs
      .mockResolvedValueOnce({ this_month: 15000, last_month: 12000 }) // revenue
      .mockResolvedValueOnce({ total: 50, converted: 15 }); // conversion
    const res = await dashboardRouter.fetch(makeReq('/stats'), env);
    const body = (await res.json()) as { data: { leads: { growth: number } } };
    expect(body.data.leads.growth).toBe(33); // (20-15)/15*100 = 33.33 → 33
  });

  it('calculates revenue growth correctly', async () => {
    const env = makeEnv();
    (env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ total: 10, this_month: 10, last_month: 5 }) // leads
      .mockResolvedValueOnce({ active: 0, due_this_week: 0 }) // jobs
      .mockResolvedValueOnce({ this_month: 15000, last_month: 12000 }) // revenue
      .mockResolvedValueOnce({ total: 0, converted: 0 }); // conversion
    const res = await dashboardRouter.fetch(makeReq('/stats'), env);
    const body = (await res.json()) as {
      data: { revenue: { growth: number } };
    };
    expect(body.data.revenue.growth).toBe(25); // (15000-12000)/12000*100 = 25
  });

  it('calculates conversion rate correctly', async () => {
    const env = makeEnv();
    (env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ total: 0, this_month: 0, last_month: 0 }) // leads
      .mockResolvedValueOnce({ active: 0, due_this_week: 0 }) // jobs
      .mockResolvedValueOnce({ this_month: 0, last_month: 0 }) // revenue
      .mockResolvedValueOnce({ total: 50, converted: 15 }); // conversion
    const res = await dashboardRouter.fetch(makeReq('/stats'), env);
    const body = (await res.json()) as {
      data: { conversion: { rate: number } };
    };
    expect(body.data.conversion.rate).toBe(30); // 15/50*100 = 30
  });

  it('includes activity entries in response', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().all as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      results: [
        {
          id: 'a1',
          entity_type: 'lead',
          action: 'created',
          first_name: 'Jane',
          last_name: 'Smith',
        },
      ],
    });
    const res = await dashboardRouter.fetch(makeReq('/stats'), env);
    const body = (await res.json()) as { data: { activity: unknown[] } };
    expect(body.data.activity.length).toBe(1);
  });
});

describe('GET /api/dashboard/stats — reporting windows', () => {
  let fixture: SqliteD1;
  beforeEach(() => {
    fixture = createSqliteD1({
      files: [join(__dirname, '../../../../schema.sql')],
      sql: [
        `
        INSERT INTO workspaces(id, name) VALUES ('ws-1', 'Shop'), ('ws-2', 'Other');
        INSERT INTO users(id, workspace_id, email, first_name, last_name, role, password_hash)
          SELECT id, id, id || '@example.invalid', 'Sample', 'Owner', 'owner', '' FROM workspaces;
        INSERT INTO customers(id, workspace_id, first_name, last_name, created_by)
          SELECT id, id, 'Sample', 'Customer', id FROM workspaces;
        INSERT INTO leads(id, workspace_id, first_name, last_name, created_by)
          SELECT id, id, 'Sample', 'Customer', id FROM workspaces;
        INSERT INTO opportunities(id, workspace_id, lead_id, customer_id, title, created_by)
          SELECT id, id, id, id, 'Service', id FROM workspaces;
      `,
      ],
    });
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    fixture.close();
  });

  function job(
    paidAt: string | null,
    cents: number,
    status = 'paid',
    workspace = 'ws-1',
  ) {
    const id = crypto.randomUUID();
    fixture.raw
      .prepare(
        `
      INSERT INTO jobs(id, job_number, workspace_id, opportunity_id, customer_id, created_by,
        title, scheduled_start, scheduled_end, paid_at, total, status)
      VALUES (?,?,?,?,?,?,'Service','2028-01-01','2028-01-02',?,?,?)
    `,
      )
      .run(
        id,
        id,
        workspace,
        workspace,
        workspace,
        workspace,
        paidAt,
        cents,
        status,
      );
  }

  it('uses the observation time for all four cards, including the full 90-day lead window', async () => {
    const now = Date.parse('2028-04-01T12:34:56.123Z');
    vi.setSystemTime(now);
    const day = 86400000;
    const at = (offset: number) => new Date(now + offset).toISOString();
    const lead = fixture.raw
      .prepare(`INSERT INTO leads(id, workspace_id, first_name, last_name, created_by, status, created_at)
      VALUES (?, 'ws-1', 'Sample', 'Contact', 'ws-1', ?, ?)`);
    fixture.raw.prepare('UPDATE leads SET created_at = ?').run(at(-91 * day));
    for (const offset of [-90 * day - 1, -90 * day, -45 * day, -day, 0, 1]) {
      lead.run(
        String(offset),
        offset === -90 * day ? 'converted' : 'new',
        at(offset),
      );
    }
    for (const offset of [-day, day, 7 * day, 7 * day + 1]) {
      job(at(offset), 100, 'scheduled');
    }
    fixture.raw.exec('UPDATE jobs SET scheduled_end = paid_at, paid_at = NULL');
    const res = await dashboardRouter.fetch(makeReq('/stats'), {
      DB: fixture.db,
    });
    expect(await res.json()).toMatchObject({
      data: {
        leads: { thisMonth: 1, growth: 0 },
        jobs: { active: 4, dueThisWeek: 3 },
        conversion: { rate: 25 },
        revenue: { thisMonth: 0, growth: null },
      },
    });
  });

  async function marked() {
    const res = await dashboardRouter.fetch(makeReq('/stats'), {
      DB: fixture.db,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { revenue: { thisMonth: number; growth: number | null } };
    };
    return body.data.revenue;
  }

  it('includes a mark at the request instant but excludes future marks until their time arrives', async () => {
    const now = '2028-01-10T12:00:00.123Z';
    vi.setSystemTime(new Date(now));
    job('2028-01-10T12:00:00.124Z', 1999);
    job('2028-02-01T00:00:00.000Z', 40000);
    job(null, 50000);
    job('unknown', 60000);
    job(now, 70000, 'invoiced');
    job(now, 80000, 'paid', 'ws-2');
    expect(await marked()).toEqual({ thisMonth: 0, growth: null });
    job(now, 28001);
    expect(await marked()).toEqual({ thisMonth: 28001, growth: null });
    vi.setSystemTime(Date.now() + 1);
    expect(await marked()).toEqual({ thisMonth: 30000, growth: null });
    job('2027-12-01T00:00:00.000Z', 30000);
    expect(await marked()).toEqual({ thisMonth: 30000, growth: 0 });
  });

  it('compares against exactly the previous UTC month including leap day', async () => {
    vi.setSystemTime(new Date('2028-03-01T00:00:00.000Z'));
    job('2028-01-31T23:59:59.999Z', 90000);
    job('2028-02-01 00:00:00', 20000);
    job('2028-03-01T00:59:59.999+01:00', 10000);
    job('2028-02-29T18:00:00.000-06:00', 28001);
    expect(await marked()).toEqual({ thisMonth: 28001, growth: -7 });
  });
});

describe('dashboard stats logic', () => {
  describe('lead growth calculation', () => {
    it('calculates positive growth', () => {
      const thisMonth = 20;
      const lastMonth = 15;
      const growth = Math.round(((thisMonth - lastMonth) / lastMonth) * 100);
      expect(growth).toBe(33);
    });

    it('calculates negative growth', () => {
      const thisMonth = 10;
      const lastMonth = 15;
      const growth = Math.round(((thisMonth - lastMonth) / lastMonth) * 100);
      expect(growth).toBe(-33);
    });

    it('returns null when no previous month data', () => {
      const lastMonth = 0;
      const growth = lastMonth
        ? Math.round(((20 - lastMonth) / lastMonth) * 100)
        : null;
      expect(growth).toBeNull();
    });
  });

  describe('conversion rate calculation', () => {
    it('calculates percentage from converted/total', () => {
      const total = 50;
      const converted = 15;
      const rate = Math.round((converted / total) * 100);
      expect(rate).toBe(30);
    });

    it('returns 0 when no leads', () => {
      const total = 0;
      const rate = total ? Math.round((0 / total) * 100) : 0;
      expect(rate).toBe(0);
    });
  });
});
