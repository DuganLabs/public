import { resolve } from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  it,
  expect,
  onTestFinished,
  vi,
} from 'vitest';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import type { Env } from '../env';
import { INVOICE_CSP } from '@greenput/shared/documents';
import * as deposits from '../lib/deposits';
import { jobsRouter } from './jobs';
import { opportunitiesRouter } from './opportunities';

function makeEnv() {
  const firstMock = vi.fn().mockResolvedValue(null);
  const allMock = vi.fn().mockResolvedValue({ results: [] });
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } });
  const bindMock = vi
    .fn()
    .mockReturnValue({ first: firstMock, all: allMock, run: runMock });
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock });
  // A mocked batch just runs its statements in order. Atomicity and the
  // job_slots collision are exercised over the real schema further down.
  const batchMock = vi.fn(
    async (statements: Array<{ run: () => Promise<unknown> }>) => {
      const results = [];
      for (const s of statements) results.push(await s.run());
      return results;
    },
  );

  return {
    env: {
      DB: { prepare: prepareMock, batch: batchMock },
      SESSIONS: {},
      ENVIRONMENT: 'development',
    },
    firstMock,
    allMock,
    runMock,
    bindMock,
    prepareMock,
  };
}

function makeReq(
  path: string,
  init: RequestInit = {},
  workspaceId = 'ws-1',
  role = 'owner',
) {
  const req = new Request(`https://api.greenput.com/api/jobs${path}`, init);
  (req as unknown as Record<string, unknown>)['workspaceId'] = workspaceId;
  (req as unknown as Record<string, unknown>)['user'] = { id: 'user-1', role };
  return req;
}

function postReq(path: string, body: unknown) {
  return makeReq(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function patchReq(path: string, body: unknown) {
  return makeReq(path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('jobsRouter', () => {
  it('exports jobsRouter with fetch', () => {
    expect(jobsRouter).toBeDefined();
    expect(typeof jobsRouter.fetch).toBe('function');
  });
});

describe('GET /api/jobs', () => {
  it('returns 200 with empty list', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(makeReq('/'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: unknown[];
      meta: { total: number };
    };
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.meta).toHaveProperty('total');
  });

  it('returns job list with line items attached', async () => {
    const { env, allMock } = makeEnv();
    allMock
      .mockResolvedValueOnce({
        results: [
          {
            id: 'j1',
            job_number: '#1001',
            title: 'Panel Upgrade',
            status: 'scheduled',
          },
        ],
      })
      .mockResolvedValueOnce({ results: [] }); // line items
    const res = await jobsRouter.fetch(makeReq('/'), env);
    const body = (await res.json()) as {
      data: Array<{ lineItems: unknown[] }>;
    };
    expect(body.data.length).toBe(1);
    expect(body.data[0]?.lineItems).toBeDefined();
  });

  it('includes pagination meta', async () => {
    const { env, firstMock } = makeEnv();
    firstMock.mockResolvedValue({ total: 50 });
    const res = await jobsRouter.fetch(makeReq('/?page=2&perPage=10'), env);
    const body = (await res.json()) as {
      meta: { page: number; perPage: number; total: number };
    };
    expect(body.meta.page).toBe(2);
    expect(body.meta.perPage).toBe(10);
    expect(body.meta.total).toBe(50);
  });

  it('supports status filter', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(makeReq('/?status=completed'), env);
    expect(res.status).toBe(200);
  });

  it('supports search query filter', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(makeReq('/?q=panel'), env);
    expect(res.status).toBe(200);
  });

  it('attaches line items to jobs in list', async () => {
    const { env, allMock } = makeEnv();
    allMock
      .mockResolvedValueOnce({ results: [{ id: 'j1', job_number: '#1001' }] })
      .mockResolvedValueOnce({
        results: [
          {
            id: 'li1',
            job_id: 'j1',
            description: 'Labor',
            quantity: 2,
            unit_price: 100,
            total: 200,
          },
        ],
      });
    const res = await jobsRouter.fetch(makeReq('/'), env);
    const body = (await res.json()) as {
      data: Array<{ lineItems: unknown[] }>;
    };
    expect(body.data[0]?.lineItems).toHaveLength(1);
  });
});

describe('GET /api/jobs/:id', () => {
  it('returns 404 when job not found', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(makeReq('/nonexistent'), env);
    expect(res.status).toBe(404);
  });

  it('returns 200 with job and line items when found', async () => {
    const { env, firstMock, allMock } = makeEnv();
    firstMock.mockResolvedValue({
      id: 'j1',
      job_number: '#1001',
      title: 'Panel',
      status: 'scheduled',
    });
    allMock.mockResolvedValue({ results: [] });
    const res = await jobsRouter.fetch(makeReq('/j1'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { jobNumber: string; lineItems: unknown[] };
    };
    expect(body.data.jobNumber).toBe('#1001');
    expect(body.data.lineItems).toBeDefined();
  });

  it('includes line items in detail response', async () => {
    const { env, firstMock, allMock } = makeEnv();
    firstMock.mockResolvedValue({
      id: 'j1',
      job_number: '#1002',
      title: 'HVAC',
    });
    allMock.mockResolvedValue({
      results: [
        {
          id: 'li1',
          description: 'Labor',
          quantity: 3,
          unit_price: 80,
          total: 240,
        },
      ],
    });
    const res = await jobsRouter.fetch(makeReq('/j1'), env);
    const body = (await res.json()) as { data: { lineItems: unknown[] } };
    expect(body.data.lineItems).toHaveLength(1);
  });
});

describe('POST /api/jobs', () => {
  it.each(['invoiced', 'paid'])(
    'does not create a job as %s without billing actions',
    async (status) => {
      const { env, firstMock } = makeEnv();
      const res = await jobsRouter.fetch(
        postReq('/', {
          title: 'New job',
          opportunityId: '550e8400-e29b-41d4-a716-446655440000',
          customerId: '550e8400-e29b-41d4-a716-446655440001',
          status,
        }),
        env,
      );
      expect(res.status).toBe(409);
      expect(firstMock).not.toHaveBeenCalled();
      expect(env.DB.batch).not.toHaveBeenCalled();
    },
  );

  it('returns 400 when required fields missing', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(postReq('/', {}), env);
    expect(res.status).toBe(400);
  });

  it('returns 400 when title is missing', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(
      postReq('/', {
        opportunityId: '550e8400-e29b-41d4-a716-446655440000',
        customerId: '550e8400-e29b-41d4-a716-446655440001',
      }),
      env,
    );
    expect(res.status).toBe(400);
  });

  it('does not reserve a slot without an explicit appointment', async () => {
    const { env, firstMock } = makeEnv();
    firstMock.mockResolvedValueOnce({ fsm_owned: 0 });
    const res = await jobsRouter.fetch(
      postReq('/', {
        title: 'Panel Upgrade',
        opportunityId: '550e8400-e29b-41d4-a716-446655440000',
        customerId: '550e8400-e29b-41d4-a716-446655440001',
      }),
      env,
    );
    expect(res.status).toBe(400);
    expect(env.DB.batch).not.toHaveBeenCalled();
  });

  const appointment = {
    scheduledStart: '2027-03-04T09:00:00.000Z',
    scheduledEnd: '2027-03-04T10:00:00.000Z',
  };

  it('creates job and returns 201', async () => {
    const { env, firstMock, allMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({ fsm_owned: 0 })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'j-new',
        job_number: '#1001',
        title: 'Panel',
        status: 'scheduled',
      });
    allMock.mockResolvedValue({ results: [] });

    const res = await jobsRouter.fetch(
      postReq('/', {
        ...appointment,
        title: 'Panel Upgrade',
        opportunityId: '550e8400-e29b-41d4-a716-446655440000',
        customerId: '550e8400-e29b-41d4-a716-446655440001',
      }),
      env,
    );
    expect(res.status).toBe(201);
  });

  it('generates #1001 when no prior jobs exist', async () => {
    const { env, firstMock, allMock, bindMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({ fsm_owned: 0 })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'j-new',
        job_number: '#1001',
        title: 'Panel',
      });
    allMock.mockResolvedValue({ results: [] });

    await jobsRouter.fetch(
      postReq('/', {
        ...appointment,
        title: 'New Job',
        opportunityId: '550e8400-e29b-41d4-a716-446655440000',
        customerId: '550e8400-e29b-41d4-a716-446655440001',
      }),
      env,
    );
    const allCalls = bindMock.mock.calls.flat();
    expect(allCalls).toContain('#1001');
  });

  it('increments job number from last existing job', async () => {
    const { env, firstMock, allMock, bindMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({ fsm_owned: 0 })
      .mockResolvedValueOnce({ job_number: '#1005' })
      .mockResolvedValueOnce({
        id: 'j-new',
        job_number: '#1006',
        title: 'New',
      });
    allMock.mockResolvedValue({ results: [] });

    await jobsRouter.fetch(
      postReq('/', {
        ...appointment,
        title: 'New Job',
        opportunityId: '550e8400-e29b-41d4-a716-446655440000',
        customerId: '550e8400-e29b-41d4-a716-446655440001',
      }),
      env,
    );
    const allCalls = bindMock.mock.calls.flat();
    expect(allCalls).toContain('#1006');
  });

  it('inserts line items when provided', async () => {
    const { env, firstMock, allMock, runMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({ fsm_owned: 0 })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'j-new',
        job_number: '#1001',
        title: 'Job',
      });
    allMock.mockResolvedValue({ results: [] });

    await jobsRouter.fetch(
      postReq('/', {
        ...appointment,
        title: 'Electrical',
        opportunityId: '550e8400-e29b-41d4-a716-446655440000',
        customerId: '550e8400-e29b-41d4-a716-446655440001',
        lineItems: [{ description: 'Labor', quantity: 4, unitPrice: 75 }],
      }),
      env,
    );
    // One job, two half-hour slots, one line item and one activity entry.
    expect(runMock).toHaveBeenCalledTimes(5);
  });
});

