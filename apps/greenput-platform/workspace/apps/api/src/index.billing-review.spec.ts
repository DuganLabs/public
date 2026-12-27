import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import worker from './index';
import type { Env } from './env';
import { createSession } from './lib/session';
import { createFakeKv } from './test-helpers';

// Two versions of the contractor app can coexist during a release or rollback.
// Exercise the actual Worker mount, session, billing gate and responses. The
// existing route tests handle field validation and individual state changes.
const root = resolve(__dirname, '../../..');
const workspaceId = '00000000-0000-4000-8000-000000000001';
const owner = '00000000-0000-4000-8000-000000000002';
const opportunity = '00000000-0000-4000-8000-000000000201';
const customerId = 'sample-customer';
const job = 'sample-job';
const origin = 'https://app.greenput.com';
const review = { jobNumber: 'JOB-0900', customerId, total: 28001 };
type Action = 'invoice' | 'paid';
type Client = 'legacy' | 'reviewed';

describe('billing review through the Worker during a rolling client update', () => {
  let store: SqliteD1;
  let env: Env;
  let cookie: string;
  const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;

  beforeEach(async () => {
    store = createSqliteD1({
      files: [
        resolve(root, 'schema.sql'),
        resolve(root, 'scripts/preview/seed.sql'),
      ],
    });
    store.raw
      .prepare("UPDATE workspaces SET billing_status='active' WHERE id=?")
      .run(workspaceId);
    store.raw
      .prepare(
        'INSERT INTO customers (id, workspace_id, first_name, last_name, created_by) VALUES (?, ?, ?, ?, ?)',
      )
      .run(customerId, workspaceId, 'Sample', 'Client', owner);
    store.raw
      .prepare(
        `INSERT INTO jobs (id,workspace_id,opportunity_id,customer_id,job_number,title,status,
        scheduled_start,scheduled_end,total,created_by)
       VALUES (?, ?, ?, ?, ?, 'Sample service', 'completed',
        '2027-01-02T09:00:00Z', '2027-01-02T11:00:00Z', ?, ?)`,
      )
      .run(
        job,
        workspaceId,
        opportunity,
        customerId,
        review.jobNumber,
        review.total,
        owner,
      );
    env = {
      DB: store.db,
      SESSIONS: createFakeKv({ now: Date.now() }).kv,
      ENVIRONMENT: 'production',
    } as Env;
    const session = await createSession(env, {
      id: owner,
      workspaceId,
      role: 'owner',
      email: 'owner@example.com',
      firstName: 'Sample',
      lastName: 'Owner',
    });
    cookie = session.cookie.split(';')[0] ?? '';
  });
  afterEach(() => store.close());

  function call(path: string, body?: object, authenticated = true) {
    const headers = new Headers({ origin, 'CF-Connecting-IP': '192.0.2.9' });
    if (authenticated) headers.set('cookie', cookie);
    if (body) headers.set('content-type', 'application/json');
    return worker.fetch(
      new Request(`https://api.greenput.com/api/jobs/${job}/${path}`, {
        method: body ? 'POST' : 'GET',
        headers,
        body: body && JSON.stringify(body),
      }),
      env,
      ctx,
    );
  }

  const state = () => ({
    job: store.raw
      .prepare(
        'SELECT status,invoice_token,invoiced_at,paid_at FROM jobs WHERE id=?',
      )
      .get(job),
    customer: store.raw
      .prepare('SELECT job_count,total_job_value FROM customers WHERE id=?')
      .get(customerId),
    events: store.raw
      .prepare(
        'SELECT action,user_id FROM activity_log WHERE entity_id=? ORDER BY rowid',
      )
      .all(job),
    payments: store.raw
      .prepare('SELECT id FROM payments WHERE job_id=?')
      .all(job),
  });

  it('keeps the new routes behind sign-in and the existing workspace billing gate', async () => {
    const before = state();
    expect((await call('billing-review', undefined, false)).status).toBe(401);
    expect((await call('invoice/reviewed', review, false)).status).toBe(401);
    expect(
      (await call('paid/reviewed', { ...review, invoicedAt: null }, false))
        .status,
    ).toBe(401);
    expect((await call('invoice/reviewed', {})).status).toBe(400);
    store.raw
      .prepare("UPDATE workspaces SET billing_status='past_due' WHERE id=?")
      .run(workspaceId);
    expect((await call('billing-review')).status).toBe(200);
    for (const route of [
      'invoice',
      'invoice/reviewed',
      'paid',
      'paid/reviewed',
    ]) {
      expect((await call(route, {})).status).toBe(402);
    }
    expect(state()).toEqual(before);
  });

  it('rolls back the paid stamp and audit when customer credit fails, then permits one retry', async () => {
    expect((await call('invoice', {})).status).toBe(200);
    const before = state();
    assert.ok(before.job?.invoiced_at);
    const paid = { ...review, invoicedAt: before.job.invoiced_at };
    store.raw
      .exec(`CREATE TEMP TRIGGER refuse_credit BEFORE UPDATE OF job_count ON customers
      BEGIN SELECT RAISE(ABORT, 'synthetic credit interruption'); END`);
    expect((await call('paid/reviewed', paid)).status).toBe(500);
    expect(state()).toEqual(before);
    store.raw.exec('DROP TRIGGER refuse_credit');
    expect((await call('paid/reviewed', paid)).status).toBe(200);
    expect((await call('paid', {})).status).toBe(400);
    expect(state().customer).toEqual({
      job_count: 1,
      total_job_value: review.total,
    });
    expect(state().events.map((event) => event.action)).toEqual([
      'invoiced',
      'paid',
    ]);
    expect(state().payments).toEqual([]);
  });

  it.each(['legacy', 'reviewed'] as const)(
    'keeps exactly one issue and one manual credit when the %s app wins both races',
    async (winner) => {
      const loser = winner === 'legacy' ? 'reviewed' : 'legacy';
      const race = async (action: Action, snapshot: object) => {
        const post = (client: Client) =>
          client === 'legacy'
            ? call(action, {})
            : call(action + '/reviewed', snapshot);
        // Pause one request after its read. Run the competing client through
        // the full middleware chain before letting the first batch commit.
        const batch = env.DB.batch.bind(env.DB);
        let first: Response | undefined;
        env.DB.batch = async (statements) => {
          env.DB.batch = batch;
          first = await post(winner);
          return batch(statements);
        };
        const rejected = await post(loser);
        assert.ok(first);
        expect(first.status).toBe(200);
        expect(rejected.status).toBe(409);
        expect(await rejected.json()).toEqual({
          error: expect.objectContaining({
            code: loser === 'reviewed' ? 'JOB_CHANGED' : 'INVALID_TRANSITION',
          }),
        });
        const committed = state();
        // A retry after a lost response has to leave the winning link intact.
        expect((await post(winner)).status).toBe(
          winner === 'legacy' ? 400 : 409,
        );
        expect(state()).toEqual(committed);
        return first.json();
      };
      const read = await call('billing-review');
      expect(read.status).toBe(200);
      expect(read.headers.get('cache-control')).toContain('no-store');
      expect(read.headers.get('access-control-allow-origin')).toBe(origin);
      expect(await read.json()).toEqual({
        data: {
          ...review,
          id: job,
          title: 'Sample service',
          status: 'completed',
          customerName: 'Sample Client',
          invoicedAt: null,
        },
      });
      const issued = await race('invoice', review);
      const row = state().job;
      assert.ok(row);
      const { invoice_token: token, invoiced_at: invoicedAt } = row;
      expect(token).toEqual(expect.any(String));
      expect(invoicedAt).toEqual(expect.any(String));
      expect(issued).toMatchObject({
        data: {
          id: job,
          invoiceToken: token,
          status: 'invoiced',
          total: review.total,
        },
        share: { url: `https://demo.greenput.com/invoice/${token}` },
      });
      expect(state().customer).toEqual({ job_count: 0, total_job_value: 0 });
      expect(await race('paid', { ...review, invoicedAt })).toMatchObject({
        data: { id: job, status: 'paid', total: review.total },
      });
      expect(state()).toEqual({
        job: {
          status: 'paid',
          invoice_token: token,
          invoiced_at: invoicedAt,
          paid_at: expect.any(String),
        },
        customer: { job_count: 1, total_job_value: review.total },
        events: [
          { action: 'invoiced', user_id: owner },
          { action: 'paid', user_id: owner },
        ],
        payments: [],
      });
    },
  );
});
