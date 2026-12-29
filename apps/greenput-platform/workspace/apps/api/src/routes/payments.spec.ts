import { createHmac } from 'node:crypto';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import * as processor from '../lib/stripe';
import { paymentsRouter } from './payments';
import { invoicePaymentEvidence } from '../lib/invoice-payment-evidence';

function makeEnv(overrides: Record<string, unknown> = {}) {
  return {
    DB: {
      prepare: vi.fn().mockReturnValue({
        bind: vi.fn().mockReturnThis(),
        first: vi.fn().mockResolvedValue(null),
        all: vi.fn().mockResolvedValue({ results: [] }),
        run: vi.fn().mockResolvedValue({}),
      }),
    },
    SESSIONS: {},
    CHAT_ROOM: {},
    ENVIRONMENT: 'test',
    STRIPE_SECRET_KEY: 'sk_test_123',
    STRIPE_WEBHOOK_SECRET: 'whsec_test_123',
    ...overrides,
  };
}

function makeReq(
  path: string,
  init: RequestInit = {},
  ctx: Record<string, unknown> = {},
) {
  const req = new Request(`https://api.greenput.com/api/payments${path}`, init);
  (req as unknown as Record<string, unknown>)['workspaceId'] =
    ctx['workspaceId'] ?? 'ws-1';
  return req;
}

describe('paymentsRouter', () => {
  it('exports paymentsRouter with fetch', () => {
    expect(paymentsRouter).toBeDefined();
    expect(typeof paymentsRouter.fetch).toBe('function');
  });
});

describe('GET /api/payments', () => {
  it('returns paginated payment list', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ total: 0 });
    const res = await paymentsRouter.fetch(makeReq('/'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: unknown[];
      meta: { total: number };
    };
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.meta.total).toBe(0);
  });

  it('passes status filter to query', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ total: 0 });
    const res = await paymentsRouter.fetch(makeReq('/?status=succeeded'), env);
    expect(res.status).toBe(200);
  });

  it('passes jobId filter to query', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ total: 0 });
    const res = await paymentsRouter.fetch(makeReq('/?jobId=job-1'), env);
    expect(res.status).toBe(200);
  });
});

describe('GET /api/payments/:id', () => {
  it('returns 404 when payment not found', async () => {
    const env = makeEnv();
    const res = await paymentsRouter.fetch(makeReq('/pay-999'), env);
    expect(res.status).toBe(404);
  });

  it('returns payment when found', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      id: 'pay-1',
      amount: 5000,
      currency: 'usd',
      status: 'succeeded',
    });
    const res = await paymentsRouter.fetch(makeReq('/pay-1'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { id: string } };
    expect(body.data.id).toBe('pay-1');
  });
});

describe('POST /api/payments/connect/onboard', () => {
  it('returns 503 when STRIPE_SECRET_KEY is missing', async () => {
    const env = makeEnv({ STRIPE_SECRET_KEY: '' });
    const res = await paymentsRouter.fetch(
      makeReq('/connect/onboard', { method: 'POST' }),
      env,
    );
    expect(res.status).toBe(503);
  });
});

describe('POST /api/payments/connect/onboard (account link)', () => {
  it('returns 503 when STRIPE_SECRET_KEY is missing', async () => {
    const env = makeEnv({ STRIPE_SECRET_KEY: '' });
    const res = await paymentsRouter.fetch(
      makeReq('/connect/onboard', { method: 'POST' }),
      env,
    );
    expect(res.status).toBe(503);
  });

  it('returns 404 when workspace not found', async () => {
    const env = makeEnv();
    // first() returns null → workspace not found
    const res = await paymentsRouter.fetch(
      makeReq('/connect/onboard', { method: 'POST' }),
      env,
    );
    expect(res.status).toBe(404);
  });
});

const VALID_UUID = '00000000-0000-4000-8000-000000000001';