describe('PATCH /api/jobs/:id', () => {
  it('returns 404 when job not found', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(
      patchReq('/nonexistent', { status: 'completed' }),
      env,
    );
    expect(res.status).toBe(404);
  });

  it('returns 400 on invalid status value', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(
      patchReq('/j1', { status: 'INVALID' }),
      env,
    );
    expect(res.status).toBe(400);
  });

  it('returns 400 when body is empty', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(patchReq('/j1', {}), env);
    expect(res.status).toBe(400);
  });

  it('returns 200 when updating status', async () => {
    const { env, firstMock, allMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({ id: 'j1', status: 'in_progress' })
      .mockResolvedValueOnce({ id: 'j1', status: 'completed' });
    allMock.mockResolvedValue({ results: [] });

    const res = await jobsRouter.fetch(
      patchReq('/j1', { status: 'completed' }),
      env,
    );
    expect(res.status).toBe(200);
  });

  // Line items used to be replaced in place here, rewriting the price with no
  // trail. They now change only through POST /api/change-orders
  // (change-orders.spec.ts covers the whole flow over the real schema).
  it('refuses to replace line items: that is a change order now', async () => {
    const { env, firstMock, runMock } = makeEnv();
    firstMock.mockResolvedValueOnce({ id: 'j1' });

    const res = await jobsRouter.fetch(
      patchReq('/j1', {
        lineItems: [{ description: 'Labor', quantity: 4, unitPrice: 100 }],
      }),
      env,
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('CHANGE_ORDER_REQUIRED');
    expect(runMock).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/jobs/:id', () => {
  it('returns 404 when job not found', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(
      makeReq('/nonexistent', { method: 'DELETE' }),
      env,
    );
    expect(res.status).toBe(404);
  });

  it('returns 200 with deleted:true on success', async () => {
    const { env, firstMock } = makeEnv();
    firstMock.mockResolvedValue({ id: 'j1' });
    const res = await jobsRouter.fetch(
      makeReq('/j1', { method: 'DELETE' }),
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { deleted: boolean } };
    expect(body.data.deleted).toBe(true);
  });

  it('logs deletion to activity_log', async () => {
    const { env, firstMock, runMock } = makeEnv();
    firstMock.mockResolvedValue({ id: 'j1' });
    await jobsRouter.fetch(makeReq('/j1', { method: 'DELETE' }), env);
    // DELETE + INSERT activity_log
    expect(runMock).toHaveBeenCalledTimes(2);
  });
});

describe('POST /api/jobs/:id/invoice', () => {
  it('returns 404 when job not found', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(
      postReq('/nonexistent/invoice', {}),
      env,
    );
    expect(res.status).toBe(404);
  });

  it('returns 400 when job is not completed', async () => {
    const { env, firstMock } = makeEnv();
    firstMock.mockResolvedValue({ id: 'j1', status: 'scheduled' });
    const res = await jobsRouter.fetch(postReq('/j1/invoice', {}), env);
    expect(res.status).toBe(400);
  });

  it('marks job as invoiced and returns 200', async () => {
    const { env, firstMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({
        id: 'j1',
        status: 'completed',
        customer_id: 'c1',
      })
      .mockResolvedValueOnce({ id: 'j1', status: 'invoiced' });
    const res = await jobsRouter.fetch(postReq('/j1/invoice', {}), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { status: string } };
    expect(body.data.status).toBe('invoiced');
  });
});

describe('POST /api/jobs/:id/paid', () => {
  it('returns 404 when job not found', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(postReq('/nonexistent/paid', {}), env);
    expect(res.status).toBe(404);
  });

  it('returns 400 when job is not invoiced', async () => {
    const { env, firstMock } = makeEnv();
    firstMock.mockResolvedValue({
      id: 'j1',
      status: 'completed',
      customer_id: 'c1',
    });
    const res = await jobsRouter.fetch(postReq('/j1/paid', {}), env);
    expect(res.status).toBe(400);
  });

  it('marks job as paid and updates customer totals', async () => {
    const { env, firstMock, runMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({
        id: 'j1',
        status: 'invoiced',
        customer_id: 'c1',
        total: 1500,
      })
      .mockResolvedValueOnce({ id: 'j1', status: 'paid' });
    const res = await jobsRouter.fetch(postReq('/j1/paid', {}), env);
    expect(res.status).toBe(200);
    // INSERT activity_log + UPDATE jobs + UPDATE customers
    expect(runMock).toHaveBeenCalledTimes(3);
  });

  it('returns paid status in response', async () => {
    const { env, firstMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({
        id: 'j1',
        status: 'invoiced',
        customer_id: 'c1',
        total: 500,
      })
      .mockResolvedValueOnce({ id: 'j1', status: 'paid' });
    const res = await jobsRouter.fetch(postReq('/j1/paid', {}), env);
    const body = (await res.json()) as { data: { status: string } };
    expect(body.data.status).toBe('paid');
  });
});

describe('GET /api/jobs/:id/invoice (HTML render)', () => {
  it('returns 404 when job not found', async () => {
    const { env } = makeEnv();
    const res = await jobsRouter.fetch(makeReq('/nonexistent/invoice'), env);
    expect(res.status).toBe(404);
  });

  it('returns 400 when job is not invoiced or paid', async () => {
    const { env, firstMock } = makeEnv();
    firstMock.mockResolvedValue({
      id: 'j1',
      status: 'completed',
      customer_id: 'c1',
    });
    const res = await jobsRouter.fetch(makeReq('/j1/invoice'), env);
    expect(res.status).toBe(400);
  });

  it('returns 404 when customer not found for invoiced job', async () => {
    const { env, firstMock, allMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({
        id: 'j1',
        status: 'invoiced',
        customer_id: 'c1',
        total: 100,
      })
      .mockResolvedValueOnce(null) // customer
      .mockResolvedValueOnce(null); // workspace
    allMock.mockResolvedValue({ results: [] });
    const res = await jobsRouter.fetch(makeReq('/j1/invoice'), env);
    expect(res.status).toBe(404);
  });

  it('returns HTML with text/html content-type for valid invoiced job', async () => {
    const { env, firstMock, allMock } = makeEnv();
    firstMock
      .mockResolvedValueOnce({
        id: 'j1',
        status: 'invoiced',
        customer_id: 'c1',
        job_number: '#1001',
        title: 'Panel Upgrade',
        invoiced_at: '2026-04-01T00:00:00Z',
        paid_at: null,
        total: 1500,
        notes: '',
        street: '123 Main',
        city: 'Portland',
        state: 'OR',
        zip: '97201',
      })
      .mockResolvedValueOnce({
        first_name: 'John',
        last_name: 'Doe',
        company: null,
        email: 'j@example.com',
        phone: '503-555-0000',
        street: '456 Oak',
        city: 'Portland',
        state: 'OR',
        zip: '97202',
      })
      .mockResolvedValueOnce({
        name: 'Acme Electric',
        phone: '503-555-1234',
        email: 'info@acme.com',
        street: '789 Elm',
        city: 'Portland',
        state: 'OR',
        zip: '97203',
        license_num: null,
        logo_url: null,
      });
    allMock.mockResolvedValue({ results: [] });

    const res = await jobsRouter.fetch(makeReq('/j1/invoice'), env);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('Panel Upgrade');
  });
});

// GP-104. The mocked env.DB above cannot show a double booking — nothing in
// it has a PRIMARY KEY. These run the handlers unmodified over the real
// schema.sql (FKs on) so the job_slots key and the batch rollback are the
// things under test, not a fixture shaped like the reader.
describe('double booking against schema.sql (GP-104)', () => {
  const ROOT = resolve(__dirname, '../../../..');
  const WS = '00000000-0000-4000-8000-000000000001';
  const OWNER = '00000000-0000-4000-8000-000000000002';
  const OPP = '00000000-0000-4000-8000-000000000201';
  const CUSTOMER = '00000000-0000-4000-8000-000000000901';

  interface SlotRow {
    workspace_id: string;
    slot_start: string;
    lane: number;
    job_id: string;
  }

  let sqlite: SqliteD1;
  let env: Env;

  beforeEach(() => {
    sqlite = createSqliteD1({
      files: [
        resolve(ROOT, 'schema.sql'),
        resolve(ROOT, 'scripts/preview/seed.sql'),
      ],
      sql: [
        `INSERT INTO customers (id, workspace_id, first_name, last_name, created_at, updated_at, created_by)
         VALUES ('${CUSTOMER}', '${WS}', 'Jane', 'Smith', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', '${OWNER}')`,
      ],
    });
    env = { DB: sqlite.db } as unknown as Env;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sqlite.close();
  });

  function setLanes(n: number) {
    sqlite.raw
      .prepare('UPDATE workspaces SET concurrent_jobs = ? WHERE id = ?')
      .run(n, WS);
  }

  function req(path: string, init: RequestInit) {
    return makeReq(path, init, WS, 'owner');
  }

  function withUser(r: Request): Request {
    (r as unknown as Record<string, unknown>)['user'] = {
      id: OWNER,
      role: 'owner',
    };
    return r;
  }

  async function book(
    title: string,
    scheduledStart: string,
    scheduledEnd: string,
  ): Promise<Response> {
    return jobsRouter.fetch(
      withUser(
        req('/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            opportunityId: OPP,
            customerId: CUSTOMER,
            scheduledStart,
            scheduledEnd,
          }),
        }),
      ),
      env,
    );
  }

  async function bookedId(
    title: string,
    scheduledStart: string,
    scheduledEnd: string,
  ): Promise<string> {
    const res = await book(title, scheduledStart, scheduledEnd);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { id: string } };
    return body.data.id;
  }

  function patch(id: string, body: Record<string, unknown>): Promise<Response> {
    return jobsRouter.fetch(
      withUser(
        req(`/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      ),
      env,
    );
  }

  const slotsOf = (jobId: string) =>
    sqlite
      .rows<SlotRow>('job_slots')
      .filter((r) => r.job_id === jobId)
      .map((r) => r.slot_start)
      .sort();
  const jobTitles = () =>
    sqlite.rows<{ title: string }>('jobs').map((r) => r.title);

  const NINE = '2027-03-04T09:00:00.000Z';
  const ELEVEN = '2027-03-04T11:00:00.000Z';
  const HALF_ELEVEN = '2027-03-04T11:30:00.000Z';
  const ONE = '2027-03-04T13:00:00.000Z';
  const THREE = '2027-03-04T15:00:00.000Z';

  function linkFsmQuote() {
    sqlite.raw.exec(`
      INSERT INTO pricing_fsms (id, slug, vertical, name) VALUES ('test-fsm', 'service', 'electrical', 'Fixture service');
      INSERT INTO pricing_fsm_versions (id, fsm_id, version_number, graph_json) VALUES ('test-fsm-v1', 'test-fsm', 1, '{}');
      INSERT INTO rate_cards (id, name) VALUES ('test-rates', 'Fixture rates');
      INSERT INTO rate_card_versions (id, rate_card_id, version_number, rates_json) VALUES ('test-rates-v1', 'test-rates', 1, '{}');
      INSERT INTO pricing_quote_sessions (id, workspace_id, fsm_id, fsm_version_id, rate_card_version_id, lead_id, status)
      SELECT 'test-quote', workspace_id, 'test-fsm', 'test-fsm-v1', 'test-rates-v1', lead_id, 'completed'
      FROM opportunities WHERE id = '${OPP}';
    `);
  }

  it('refuses both legacy job creation routes for an FSM-linked won opportunity', async () => {
    linkFsmQuote();
    const snapshot = () =>
      [
        'customers',
        'jobs',
        'job_slots',
        'opportunities',
        'activity_log',
        'lead_meter_events',
      ].map((table) => sqlite.rows(table));
    const original = snapshot();
    const direct = await book('Bypass', NINE, ELEVEN);
    const convertRequest = new Request(
      `https://api.greenput.com/api/opportunities/${OPP}/convert`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduledStart: NINE, scheduledEnd: ELEVEN }),
      },
    );
    Object.assign(convertRequest, { workspaceId: WS });
    const convert = await opportunitiesRouter.fetch(
      withUser(convertRequest),
      env,
    );
    for (const res of [direct, convert]) {
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        error: { code: 'FSM_BOOKING_REQUIRED' },
      });
    }
    expect(snapshot()).toEqual(original);
  });

  it('refuses manual creation if quote provenance arrives between the read and the write', async () => {
    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = async <T>(statements: D1PreparedStatement[]) => {
      env.DB.batch = batch;
      linkFsmQuote();
      return batch<T>(statements);
    };
    const res = await book('Stale direct request', NINE, ELEVEN);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: 'FSM_BOOKING_REQUIRED' },
    });
    expect(sqlite.rows('jobs')).toEqual([]);
    expect(sqlite.rows('job_slots')).toEqual([]);
    expect(sqlite.rows('activity_log')).toEqual([]);
  });

  it('writes one slot row per half-hour, five for 09:00–11:30', async () => {
    const id = await bookedId('Panel', NINE, HALF_ELEVEN);
    expect(slotsOf(id)).toEqual([
      '2027-03-04T09:00:00.000Z',
      '2027-03-04T09:30:00.000Z',
      '2027-03-04T10:00:00.000Z',
      '2027-03-04T10:30:00.000Z',
      '2027-03-04T11:00:00.000Z',
    ]);
  });

  it('at concurrent_jobs = 1 the second booking of a slot is 409 SLOT_TAKEN and leaves no jobs row', async () => {
    await bookedId('First', NINE, ELEVEN);
    const res = await book('Second', NINE, ELEVEN);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: {
        code: 'SLOT_TAKEN',
        message: 'That time just went — pick another',
      },
    });
    expect(jobTitles()).toEqual(['First']);
    expect(sqlite.rows('job_slots')).toHaveLength(4);
    // Nothing of the failed booking survives the rolled-back batch.
    expect(
      sqlite
        .rows<{ entity_type: string; action: string }>('activity_log')
        .filter((r) => r.entity_type === 'job' && r.action === 'created'),
    ).toHaveLength(1);
  });

  it('a partial overlap is a collision too', async () => {
    await bookedId('First', NINE, ELEVEN);
    const res = await book('Overlapping', '2027-03-04T10:30:00.000Z', ONE);
    expect(res.status).toBe(409);
    expect(jobTitles()).toEqual(['First']);
  });

  it('back-to-back jobs do not collide: the slot beginning at the end is free', async () => {
    await bookedId('First', NINE, ELEVEN);
    const res = await book('Next', ELEVEN, ONE);
    expect(res.status).toBe(201);
  });

  it('at concurrent_jobs = 2 both bookings succeed in lanes 0 and 1 and a third fails', async () => {
    setLanes(2);
    const a = await bookedId('Van one', NINE, ELEVEN);
    const b = await bookedId('Van two', NINE, ELEVEN);
    const third = await book('No van', NINE, ELEVEN);
    expect(third.status).toBe(409);
    const lanes = sqlite.rows<SlotRow>('job_slots');
    expect(
      new Set(lanes.filter((r) => r.job_id === a).map((r) => r.lane)),
    ).toEqual(new Set([0]));
    expect(
      new Set(lanes.filter((r) => r.job_id === b).map((r) => r.lane)),
    ).toEqual(new Set([1]));
    expect(jobTitles()).toEqual(['Van one', 'Van two']);
  });

  it('a reschedule frees the original slot for someone else', async () => {
    const a = await bookedId('Moving', NINE, ELEVEN);
    const moved = await patch(a, { scheduledStart: ONE, scheduledEnd: THREE });
    expect(moved.status).toBe(200);
    expect(slotsOf(a)).toEqual([
      '2027-03-04T13:00:00.000Z',
      '2027-03-04T13:30:00.000Z',
      '2027-03-04T14:00:00.000Z',
      '2027-03-04T14:30:00.000Z',
    ]);
    expect((await book('Takes the morning', NINE, ELEVEN)).status).toBe(201);
  });

  it.each(['quote', 'account'] as const)(
    'keeps a %s booking locked against provider rescheduling',
    async (authority) => {
      const id = await bookedId('Confirmed appointment', NINE, ELEVEN);
      linkFsmQuote();
      sqlite.raw
        .prepare(
          `UPDATE activity_log SET meta = ? WHERE entity_type = 'job' AND entity_id = ? AND action = 'created'`,
        )
        .run(
          JSON.stringify({
            source: 'pricing_quote',
            quoteSessionId: 'test-quote',
          }),
          id,
        );
      if (authority === 'account') {
        sqlite.raw.exec(`
        INSERT INTO workspace_service_revisions (id, workspace_id, slug, revision, rate_card_version_id, definition_json)
          VALUES ('test-fsm-v1', '${WS}', 'fixture', 1, 'test-rates-v1', '{}');
        INSERT INTO consumer_data_businesses (workspace_id, tenant_id, contractor_id, source, access_limit_per_minute)
          VALUES ('${WS}', 1, 1, 'fixture', 10);
        INSERT INTO consumer_data_policies (id, workspace_id, version, purpose, explanation, mode, fields_json, access_ms)
          VALUES ('policy', '${WS}', 'v1', 'booking', 'Fixture', 'grant', '[]', 1000);
        INSERT INTO consumer_data_grants (id, consumer_id, link_id, workspace_id, tenant_id, contractor_id, policy_id, version,
          explanation, purpose, mode, fields_json, granted_at, expires_at)
          VALUES ('grant', 'fixture-account', 'fixture-link', '${WS}', 1, 1, 'policy', 'v1', 'Fixture', 'booking', 'grant', '[]', 1, 2);
        INSERT INTO consent_records (id, workspace_id, fields, source, consent_text, granted_at)
          VALUES ('consent', '${WS}', '[]', 'intake_quote', 'Fixture', '2027-03-01');
        INSERT INTO consumer_service_requests (id, grant_id, session_id, consent_id, revision_id, customer_id, created_at)
          VALUES ('account-request', 'grant', 'test-quote', 'consent', 'test-fsm-v1', '${CUSTOMER}', '2027-03-01');
        INSERT INTO consumer_service_bookings (request_id, job_id, booked_at, time_zone)
          VALUES ('account-request', '${id}', '2027-03-01', 'UTC');
      `);
      }
      const week = await jobsRouter.fetch(
        withUser(req('/schedule?start=2027-03-01&end=2027-03-07', {})),
        env,
      );
      expect(await week.json()).toMatchObject({
        data: [
          { id, scheduleAuthority: authority === 'quote' ? 'quote' : 'review' },
        ],
      });
      const snapshot = () =>
        [
          'jobs',
          'job_slots',
          'activity_log',
          'lead_meter_events',
          'consumer_service_bookings',
        ].map((table) => sqlite.rows(table));
      const before = snapshot();
      const response = await patch(id, {
        scheduledStart: ONE,
        scheduledEnd: THREE,
        title: 'Attempted change',
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: {
          code: 'BOOKING_SCHEDULE_LOCKED',
          message:
            authority === 'quote'
              ? 'The customer can choose a new time from their quote booking page.'
              : 'This appointment cannot be rescheduled here.',
        },
      });
      expect(snapshot()).toEqual(before);
      expect(
        (
          await patch(id, {
            notes: 'Internal update',
            scheduledStart: NINE,
            scheduledEnd: ELEVEN,
          })
        ).status,
      ).toBe(200);
    },
  );

  it('a reschedule onto a taken slot is 409 and the job keeps its old time', async () => {
    const a = await bookedId('Stays', NINE, ELEVEN);
    await bookedId('Afternoon', ONE, THREE);
    const history = sqlite.rows('activity_log');
    const res = await patch(a, { scheduledStart: ONE, scheduledEnd: THREE });
    expect(res.status).toBe(409);
    expect(sqlite.rows('activity_log')).toEqual(history);
    const row = sqlite
      .rows<{ id: string; scheduled_start: string }>('jobs')
      .find((r) => r.id === a);
    expect(row?.scheduled_start).toBe(NINE);
    expect(slotsOf(a)).toEqual([
      '2027-03-04T09:00:00.000Z',
      '2027-03-04T09:30:00.000Z',
      '2027-03-04T10:00:00.000Z',
      '2027-03-04T10:30:00.000Z',
    ]);
  });

  it.each(['in_progress', 'completed', 'cancelled'])(
    'refuses schedule edits to a %s job without touching its slots or history',
    async (status) => {
      const id = await bookedId('Original appointment', NINE, ELEVEN);
      expect((await patch(id, { status })).status).toBe(200);
      const snapshot = () =>
        ['jobs', 'job_slots', 'activity_log'].map((table) =>
          sqlite.rows(table),
        );
      const previous = snapshot();
      const res = await patch(id, { scheduledStart: ONE, scheduledEnd: THREE });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        error: { code: 'INVALID_TRANSITION' },
      });
      expect(snapshot()).toEqual(previous);
    },
  );

  it('refuses a reversed schedule without changing the booking', async () => {
    const id = await bookedId('Original appointment', NINE, ELEVEN);
    const snapshot = () =>
      ['jobs', 'job_slots', 'activity_log'].map((table) => sqlite.rows(table));
    const previous = snapshot();
    const res = await patch(id, { scheduledStart: THREE, scheduledEnd: ONE });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: 'INVALID_SCHEDULE' },
    });
    expect(snapshot()).toEqual(previous);
  });

  it('a job can move onto time it held itself (the drag that shifts by half an hour)', async () => {
    const a = await bookedId('Shift', NINE, ELEVEN);
    const res = await patch(a, {
      scheduledStart: '2027-03-04T09:30:00.000Z',
      scheduledEnd: HALF_ELEVEN,
    });
    expect(res.status).toBe(200);
    expect(slotsOf(a)).toEqual([
      '2027-03-04T09:30:00.000Z',
      '2027-03-04T10:00:00.000Z',
      '2027-03-04T10:30:00.000Z',
      '2027-03-04T11:00:00.000Z',
    ]);
  });

  it('cancelling frees the slots', async () => {
    const a = await bookedId('Cancelled later', NINE, ELEVEN);
    expect((await patch(a, { status: 'cancelled' })).status).toBe(200);
    expect(slotsOf(a)).toEqual([]);
    expect((await book('Replacement', NINE, ELEVEN)).status).toBe(201);
  });

  it('a status change that is not a cancellation keeps the slots', async () => {
    const a = await bookedId('Started', NINE, ELEVEN);
    expect((await patch(a, { status: 'in_progress' })).status).toBe(200);
    expect(slotsOf(a)).toHaveLength(4);
  });

  it.each(['finish', 'cancel', 'reschedule', 'no-show'])(
    'a delayed %s cannot unwind a finished and invoiced job or settle its deposit',
    async (action) => {
      const id = await bookedId('Repair', NINE, ELEVEN);
      if (action === 'finish' || action === 'cancel') {
        expect((await patch(id, { status: 'in_progress' })).status).toBe(200);
      }
      const apply = vi.spyOn(deposits, 'applyDeposit').mockResolvedValue({
        settled: false,
        deposit: null,
        reason: 'no_deposit',
      });
      const release = vi.spyOn(deposits, 'releaseDeposit').mockResolvedValue({
        settled: false,
        deposit: null,
        reason: 'no_deposit',
      });
      const forfeit = vi.spyOn(deposits, 'forfeitDeposit').mockResolvedValue({
        settled: false,
        deposit: null,
        reason: 'no_deposit',
      });
      const snapshot = () =>
        ['jobs', 'job_slots', 'activity_log'].map((table) =>
          sqlite.rows(table),
        );
      let invoiced: ReturnType<typeof snapshot> | undefined;
      const batch = env.DB.batch.bind(env.DB);
      env.DB.batch = async <T>(statements: D1PreparedStatement[]) => {
        // The delayed request passed its status check. Commit the other
        // operator's Finish and reviewed invoice before its transaction.
        env.DB.batch = batch;
        const finish = await patch(id, {
          status: 'completed',
          actualEnd: ELEVEN,
        });
        expect(finish.status).toBe(200);
        const { data } = (await finish.json()) as {
          data: { jobNumber: string; total: number };
        };
        const invoice = await jobsRouter.fetch(
          withUser(
            req(`/${id}/invoice/reviewed`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jobNumber: data.jobNumber,
                total: data.total,
                customerId: CUSTOMER,
              }),
            }),
          ),
          env,
        );
        expect(invoice.status).toBe(200);
        invoiced = snapshot();
        const results = await batch<T>(statements);
        expect(results.every((result) => result.meta.changes === 0)).toBe(true);
        return results;
      };
      const response =
        action === 'no-show'
          ? await jobsRouter.fetch(
              withUser(req(`/${id}/no-show`, { method: 'POST' })),
              env,
            )
          : await patch(
              id,
              action === 'finish'
                ? { status: 'completed', actualEnd: HALF_ELEVEN }
                : action === 'cancel'
                  ? { status: 'cancelled' }
                  : { scheduledStart: ONE, scheduledEnd: THREE },
            );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: { code: 'JOB_CHANGED' },
      });
      expect(snapshot()).toEqual(invoiced);
      expect(apply).toHaveBeenCalledTimes(1);
      expect(release).not.toHaveBeenCalled();
      expect(forfeit).not.toHaveBeenCalled();
    },
  );

  it('does not finish a job against another total even within one clock tick', async () => {
    const id = await bookedId('Repair', NINE, ELEVEN);
    const history = sqlite.rows('activity_log');
    const apply = vi.spyOn(deposits, 'applyDeposit').mockResolvedValue({
      settled: false,
      deposit: null,
      reason: 'no_deposit',
    });
    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = async (statements) => {
      env.DB.batch = batch;
      // Another change order committed in this same millisecond. Keep the
      // original schedule, status and updated_at to isolate the price check.
      sqlite.raw
        .prepare('UPDATE jobs SET total = total + 1 WHERE id=?')
        .run(id);
      return batch(statements);
    };
    const res = await patch(id, { status: 'completed' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: 'JOB_CHANGED' } });
    expect(sqlite.rows('activity_log')).toEqual(history);
    expect(apply).not.toHaveBeenCalled();
  });

  it('rechecks the original schedule on a lane retry even if status is unchanged', async () => {
    setLanes(2);
    const id = await bookedId('Repair', NINE, ELEVEN);
    await bookedId('Other', ONE, THREE);
    const batch = env.DB.batch.bind(env.DB);
    let attempts = 0;
    env.DB.batch = async (statements) => {
      if (++attempts === 2) {
        env.DB.batch = batch;
        expect((await patch(id, { scheduledEnd: HALF_ELEVEN })).status).toBe(
          200,
        );
      }
      return batch(statements);
    };
    const response = await patch(id, {
      scheduledStart: ONE,
      scheduledEnd: THREE,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: 'JOB_CHANGED' },
    });
    expect(slotsOf(id)).toHaveLength(5);
    expect(slotsOf(id)[4]).toBe(ELEVEN);
    expect(
      sqlite.raw
        .prepare(
          "SELECT COUNT(*) AS n FROM activity_log WHERE entity_id=? AND action='updated'",
        )
        .get(id),
    ).toMatchObject({ n: 1 });
  });

  it('does not record a no-show or call settlement after the job disappears', async () => {
    const id = await bookedId('Repair', NINE, ELEVEN);
    const forfeit = vi.spyOn(deposits, 'forfeitDeposit').mockResolvedValue({
      settled: false,
      deposit: null,
      reason: 'no_deposit',
    });
    const history = sqlite.rows('activity_log');
    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = async (statements) => {
      env.DB.batch = batch;
      sqlite.raw.prepare('DELETE FROM jobs WHERE id=?').run(id);
      return batch(statements);
    };
    const res = await jobsRouter.fetch(
      withUser(req(`/${id}/no-show`, { method: 'POST' })),
      env,
    );
    expect(res.status).toBe(409);
    expect(sqlite.rows('activity_log')).toEqual(history);
    expect(forfeit).not.toHaveBeenCalled();
  });

  it('deleting a job cascades to its slot rows', async () => {
    const a = await bookedId('Deleted', NINE, ELEVEN);
    const res = await jobsRouter.fetch(
      withUser(req(`/${a}`, { method: 'DELETE' })),
      env,
    );
    expect(res.status).toBe(200);
    expect(sqlite.rows('job_slots')).toHaveLength(0);
    expect((await book('Replacement', NINE, ELEVEN)).status).toBe(201);
  });
});