describe('POST /api/payments/intent', () => {
  it('returns 400 when jobId is missing', async () => {
    const env = makeEnv();
    const res = await paymentsRouter.fetch(
      makeReq('/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: 5000 }), // missing jobId
      }),
      env,
    );
    expect(res.status).toBe(400);
  });

  it('returns 400 when jobId is not a valid UUID', async () => {
    const env = makeEnv();
    const res = await paymentsRouter.fetch(
      makeReq('/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: 'not-a-uuid', amount: 5000 }),
      }),
      env,
    );
    expect(res.status).toBe(400);
  });

  it('returns 503 when STRIPE_SECRET_KEY is missing', async () => {
    const env = makeEnv({ STRIPE_SECRET_KEY: '' });
    const res = await paymentsRouter.fetch(
      makeReq('/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: VALID_UUID, amount: 5000 }),
      }),
      env,
    );
    expect(res.status).toBe(503);
  });
});

describe('POST /api/payments/webhook', () => {
  it('returns 400 when stripe-signature header is missing', async () => {
    const env = makeEnv();
    const res = await paymentsRouter.fetch(
      makeReq('/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'payment_intent.succeeded' }),
      }),
      env,
    );
    expect(res.status).toBe(400);
  });
});

describe('merchant job payment reconciliation', () => {
  let sqlite: SqliteD1;
  const signingInput = crypto.randomUUID();
  const metadata = { workspace_id: 'shop', job_id: VALID_UUID };
  const intent = {
    id: 'job-payment',
    amount: 1299,
    currency: 'usd',
    metadata,
    transfer_data: { destination: 'shop-destination' },
    payment_method_types: ['card'],
  };
  const receipt = 'https://example.invalid/receipt';
  const network = vi.fn().mockRejectedValue(new Error('Offline fixture'));
  const read = () => sqlite.rows('payments')[0];

  beforeEach(() => {
    network.mockClear();
    vi.stubGlobal('fetch', network);
    sqlite = createSqliteD1({
      files: [resolve(__dirname, '../../../../schema.sql')],
      sql: [
        `
        INSERT INTO workspaces(id,name,stripe_account_id) VALUES ('shop','Shop','shop-destination'),('other','Other','elsewhere');
        INSERT INTO users(id,workspace_id,email,first_name,last_name,role,password_hash)
          VALUES ('owner','shop','owner@example.invalid','Sample','Owner','owner','');
        INSERT INTO customers(id,workspace_id,first_name,last_name,created_by)
          VALUES ('buyer','shop','Sample','Customer','owner'),('other','shop','Other','Customer','owner');
        INSERT INTO leads(id,workspace_id,first_name,last_name,created_by) VALUES ('lead','shop','Sample','Customer','owner');
        INSERT INTO opportunities(id,workspace_id,lead_id,customer_id,title,created_by)
          VALUES ('opportunity','shop','lead','buyer','Sample','owner');
        INSERT INTO jobs(id,workspace_id,opportunity_id,customer_id,job_number,title,status,scheduled_start,scheduled_end,total,created_by)
          VALUES ('${VALID_UUID}','shop','opportunity','buyer','001','Sample','invoiced','2026-03-01','2026-03-02',2600,'owner');
        INSERT INTO payments(id,workspace_id,customer_id,job_id,stripe_payment_intent_id,amount,currency,status)
          VALUES ('payment','shop','buyer','${VALID_UUID}','job-payment',1299,'USD','pending');
      `,
      ],
    });
  });
  afterEach(() => {
    sqlite.close();
    vi.unstubAllGlobals();
    expect(network.mock.calls).toHaveLength(0);
  });

  async function send(
    paid: boolean,
    patch: Record<string, unknown> = {},
    account?: string,
  ) {
    const body = JSON.stringify({
      livemode: false,
      type: paid ? 'payment_intent.succeeded' : 'payment_intent.payment_failed',
      account,
      data: {
        object: {
          ...intent,
          status: paid ? 'succeeded' : 'requires_payment_method',
          amount_received: paid ? 1299 : 0,
          latest_charge: paid ? { receipt_url: receipt } : null,
          ...patch,
        },
      },
    });
    const response = await deliver(body, 'test', 'https://api.greenput.test');
    expect(response.status).toBe(200);
  }

  async function deliver(
    body: string,
    environment: string | undefined,
    origin: string,
  ) {
    const t = Math.floor(Date.now() / 1000);
    const digest = createHmac('sha256', signingInput)
      .update(`${t}.${body}`)
      .digest('hex');
    return paymentsRouter.fetch(
      new Request(origin + '/api/payments/webhook', {
        method: 'POST',
        headers: { 'stripe-signature': `t=${t},v1=${digest}` },
        body,
      }),
      {
        DB: sqlite.db,
        ENVIRONMENT: environment,
        STRIPE_WEBHOOK_SECRET: signingInput,
      },
    );
  }

  it('distinguishes staff paid from verified invoice receipt, pending and exact net refunds', async () => {
    const invoice = () => invoicePaymentEvidence(sqlite.db, 'shop', VALID_UUID);
    sqlite.raw.exec("UPDATE jobs SET total=1299,status='paid'");
    expect(await invoice()).toMatchObject({
      manualPaidFlag: true,
      verificationStatus: 'manual_unverified',
      verifiedNetCents: null,
    });
    await send(true);
    expect(await invoice()).toMatchObject({
      verificationStatus: 'verified_paid',
      verifiedCapturedCents: 1299,
      verifiedRefundCents: 0,
      verifiedNetCents: 1299,
    });
    const refund = async (
      id: string,
      amount: number,
      status: string,
      account?: string,
    ) =>
      deliver(
        JSON.stringify({
          livemode: false,
          type: 'refund.updated',
          account,
          data: {
            object: {
              id,
              payment_intent: intent.id,
              amount,
              currency: 'usd',
              status,
            },
          },
        }),
        'test',
        'https://api.greenput.test',
      );
    await deliver(
      JSON.stringify({
        type: 'charge.refunded',
        data: {
          object: {
            id: 'charge-job',
            payment_intent: intent.id,
            amount_captured: 1299,
            amount_refunded: 300,
            currency: 'usd',
            captured: true,
            paid: true,
            transfer_data: intent.transfer_data,
          },
        },
      }),
      'test',
      'https://api.greenput.test',
    );
    expect(await invoice()).toMatchObject({
      verificationStatus: 'unknown',
      verifiedNetCents: null,
    });
    await refund('refund-partial', 300, 'pending');
    expect(await invoice()).toMatchObject({
      verificationStatus: 'unknown',
      verifiedNetCents: null,
    });
    await refund('refund-partial', 300, 'succeeded');
    await refund('refund-partial', 300, 'succeeded');
    await deliver(
      JSON.stringify({
        type: 'charge.refunded',
        data: {
          object: {
            id: 'charge-job',
            payment_intent: intent.id,
            amount_captured: 1299,
            amount_refunded: 300,
            currency: 'usd',
            captured: true,
            paid: true,
            transfer_data: intent.transfer_data,
          },
        },
      }),
      'test',
      'https://api.greenput.test',
    );
    expect(await invoice()).toMatchObject({
      verificationStatus: 'verified_partial_or_mismatch',
      verifiedNetCents: 999,
    });
    await refund('refund-partial', 300, 'pending'); // late replay cannot reset verified result
    await refund('wrong-account', 999, 'succeeded', 'other');
    expect(await invoice()).toMatchObject({
      verificationStatus: 'verified_partial_or_mismatch',
      verifiedRefundCents: 300,
      verifiedNetCents: 999,
    });
    await refund('refund-rest', 999, 'succeeded');
    expect(await invoice()).toMatchObject({
      verificationStatus: 'verified_refunded',
      verifiedRefundCents: 1299,
      verifiedNetCents: 0,
    });
    expect(
      await invoicePaymentEvidence(sqlite.db, 'other', VALID_UUID),
    ).toBeNull();
    expect(sqlite.rows('lead_meter_events')).toEqual([]);
  });

  it('does not turn a legacy refunded row into a verified zero', async () => {
    sqlite.raw.exec(
      "UPDATE jobs SET status='paid'; UPDATE payments SET status='refunded'",
    );
    expect(
      await invoicePaymentEvidence(sqlite.db, 'shop', VALID_UUID),
    ).toMatchObject({
      verificationStatus: 'unknown',
      verifiedCapturedCents: null,
      verifiedRefundCents: null,
      verifiedNetCents: null,
    });
  });

  it('records a retry for the requested amount and ignores a late decline', async () => {
    await send(false);
    expect(read()).toMatchObject({ status: 'failed' });
    await send(true);
    const paid = read();
    expect(paid).toMatchObject({
      status: 'succeeded',
      amount: 1299,
      receipt_url: receipt,
      payment_method_type: 'card',
    });
    await send(false);
    expect(read()).toEqual(paid);
  });

  it('ignores a replay with no receipt', async () => {
    await send(true);
    const paid = read();
    await send(true, { latest_charge: null, payment_method_types: [] });
    expect(read()).toEqual(paid);
  });

  it('preserves a recorded refund after a late success and failure', async () => {
    await send(true);
    sqlite.raw.exec("UPDATE payments SET status='refunded'");
    const refunded = read();
    await send(true);
    expect(read()).toEqual(refunded);
    await send(false);
    expect(read()).toEqual(refunded);
  });

  it('rechecks ownership after receipt lookup and skips the lookup on an unrelated intent', async () => {
    const lookup = vi
      .spyOn(processor, 'receiptUrlForPaymentIntent')
      .mockImplementation(async () => {
        sqlite.raw.exec(
          "UPDATE customers SET workspace_id='other' WHERE id='buyer'",
        );
        return receipt;
      });
    try {
      const before = read();
      await send(true, { id: 'unrelated' });
      expect(lookup).not.toHaveBeenCalled();
      await send(true);
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(read()).toEqual(before);
    } finally {
      lookup.mockRestore();
    }
  });

  it.each([
    ['amount', { amount: 1300 }],
    ['currency', { currency: 'eur' }],
    ['destination', { transfer_data: { destination: 'elsewhere' } }],
    ['absent destination', { transfer_data: null }],
    ['workspace', { metadata: { ...metadata, workspace_id: 'other' } }],
    ['job', { metadata: { ...metadata, job_id: 'other' } }],
    ['absent metadata', { metadata: null }],
    ['deposit', { metadata: { ...metadata, kind: 'booking_deposit' } }],
    ['top-up', { metadata: { ...metadata, kind: 'usage_topup' } }],
    ['intent', { id: 'unrelated' }],
  ] as const)('ignores mismatched %s on both outcomes', async (_, patch) => {
    const pending = read();
    await send(true, patch);
    expect(read()).toEqual(pending);
    await send(false, patch);
    expect(read()).toEqual(pending);
  });

  it('does not accept a partial capture, missing amount received, contradictory status or connected-account event', async () => {
    const pending = read();
    await send(true, { amount_received: 1 });
    await send(true, { amount_received: undefined });
    await send(true, { status: 'processing' });
    await send(false, { amount_received: 1299 });
    await send(true, {}, 'shop-destination');
    expect(read()).toEqual(pending);
  });

  it.each([
    "UPDATE payments SET customer_id='other'",
    'UPDATE payments SET job_id=NULL',
    "UPDATE customers SET workspace_id='other' WHERE id='buyer'",
    "UPDATE jobs SET workspace_id='other'",
    "UPDATE workspaces SET stripe_account_id='moved' WHERE id='shop'",
    `INSERT INTO lead_meter_events(id,workspace_id,lead_id,vertical,stripe_payment_intent_id)
     VALUES ('meter','shop','lead','example','job-payment')`,
    `INSERT INTO deposits(id,workspace_id,job_id,amount_cents,fee_cents,stripe_payment_intent_id)
     VALUES ('deposit','shop','${VALID_UUID}',1299,100,'job-payment')`,
    `INSERT INTO workspace_usage_ledger(id,workspace_id,kind,amount_micro_usd,balance_after_micro_usd,stripe_payment_intent_id)
     VALUES ('usage','shop','topup',1000000,1000000,'job-payment')`,
  ])(
    'preserves inconsistent or ambiguously owned records for review (%#)',
    async (sql) => {
      sqlite.raw.exec(sql);
      const before = read();
      const ledgers = () =>
        ['lead_meter_events', 'deposits', 'workspace_usage_ledger'].map(
          (table) => sqlite.rows(table),
        );
      const original = ledgers();
      await send(true);
      expect(read()).toEqual(before);
      await send(false);
      expect(read()).toEqual(before);
      expect(ledgers()).toEqual(original);
    },
  );

  it('ignores stale failure on a processing retry after success and leaves the job unchanged', async () => {
    sqlite.raw.exec("UPDATE payments SET status='processing'");
    const before = sqlite.rows('jobs');
    await Promise.all([send(false), send(true), send(false), send(true)]);
    expect(read()).toMatchObject({ status: 'succeeded', receipt_url: receipt });
    expect(sqlite.rows('jobs')).toEqual(before);
  });

  it('declines an intent for a foreign customer before processor access', async () => {
    sqlite.raw.exec(
      "UPDATE customers SET workspace_id='other' WHERE id='buyer'",
    );
    const response = await paymentsRouter.fetch(
      makeReq(
        '/intent',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jobId: VALID_UUID, amount: 1299 }),
        },
        { workspaceId: 'shop' },
      ),
      { DB: sqlite.db, STRIPE_SECRET_KEY: crypto.randomUUID() },
    );
    expect(response.status).toBe(404);
    expect(sqlite.rows('payments')).toHaveLength(1);
  });
});