/* GP-034. A job carries who does it, separately from who typed it in. The
   FK alone would accept any users row, so the workspace and role checks are
   the handler's — and only a real database can show a 400 left no row. */
describe('the assignee against schema.sql (GP-034)', () => {
  const ROOT = resolve(__dirname, '../../../..');
  const WS = '00000000-0000-4000-8000-000000000001';
  const OWNER = '00000000-0000-4000-8000-000000000002';
  const TECH = '00000000-0000-4000-8000-00000000c0de';
  const OFFICE = '00000000-0000-4000-8000-00000000f1ce';
  const OTHER_WS = '00000000-0000-4000-8000-0000000000ff';
  const OTHER_TECH = '00000000-0000-4000-8000-00000000fffe';
  const OPP = '00000000-0000-4000-8000-000000000201';
  const CUSTOMER = '00000000-0000-4000-8000-000000000901';

  let sqlite: SqliteD1;
  let env: Env;

  beforeEach(() => {
    sqlite = createSqliteD1({
      files: [
        resolve(ROOT, 'schema.sql'),
        resolve(ROOT, 'scripts/preview/seed.sql'),
      ],
      sql: [
        `INSERT INTO customers (id, workspace_id, first_name, last_name, created_at, updated_at, created_by)
         VALUES ('${CUSTOMER}', '${WS}', 'Jane', 'Smith', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', '${OWNER}')`,
        `INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash)
         VALUES ('${TECH}', '${WS}', 'Bo', 'Tech', 'bo@acme.test', 'tech', ''),
                ('${OFFICE}', '${WS}', 'Cy', 'Office', 'cy@acme.test', 'office', '')`,
        `INSERT INTO workspaces (id, name) VALUES ('${OTHER_WS}', 'Someone Else')`,
        `INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash)
         VALUES ('${OTHER_TECH}', '${OTHER_WS}', 'Di', 'Elsewhere', 'di@other.test', 'tech', '')`,
      ],
    });
    env = { DB: sqlite.db } as unknown as Env;
  });

  afterEach(() => sqlite.close());

  function send(
    path: string,
    method: string,
    body?: unknown,
  ): Promise<Response> {
    const r = makeReq(
      path,
      {
        method,
        ...(body === undefined
          ? {}
          : {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            }),
      },
      WS,
      'owner',
    );
    (r as unknown as Record<string, unknown>)['user'] = {
      id: OWNER,
      role: 'owner',
    };
    return jobsRouter.fetch(r, env);
  }

  const START = '2027-05-04T09:00:00.000Z';
  const END = '2027-05-04T11:00:00.000Z';

  function post(extra: Record<string, unknown>): Promise<Response> {
    return send('/', 'POST', {
      title: 'Panel',
      opportunityId: OPP,
      customerId: CUSTOMER,
      scheduledStart: START,
      scheduledEnd: END,
      ...extra,
    });
  }

  const assignedToOf = (id: string) =>
    sqlite
      .rows<{ id: string; assigned_to: string | null }>('jobs')
      .find((r) => r.id === id)?.assigned_to;

  it('POST stores assignedTo and answers with it', async () => {
    const res = await post({ assignedTo: TECH });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      data: { id: string; assignedTo?: string; createdBy: string };
    };
    expect(body.data.assignedTo).toBe(TECH);
    // Who typed it in is still recorded, separately.
    expect(body.data.createdBy).toBe(OWNER);
    expect(assignedToOf(body.data.id)).toBe(TECH);
  });

  it('POST without assignedTo leaves the job unassigned — never created_by copied in', async () => {
    const res = await post({});
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { id: string } };
    expect('assignedTo' in body.data).toBe(false);
    expect(assignedToOf(body.data.id)).toBeNull();
  });

  it('POST with a user from another workspace is 400 and writes no row', async () => {
    const before = sqlite.rows('jobs').length;
    const res = await post({ assignedTo: OTHER_TECH });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(sqlite.rows('jobs')).toHaveLength(before);
    expect(sqlite.rows('job_slots')).toHaveLength(0);
  });

  it('POST with an office user is 400: only owner, admin and tech do jobs', async () => {
    expect((await post({ assignedTo: OFFICE })).status).toBe(400);
    // The owner can be assigned to their own job.
    expect((await post({ assignedTo: OWNER })).status).toBe(201);
  });

  it('PATCH assignedTo: null unassigns; a UUID reassigns; a foreign one is 400', async () => {
    const created = (await (await post({ assignedTo: TECH })).json()) as {
      data: { id: string };
    };
    const id = created.data.id;

    const unassigned = await send(`/${id}`, 'PATCH', { assignedTo: null });
    expect(unassigned.status).toBe(200);
    const body = (await unassigned.json()) as { data: Record<string, unknown> };
    expect('assignedTo' in body.data).toBe(false);
    expect(assignedToOf(id)).toBeNull();

    expect((await send(`/${id}`, 'PATCH', { assignedTo: OWNER })).status).toBe(
      200,
    );
    expect(assignedToOf(id)).toBe(OWNER);

    expect(
      (await send(`/${id}`, 'PATCH', { assignedTo: OTHER_TECH })).status,
    ).toBe(400);
    expect(assignedToOf(id)).toBe(OWNER);
  });

  it('GET /schedule?techId= filters by assignee and names them on the block', async () => {
    const mine = (await (await post({ assignedTo: TECH })).json()) as {
      data: { id: string };
    };
    const nobodys = (await (
      await post({
        scheduledStart: '2027-05-05T09:00:00.000Z',
        scheduledEnd: '2027-05-05T11:00:00.000Z',
      })
    ).json()) as { data: { id: string } };

    const window = '?start=2027-05-01&end=2027-05-31';
    type Block = { id: string; assignedTo?: string; assigneeName?: string };

    const all = (await (await send(`/schedule${window}`, 'GET')).json()) as {
      data: Block[];
    };
    expect(all.data.map((b) => b.id).sort()).toEqual(
      [mine.data.id, nobodys.data.id].sort(),
    );
    expect(all.data.find((b) => b.id === mine.data.id)).toMatchObject({
      assignedTo: TECH,
      assigneeName: 'Bo Tech',
    });
    const unassigned = all.data.find((b) => b.id === nobodys.data.id);
    expect(unassigned && 'assignedTo' in unassigned).toBe(false);
    expect(unassigned && 'assigneeName' in unassigned).toBe(false);

    const filtered = (await (
      await send(`/schedule${window}&techId=${TECH}`, 'GET')
    ).json()) as { data: Block[] };
    expect(filtered.data.map((b) => b.id)).toEqual([mine.data.id]);

    // The owner typed both in; filtering by them finds neither, because the
    // filter is the assignee and not created_by.
    const byTypist = (await (
      await send(`/schedule${window}&techId=${OWNER}`, 'GET')
    ).json()) as { data: Block[] };
    expect(byTypist.data).toEqual([]);
  });
});

// GP-008. "Send invoice" flipped the status and produced nothing a homeowner
// could open: GET /:id/invoice needs the contractor's session. The public
// page is keyed on `jobs.invoice_token`, which this mints. Over the real
// schema, so the column and its partial unique index are the ones under test.
describe('POST /api/jobs/:id/invoice and /paid over the real schema (GP-008)', () => {
  const ROOT = resolve(__dirname, '../../../..');
  const WS = '00000000-0000-4000-8000-000000000001';
  const OWNER = '00000000-0000-4000-8000-000000000002';
  const OPP = '00000000-0000-4000-8000-000000000201';
  const CUSTOMER = '00000000-0000-4000-8000-000000000901';
  const JOB = '00000000-0000-4000-8000-000000000a01';

  let sqlite: SqliteD1;
  let env: Env;

  beforeEach(() => {
    sqlite = createSqliteD1({
      files: [
        resolve(ROOT, 'schema.sql'),
        resolve(ROOT, 'scripts/preview/seed.sql'),
      ],
      sql: [
        `INSERT INTO customers (id, workspace_id, first_name, last_name, created_at, updated_at, created_by)
         VALUES ('${CUSTOMER}', '${WS}', 'Jane', 'Smith', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', '${OWNER}')`,
        `INSERT INTO jobs (id, workspace_id, opportunity_id, customer_id, job_number, title, status,
                           scheduled_start, scheduled_end, total, created_at, updated_at, created_by)
         VALUES ('${JOB}', '${WS}', '${OPP}', '${CUSTOMER}', 'JOB-0900', 'Panel upgrade', 'completed',
                 '2027-01-02T09:00:00Z', '2027-01-02T11:00:00Z', 265213,
                 '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', '${OWNER}')`,
      ],
    });
    env = { DB: sqlite.db, ENVIRONMENT: 'production' } as unknown as Env;
  });
  afterEach(() => sqlite.close());

  const transition = (
    action: 'invoice' | 'invoice/reviewed' | 'paid' | 'paid/reviewed',
    body?: string,
    workspace = WS,
  ) => {
    const req = makeReq(
      `/${JOB}/${action}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body },
      workspace,
    );
    // The activity_log row's user_id is a real FK over the real schema.
    (req as unknown as Record<string, unknown>)['user'] = {
      id: OWNER,
      role: 'owner',
    };
    return jobsRouter.fetch(req, env);
  };
  const invoice = () => transition('invoice');
  const paid = () => transition('paid');
  const snapshot = () =>
    ['jobs', 'customers', 'activity_log', 'payments'].map((table) =>
      sqlite.rows(table),
    );

  describe('GET /api/jobs/:id/billing-review', () => {
    const read = (workspace = WS) =>
      jobsRouter.fetch(makeReq(`/${JOB}/billing-review`, {}, workspace), env);

    it('returns only the exact billing snapshot and the linked customer’s name', async () => {
      sqlite.raw
        .prepare(
          "UPDATE customers SET email='unrelated@example.invalid', phone='5550100' WHERE id=?",
        )
        .run(CUSTOMER);
      sqlite.raw
        .prepare("UPDATE jobs SET notes='Staff notes' WHERE id=?")
        .run(JOB);
      const before = snapshot();
      const result = await read();
      expect(result.status).toBe(200);
      expect(result.headers.get('cache-control')).toContain('no-store');
      const expected = {
        id: JOB,
        jobNumber: 'JOB-0900',
        customerId: CUSTOMER,
        customerName: 'Jane Smith',
        title: 'Panel upgrade',
        total: 265213,
        status: 'completed',
        invoicedAt: null,
      };
      expect(await result.json()).toEqual({ data: expected });
      expect(snapshot()).toEqual(before);
      expect((await invoice()).status).toBe(200);
      expect(await (await read()).json()).toEqual({
        data: {
          ...expected,
          status: 'invoiced',
          invoicedAt: expect.any(String),
        },
      });
    });

    it('never returns a customer from outside the job workspace', async () => {
      expect((await read('other')).status).toBe(404);
      sqlite.raw.exec(
        "INSERT INTO workspaces (id, name) VALUES ('other', 'Other')",
      );
      sqlite.raw
        .prepare(
          "UPDATE customers SET workspace_id='other',first_name='Unrelated' WHERE id=?",
        )
        .run(CUSTOMER);
      const response = await read();
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain('Unrelated');
      expect((await read('other')).status).toBe(404);
    });
  });

  describe('POST /api/jobs/:id/invoice/reviewed', () => {
    const review = {
      jobNumber: 'JOB-0900',
      customerId: CUSTOMER,
      total: 265213,
    };
    const issue = (body: unknown) =>
      transition('invoice/reviewed', JSON.stringify(body));

    it('requires the exact reviewed job, customer and whole cents before any claim', async () => {
      const before = snapshot();
      const batch = vi.spyOn(env.DB, 'batch');
      for (const invalid of [
        undefined,
        null,
        {},
        ...Object.keys(review).map((key) => ({ ...review, [key]: undefined })),
        { ...review, jobNumber: ' ' },
        { ...review, customerId: '' },
        { ...review, total: -1 },
        { ...review, total: 0.01 },
        { ...review, total: '265213' },
        { ...review, total: Number.MAX_SAFE_INTEGER + 1 },
        { ...review, invoicedAt: null },
      ])
        expect((await issue(invalid)).status).toBe(400);
      expect(
        (await transition('invoice/reviewed', JSON.stringify(review), 'other'))
          .status,
      ).toBe(404);
      for (const change of [
        { total: 265214 },
        { customerId: 'other' },
        { jobNumber: 'JOB-0901' },
      ]) {
        const response = await issue({ ...review, ...change });
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          error: { code: 'JOB_CHANGED' },
        });
      }
      expect(batch).not.toHaveBeenCalled();
      expect(snapshot()).toEqual(before);
    });

    it('requires another review after a credit and issues the new amount only once', async () => {
      const revised = { ...review, total: review.total - 1999 };
      sqlite.raw
        .prepare('UPDATE jobs SET total=? WHERE id=?')
        .run(revised.total, JOB);
      const before = snapshot();
      expect((await issue(review)).status).toBe(409);
      expect(snapshot()).toEqual(before);
      const result = await issue(revised);
      expect(result.status).toBe(200);
      expect(await result.json()).toMatchObject({
        data: {
          id: JOB,
          ...revised,
          status: 'invoiced',
          invoiceToken: expect.any(String),
        },
        share: { url: expect.stringContaining('/invoice/') },
      });
      const issued = snapshot();
      expect((await issue(revised)).status).toBe(409);
      expect((await invoice()).status).toBe(400);
      expect(snapshot()).toEqual(issued);
      expect(issued[1]).toEqual(before[1]);
      expect(issued[3]).toEqual(before[3]);
      expect(
        sqlite.raw
          .prepare(
            "SELECT user_id FROM activity_log WHERE entity_id=? AND action='invoiced'",
          )
          .all(JOB),
      ).toEqual([{ user_id: OWNER }]);
    });

    it.each([
      "job_number='JOB-0901'",
      "customer_id='other-customer'",
      'total=28001',
      "status='in_progress'",
    ])(
      'leaves no invoice, link or audit event when %s changes during the claim',
      async (assignment) => {
        sqlite.raw
          .prepare(
            "INSERT INTO customers(id,workspace_id,first_name,last_name,created_by) VALUES('other-customer',?,'Test','Customer',?)",
          )
          .run(WS, OWNER);
        const batch = env.DB.batch.bind(env.DB);
        let afterChange: ReturnType<typeof snapshot> | undefined;
        env.DB.batch = async (statements) => {
          env.DB.batch = batch;
          sqlite.raw
            .prepare('UPDATE jobs SET ' + assignment + ' WHERE id=?')
            .run(JOB);
          afterChange = snapshot();
          return batch(statements);
        };
        const response = await issue(review);
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({
          error: expect.objectContaining({ code: 'JOB_CHANGED' }),
        });
        expect(snapshot()).toEqual(afterChange);
      },
    );

    it('accepts zero and never replaces the token of a concurrent invoice', async () => {
      sqlite.raw.prepare('UPDATE jobs SET total=0 WHERE id=?').run(JOB);
      const zero = { ...review, total: 0 };
      const batch = env.DB.batch.bind(env.DB);
      let first: ReturnType<typeof snapshot> | undefined;
      env.DB.batch = async (statements) => {
        env.DB.batch = batch;
        const winner = await issue(zero);
        expect(winner.status).toBe(200);
        expect(await winner.json()).toMatchObject({
          data: {
            id: JOB,
            total: 0,
            status: 'invoiced',
            invoiceToken: expect.any(String),
          },
        });
        first = snapshot();
        return batch(statements);
      };
      expect((await issue(zero)).status).toBe(409);
      expect(snapshot()).toEqual(first);
    });
  });

  describe('POST /api/jobs/:id/paid/reviewed', () => {
    const review = () => {
      const row = sqlite.raw
        .prepare(
          'SELECT job_number AS jobNumber, customer_id AS customerId, total, invoiced_at AS invoicedAt FROM jobs WHERE id=?',
        )
        .get(JOB);
      if (!row) throw new Error('Missing fixture invoice');
      return row;
    };
    const mark = (body: unknown) =>
      transition('paid/reviewed', JSON.stringify(body));
    const expectOneCredit = (total: number) => {
      expect(
        sqlite.raw
          .prepare('SELECT status, paid_at FROM jobs WHERE id=?')
          .get(JOB),
      ).toEqual({ status: 'paid', paid_at: expect.any(String) });
      expect(
        sqlite.raw
          .prepare(
            'SELECT total_job_value, job_count FROM customers WHERE id=?',
          )
          .get(CUSTOMER),
      ).toEqual({ total_job_value: total, job_count: 1 });
      expect(
        sqlite.raw
          .prepare(
            "SELECT user_id FROM activity_log WHERE entity_id=? AND action='paid'",
          )
          .all(JOB),
      ).toEqual([{ user_id: OWNER }]);
      expect(
        sqlite.raw.prepare('SELECT id FROM payments WHERE job_id=?').all(JOB),
      ).toEqual([]);
    };

    it('preserves the invoice date and exact credited amount without creating a customer payment', async () => {
      sqlite.raw.prepare('UPDATE jobs SET total=28001 WHERE id=?').run(JOB);
      expect((await invoice()).status).toBe(200);
      const body = review();
      expect(body.total).toBe(28001);
      const date = body.invoicedAt;
      expect(typeof date).toBe('string');
      expect((await mark(body)).status).toBe(200);
      expectOneCredit(28001);
      expect(
        sqlite.raw
          .prepare('SELECT total, invoiced_at FROM jobs WHERE id=?')
          .get(JOB),
      ).toEqual({ total: 28001, invoiced_at: date });
    });
    it('requires a complete, exact JSON review and never falls back to an unchecked mark', async () => {
      expect((await invoice()).status).toBe(200);
      const body = review();
      const before = snapshot();
      expect((await transition('paid/reviewed')).status).toBe(400);
      expect((await transition('paid/reviewed', '{')).status).toBe(400);
      for (const invalid of [
        null,
        [],
        {},
        ...Object.keys(body).map((key) => ({ ...body, [key]: undefined })),
        { ...body, jobNumber: ' ' },
        { ...body, customerId: '' },
        { ...body, total: '265213' },
        { ...body, total: -1 },
        { ...body, total: 1.5 },
        { ...body, total: Number.MAX_SAFE_INTEGER + 1 },
        { ...body, invoicedAt: '' },
        { ...body, invoicedAt: 0 },
        { ...body, paid: true },
      ])
        expect((await mark(invalid)).status).toBe(400);
      expect(snapshot()).toEqual(before);
    });

    it('refuses stale reviewed details before attempting a claim and scopes the job to its workspace', async () => {
      expect((await invoice()).status).toBe(200);
      const body = review();
      const before = snapshot();
      const batch = vi.spyOn(env.DB, 'batch');
      expect(
        (
          await transition(
            'paid/reviewed',
            JSON.stringify(body),
            'another-workspace',
          )
        ).status,
      ).toBe(404);
      for (const changed of [
        { jobNumber: 'JOB-0901' },
        { customerId: 'other' },
        { total: 265214 },
        { invoicedAt: null },
        { invoicedAt: '2020-01-01T00:00:00Z' },
      ]) {
        const response = await mark({ ...body, ...changed });
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          error: { code: 'JOB_CHANGED' },
        });
      }
      expect(batch).not.toHaveBeenCalled();
      expect(snapshot()).toEqual(before);
    });

    it.each([
      "job_number='JOB-0901'",
      "customer_id='other-customer'",
      'invoiced_at=NULL',
      'total=28001',
      "status='completed'",
    ])(
      'makes no partial changes when %s changes after the read',
      async (assignment) => {
        expect((await invoice()).status).toBe(200);
        const body = review();
        sqlite.raw
          .prepare(
            "INSERT INTO customers(id,workspace_id,first_name,last_name,created_by) VALUES('other-customer',?,'Test','Customer',?)",
          )
          .run(WS, OWNER);
        const batch = env.DB.batch.bind(env.DB);
        let afterChange: ReturnType<typeof snapshot> | undefined;
        env.DB.batch = async (statements) => {
          env.DB.batch = batch;
          sqlite.raw
            .prepare('UPDATE jobs SET ' + assignment + ' WHERE id=?')
            .run(JOB);
          afterChange = snapshot();
          return batch(statements);
        };
        const response = await mark(body);
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          error: { code: 'JOB_CHANGED' },
        });
        expect(snapshot()).toEqual(afterChange);
        if (assignment === 'total=28001') {
          expect((await mark(review())).status).toBe(200);
          expectOneCredit(28001);
        }
      },
    );

    it('accepts a zero-value invoice and explicit null only for a legacy missing issue time', async () => {
      expect((await invoice()).status).toBe(200);
      sqlite.raw
        .prepare('UPDATE jobs SET total=0, invoiced_at=NULL WHERE id=?')
        .run(JOB);
      const body = review();
      expect(
        (await mark({ ...body, invoicedAt: '2020-01-01T00:00:00Z' })).status,
      ).toBe(409);
      expect((await mark(body)).status).toBe(200);
      expectOneCredit(0);
    });

    it('lets only one reviewed mark claim a job even when both reads saw the invoice', async () => {
      expect((await invoice()).status).toBe(200);
      const body = review();
      const batch = env.DB.batch.bind(env.DB);
      env.DB.batch = async (statements) => {
        env.DB.batch = batch;
        const winner = await mark(body);
        expect(winner.status).toBe(200);
        expect(await winner.json()).toMatchObject({
          data: { id: JOB, status: 'paid', total: 265213 },
        });
        return batch(statements);
      };
      expect((await mark(body)).status).toBe(409);
      expect((await mark(body)).status).toBe(409);
      expect((await paid()).status).toBe(400);
      expectOneCredit(265213);
    });
  });

  it('keeps edits to team notes on the job and off the contractor invoice', async () => {
    const edit = async (notes: string) => {
      const req = makeReq(
        `/${JOB}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notes }),
        },
        WS,
      );
      Object.assign(req, { user: { id: OWNER, role: 'owner' } });
      const result = await jobsRouter.fetch(req, env);
      expect(result.status).toBe(200);
      expect(await result.json()).toMatchObject({ data: { id: JOB, notes } });
    };
    const view = async () => {
      const res = await jobsRouter.fetch(
        makeReq(`/${JOB}/invoice`, {}, WS),
        env,
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('content-security-policy')).toBe(INVOICE_CSP);
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(res.headers.get('x-robots-tag')).toContain('noindex');
      return res.text();
    };
    await edit('Team note A');
    expect((await invoice()).status).toBe(200);
    const issued = await view();
    expect(issued).toContain('$2,652.13');
    expect(issued).not.toContain('Team note');
    await edit('Team note B');
    expect(await view()).toBe(issued);
    expect(
      sqlite.raw.prepare('SELECT notes FROM jobs WHERE id=?').get(JOB),
    ).toEqual({ notes: 'Team note B' });
  });

  it('keeps the invoice amount separate from the manual job status even if timestamps drift', async () => {
    expect((await invoice()).status).toBe(200);
    const view = async () => {
      const response = await jobsRouter.fetch(
        makeReq(`/${JOB}/invoice`, {}, WS),
        env,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toContain('no-store');
      return response.text();
    };
    sqlite.raw
      .prepare("UPDATE jobs SET paid_at='2026-03-18T14:00:00Z' WHERE id=?")
      .run(JOB);
    expect(await view()).not.toMatch(/Job marked paid|PAID|Total Due/);
    expect((await paid()).status).toBe(200);
    sqlite.raw.prepare('UPDATE jobs SET paid_at=NULL WHERE id=?').run(JOB);
    const html = await view();
    expect(html).toContain('Job marked paid');
    expect(html).toContain('This job status does not confirm a payment.');
    expect(html).toContain(
      '<dt>Invoice total</dt><dd><strong>$2,652.13</strong>',
    );
    expect(html).not.toMatch(/PAID|Total Due|Payment is due/);
  });

  it('withholds the invoice if its customer no longer belongs to this workspace', async () => {
    expect((await invoice()).status).toBe(200);
    const view = () =>
      jobsRouter.fetch(makeReq(`/${JOB}/invoice`, {}, WS), env);
    expect((await view()).status).toBe(200);
    sqlite.raw.exec(
      "INSERT INTO workspaces (id, name) VALUES ('other', 'Other')",
    );
    sqlite.raw
      .prepare("UPDATE customers SET workspace_id = 'other' WHERE id = ?")
      .run(CUSTOMER);
    expect((await view()).status).toBe(404);
  });

  it('rolls back the job and audit if the customer update fails', async () => {
    expect((await invoice()).status).toBe(200);
    sqlite.raw
      .exec(`CREATE TEMP TRIGGER fail_total BEFORE UPDATE OF total_job_value
      ON customers BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
    await expect(paid()).rejects.toThrow(/fixture failure/);
    expect(
      sqlite.raw
        .prepare('SELECT status, paid_at FROM jobs WHERE id = ?')
        .get(JOB),
    ).toEqual({ status: 'invoiced', paid_at: null });
    expect(
      sqlite.raw
        .prepare(
          "SELECT id FROM activity_log WHERE entity_id = ? AND action = 'paid'",
        )
        .all(JOB),
    ).toHaveLength(0);
    expect(
      sqlite.raw
        .prepare(
          'SELECT total_job_value, job_count FROM customers WHERE id = ?',
        )
        .get(CUSTOMER),
    ).toEqual({ total_job_value: 0, job_count: 0 });
  });

  it.each(['invoice', 'paid'] as const)(
    'refuses %s when the customer belongs to another workspace',
    async (action) => {
      if (action === 'paid') expect((await invoice()).status).toBe(200);
      sqlite.raw.exec(
        "INSERT INTO workspaces (id, name) VALUES ('other', 'Other')",
      );
      sqlite.raw
        .prepare("UPDATE customers SET workspace_id = 'other' WHERE id = ?")
        .run(CUSTOMER);
      const snapshot = () =>
        ['jobs', 'customers', 'activity_log'].map((t) => sqlite.rows(t));
      const before = snapshot();
      expect((await transition(action)).status).toBe(409);
      expect(snapshot()).toEqual(before);
    },
  );

  type Body = {
    data: { status: string; invoiceToken?: string };
    share?: { url: string; message: string };
  };

  it('stores a random token on the row and answers with the public URL built on it', async () => {
    const res = await invoice();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.data.status).toBe('invoiced');

    const row = sqlite
      .rows<{ id: string; invoice_token: string | null }>('jobs')
      .find((j) => j.id === JOB);
    expect(row?.invoice_token).toMatch(/^[0-9a-f-]{36}$/);
    expect(row?.invoice_token).not.toBe(JOB);
    expect(body.data.invoiceToken).toBe(row?.invoice_token);
    // The seeded demo workspace's slug is `demo`.
    expect(body.share?.url).toBe(
      `https://demo.greenput.com/invoice/${row?.invoice_token}`,
    );
    expect(body.share?.message).toContain('Hi Jane');
    expect(body.share?.message).toContain('Panel upgrade');
    expect(body.share?.message).toContain(body.share?.url);
    expect(body.share?.message).not.toMatch(/\bsent\b/i);
  });

  it('keeps an isolated staging invoice private even with an active custom domain', async () => {
    env = { DB: sqlite.db, ENVIRONMENT: 'staging' } as unknown as Env;
    sqlite.raw
      .prepare(
        "UPDATE workspaces SET custom_hostname='www.sample.example', custom_domain_status='active' WHERE id=?",
      )
      .run(WS);
    const res = await invoice();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.data.status).toBe('invoiced');
    expect(body.share).toBeUndefined();
  });

  it('omits share, not the invoice, when the workspace has no site address', async () => {
    sqlite.raw
      .prepare('UPDATE workspaces SET slug = NULL WHERE id = ?')
      .run(WS);
    const res = await invoice();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.data.status).toBe('invoiced');
    expect(body.data.invoiceToken).toBeTruthy();
    expect(body.share).toBeUndefined();
  });

  it('cannot be invoiced twice, so a token is minted once', async () => {
    const first = (await (await invoice()).json()) as Body;
    const res = await invoice();
    expect(res.status).toBe(400);
    const row = sqlite
      .rows<{ id: string; invoice_token: string | null }>('jobs')
      .find((j) => j.id === JOB);
    expect(row?.invoice_token).toBe(first.data.invoiceToken);
  });
});