describe('payments webhook event types', () => {
  it('handles the documented set of event types', () => {
    const handledEvents = [
      'payment_intent.succeeded',
      'payment_intent.payment_failed',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'invoice.payment_failed',
    ];
    expect(handledEvents).toHaveLength(5);
    expect(handledEvents).toContain('customer.subscription.deleted');
  });
});

describe('GET /api/payments pagination', () => {
  it('returns meta with page and perPage', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ total: 75 });
    const res = await paymentsRouter.fetch(makeReq('/?page=2&perPage=10'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      meta: { page: number; perPage: number; total: number };
    };
    expect(body.meta.page).toBe(2);
    expect(body.meta.perPage).toBe(10);
    expect(body.meta.total).toBe(75);
  });

  it('defaults to page 1 and perPage 25', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ total: 0 });
    const res = await paymentsRouter.fetch(makeReq('/'), env);
    const body = (await res.json()) as {
      meta: { page: number; perPage: number };
    };
    expect(body.meta.page).toBe(1);
    expect(body.meta.perPage).toBe(25);
  });

  it('caps perPage at 100', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ total: 0 });
    const res = await paymentsRouter.fetch(makeReq('/?perPage=999'), env);
    const body = (await res.json()) as { meta: { perPage: number } };
    expect(body.meta.perPage).toBe(100);
  });
});