describe('PATCH status transitions against schema.sql', () => {
  const ROOT = resolve(__dirname, '../../../..');
  const WS = '00000000-0000-4000-8000-000000000001';
  const OWNER = '00000000-0000-4000-8000-000000000002';
  const OPP = '00000000-0000-4000-8000-000000000201';
  const CUSTOMER = '00000000-0000-4000-8000-000000000901';
  const JOB = '00000000-0000-4000-8000-000000000b01';

  let sqlite: SqliteD1;
  let env: Env;

  const seed = (status: string) => {
    sqlite = createSqliteD1({
      files: [
        resolve(ROOT, 'schema.sql'),
        resolve(ROOT, 'scripts/preview/seed.sql'),
      ],
      sql: [
        `INSERT INTO customers (id, workspace_id, first_name, last_name, created_at, updated_at, created_by)
         VALUES ('${CUSTOMER}', '${WS}', 'Jane', 'Smith', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', '${OWNER}')`,
        `INSERT INTO jobs (id, workspace_id, opportunity_id, customer_id, job_number, title, status,
                           scheduled_start, scheduled_end, total, created_at, updated_at, created_by)
         VALUES ('${JOB}', '${WS}', '${OPP}', '${CUSTOMER}', 'JOB-0910', 'Panel upgrade', '${status}',
                 '2027-01-02T09:00:00Z', '2027-01-02T11:00:00Z', 1000,
                 '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', '${OWNER}')`,
      ],
    });
    const store = sqlite;
    onTestFinished(() => store.close());
    env = { DB: sqlite.db, ENVIRONMENT: 'production' } as unknown as Env;
  };

  const patch = (body: unknown) => {
    const req = makeReq(
      `/${JOB}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      WS,
    );
    (req as unknown as Record<string, unknown>)['user'] = {
      id: OWNER,
      role: 'owner',
    };
    return jobsRouter.fetch(req, env);
  };
  const statusNow = () =>
    sqlite
      .rows<{ id: string; status: string }>('jobs')
      .find((j) => j.id === JOB)?.status;

  it.each(['invoicedAt', 'paidAt', 'invoiced_at', 'paid_at'])(
    'rejects the entire edit if it sets or clears the billing stamp %s',
    async (field) => {
      seed('paid');
      const before = sqlite.rows('jobs');
      const audit = sqlite.rows('activity_log');
      for (const value of ['2027-01-02T11:00:00Z', null]) {
        const result = await patch({
          notes: 'Should not be saved',
          [field]: value,
        });
        expect(result.status).toBe(400);
      }
      expect(sqlite.rows('jobs')).toEqual(before);
      expect(sqlite.rows('activity_log')).toEqual(audit);
      expect((await patch({ notes: 'General note' })).status).toBe(200);
    },
  );

  // Every ordered pair of distinct statuses, written out by hand so the
  // test does not just replay the table it is checking.
  const ALLOWED_BY_PATCH: ReadonlyArray<[string, string]> = [
    ['scheduled', 'in_progress'],
    ['scheduled', 'completed'],
    ['scheduled', 'cancelled'],
    ['in_progress', 'scheduled'],
    ['in_progress', 'completed'],
    ['in_progress', 'cancelled'],
    ['completed', 'in_progress'],
    ['cancelled', 'scheduled'],
  ];
  // Legal moves that only their own route may make.
  const ROUTE_ONLY: ReadonlyArray<[string, string]> = [
    ['completed', 'invoiced'],
    ['invoiced', 'paid'],
  ];
  const ALL = [
    'scheduled',
    'in_progress',
    'completed',
    'invoiced',
    'paid',
    'cancelled',
  ];
  const key = ([a, b]: [string, string]) => `${a}>${b}`;
  const listed = new Set([...ALLOWED_BY_PATCH, ...ROUTE_ONLY].map(key));
  const ILLEGAL: Array<[string, string]> = ALL.flatMap((from) =>
    ALL.filter((to) => to !== from && !listed.has(`${from}>${to}`)).map(
      (to) => [from, to] as [string, string],
    ),
  );

  it('covers all 30 edges', () => {
    expect(ALLOWED_BY_PATCH.length + ROUTE_ONLY.length + ILLEGAL.length).toBe(
      30,
    );
    expect(ILLEGAL.map(key)).toEqual(
      expect.arrayContaining(['paid>scheduled', 'invoiced>completed']),
    );
  });

  it.each(ILLEGAL)(
    'refuses %s -> %s with 409 and writes nothing',
    async (from, to) => {
      seed(from);
      const res = await patch({ status: to, title: 'Renamed' });
      expect(res.status).toBe(409);
      const body = (await res.json()) as {
        error: { code: string; message: string };
      };
      expect(body.error.code).toBe('INVALID_TRANSITION');
      expect(body.error.message).toBe(
        `A job cannot move from ${from} to ${to}`,
      );
      expect(statusNow()).toBe(from);
      const title = sqlite
        .rows<{ id: string; title: string }>('jobs')
        .find((j) => j.id === JOB)?.title;
      expect(title).toBe('Panel upgrade');
    },
  );

  it.each(ROUTE_ONLY)(
    'refuses %s -> %s by PATCH: that edge belongs to its own route',
    async (from, to) => {
      seed(from);
      const res = await patch({ status: to });
      expect(res.status).toBe(409);
      const body = (await res.json()) as {
        error: { code: string; message: string };
      };
      expect(body.error.code).toBe('INVALID_TRANSITION');
      expect(body.error.message).toMatch(/^Use the (invoice|mark-paid) action/);
      expect(statusNow()).toBe(from);
    },
  );

  it.each(ALLOWED_BY_PATCH)('allows %s -> %s', async (from, to) => {
    seed(from);
    const res = await patch({ status: to });
    expect(res.status).toBe(200);
    expect(statusNow()).toBe(to);
  });

  it('a same-status PATCH on a paid job still edits other fields', async () => {
    seed('paid');
    const res = await patch({ status: 'paid', notes: 'Paid by check' });
    expect(res.status).toBe(200);
    expect(statusNow()).toBe('paid');
  });
});