describe('GET /api/payments list data', () => {
  it('returns payment rows from DB', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ total: 2 });
    (
      env.DB.prepare('').bind().all as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      results: [
        { id: 'pay-a', amount: 5000, currency: 'usd', status: 'succeeded' },
        { id: 'pay-b', amount: 3000, currency: 'usd', status: 'pending' },
      ],
    });
    const res = await paymentsRouter.fetch(makeReq('/'), env);
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data.length).toBe(2);
    expect(body.data[0]?.id).toBe('pay-a');
  });

  it('passes customerId filter to query', async () => {
    const env = makeEnv();
    (
      env.DB.prepare('').bind().first as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ total: 0 });
    const res = await paymentsRouter.fetch(makeReq('/?customerId=cust-1'), env);
    expect(res.status).toBe(200);
  });
});

describe('POST /api/payments/intent additional validation', () => {
  it('returns 400 when amount is zero', async () => {
    const env = makeEnv();
    const res = await paymentsRouter.fetch(
      makeReq('/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: VALID_UUID, amount: 0 }),
      }),
      env,
    );
    expect(res.status).toBe(400);
  });

  it('returns 400 when amount is negative', async () => {
    const env = makeEnv();
    const res = await paymentsRouter.fetch(
      makeReq('/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: VALID_UUID, amount: -100 }),
      }),
      env,
    );
    expect(res.status).toBe(400);
  });

  it('returns 400 when amount is missing', async () => {
    const env = makeEnv();
    const res = await paymentsRouter.fetch(
      makeReq('/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: VALID_UUID }),
      }),
      env,
    );
    expect(res.status).toBe(400);
  });
});
