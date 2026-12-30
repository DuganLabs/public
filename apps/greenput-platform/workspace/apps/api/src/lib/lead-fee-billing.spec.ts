import { createHmac } from 'node:crypto';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import { withdrawLead } from '@greenput/shared/pricing';
import type { Env } from '../env';
import { paymentsRouter } from '../routes/payments';
import {
  chargeBookedLeadFee,
  chargePendingLeadFees,
  drainSelfBookedLeadFees,
  reconcileLeadFeeCharge,
  refundLeadFee,
} from './lead-fee-billing';
import { assertCanReceiveLeads } from './lead-billing-gate';
import {
  bookQuotedJob,
  cancelQuotedJob,
} from '../../../tenant-site/src/booking';
import { STRIPE_API_VERSION } from './stripe';

const SCHEMA = resolve(__dirname, '../../../../schema.sql');
const WEBHOOK_SECRET = 'whsec_test_lead_fees';

interface StripeCall {
  url: string;
  method: string;
  body: string;
  idempotencyKey: string | null;
  version: string | null;
}

function signWebhook(payload: string): string {
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WEBHOOK_SECRET)
    .update(`${t}.${payload}`)
    .digest('hex');
  return `t=${t},v1=${v1}`;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('chargeBookedLeadFee', () => {
  let sqlite: SqliteD1;
  const calls: StripeCall[] = [];

  function env(): Env {
    return {
      DB: sqlite.db,
      STRIPE_SECRET_KEY: 'sk_test_lead_fees',
      STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    } as Env;
  }

  function installFetch(opts?: {
    card?: string | null;
    decline?: boolean;
    processing?: boolean;
    unexpectedStatus?: boolean;
    lostChargeResponse?: boolean;
    confirmSucceeds?: boolean;
    waiveOnCreate?: (eventId: string) => void;
    beforeCardLookup?: () => Promise<void>;
    beforeCapture?: () => Promise<void>;
  }): void {
    calls.length = 0;
    vi.stubGlobal(
      'fetch',
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const body = typeof init?.body === 'string' ? init.body : '';
        const headers = new Headers(init?.headers);
        calls.push({
          url,
          method,
          body,
          idempotencyKey: headers.get('Idempotency-Key'),
          version: headers.get('Stripe-Version'),
        });
        const card = opts?.card === undefined ? 'pm_card' : opts.card;
        if (method === 'GET' && /\/customers\/cus_test$/.test(url)) {
          await opts?.beforeCardLookup?.();
          return jsonResponse({
            id: 'cus_test',
            invoice_settings: {
              default_payment_method: card,
            },
          });
        }
        if (url.includes('/payment_methods')) {
          return jsonResponse({
            data: card ? [{ id: card }] : [],
          });
        }
        if (method === 'GET' && url.includes('/payment_intents/pi_fail')) {
          return jsonResponse({
            id: 'pi_fail',
            status: 'requires_payment_method',
            amount: 100,
            currency: 'usd',
          });
        }
        if (
          method === 'POST' &&
          url.includes('/payment_intents/pi_fail/confirm')
        ) {
          await opts?.beforeCapture?.();
          return jsonResponse({
            id: 'pi_fail',
            status:
              opts?.confirmSucceeds === false ? 'requires_action' : 'succeeded',
            amount: 100,
            currency: 'usd',
          });
        }
        if (method === 'POST' && url.endsWith('/payment_intents')) {
          await opts?.beforeCapture?.();
          if (opts?.lostChargeResponse)
            throw Error('Synthetic disconnected response');
          const params = new URLSearchParams(body);
          const eventId = params.get('metadata[meter_event_id]');
          if (eventId) opts?.waiveOnCreate?.(eventId);
          if (opts?.decline) {
            return jsonResponse(
              {
                error: {
                  message: 'Your card was declined.',
                  code: 'card_declined',
                  payment_intent: { id: 'pi_fail' },
                },
              },
              402,
            );
          }
          if (opts?.processing) {
            return jsonResponse({
              id: 'pi_proc',
              status: 'processing',
              amount: 100,
              currency: 'usd',
            });
          }
          return jsonResponse({
            id: 'pi_ok',
            status: opts?.unexpectedStatus ? 'requires_capture' : 'succeeded',
            amount: 100,
            currency: 'usd',
          });
        }
        return jsonResponse(
          { error: { message: `unexpected ${method} ${url}`, code: 'test' } },
          500,
        );
      },
    );
  }

  beforeEach(() => {
    sqlite = createSqliteD1({ files: [SCHEMA] });
  });

  afterEach(() => {
    sqlite.close();
    vi.unstubAllGlobals();
  });

  function seed(opts?: {
    price?: number;
    status?: string;
    stripeCustomer?: string | null;
    paymentIntent?: string | null;
    paymentStatus?: string | null;
    accepted?: boolean;
  }): { workspaceId: string; eventId: string; leadId: string; userId: string } {
    const workspaceId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const leadId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const now = new Date().toISOString();
    sqlite.raw
      .prepare(
        `INSERT INTO workspaces (id, name, slug, email, stripe_customer_id)
         VALUES (?, 'Hi Power Electric', 'hi-power', 'pilot@example.com', ?)`,
      )
      .run(
        workspaceId,
        opts?.stripeCustomer === undefined ? 'cus_test' : opts.stripeCustomer,
      );
    sqlite.raw
      .prepare(
        `INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash, created_at, updated_at)
         VALUES (?, ?, 'Pilot', 'Operator', 'pilot@example.com', 'owner', '', ?, ?)`,
      )
      .run(userId, workspaceId, now, now);
    sqlite.raw
      .prepare(
        `INSERT INTO leads (id, workspace_id, first_name, last_name, status, source, service_type, accepted_at, created_at, updated_at, created_by)
         VALUES (?, ?, 'Ada', 'Home', 'accepted', 'manual', 'electrical', ?, ?, ?, ?)`,
      )
      .run(
        leadId,
        workspaceId,
        opts?.accepted === false ? null : now,
        now,
        now,
        userId,
      );
    sqlite.raw
      .prepare(
        `INSERT INTO lead_meter_events
           (id, workspace_id, lead_id, vertical, service_type, price_usd, status,
            stripe_payment_intent_id, payment_status, created_at)
         VALUES (?, ?, ?, 'electrical', 'electrical', ?, ?, ?, ?, ?)`,
      )
      .run(
        eventId,
        workspaceId,
        leadId,
        opts?.price ?? 1,
        opts?.status ?? 'pending',
        opts?.paymentIntent ?? null,
        opts?.paymentStatus ?? null,
        now,
      );
    return { workspaceId, eventId, leadId, userId };
  }

  async function seedSelfBooking() {
    const { workspaceId, leadId, eventId: seedEvent } = seed();
    sqlite.raw
      .prepare('DELETE FROM lead_meter_events WHERE id = ?')
      .run(seedEvent);
    sqlite.raw
      .prepare('UPDATE leads SET qualified_at = ? WHERE id = ?')
      .run('2027-05-31T00:00:00Z', leadId);
    const session = {
      id: 'quote-fixture',
      workspace_id: workspaceId,
      lead_id: leadId,
    };
    const booking = await bookQuotedJob({
      db: sqlite.db,
      session,
      flow: {
        fsm: {
          id: 'fsm',
          workspace_id: null,
          slug: 'ev-charger-install',
          vertical: 'ev_charger',
          name: 'Charger install',
          description: '',
          current_version_id: 'fsm-v1',
        },
      },
      result: {
        terminal: 'T_standard_install',
        kind: 'quote',
        path: [],
        notices: [],
        answers: { service_zip: '60614' },
        low: 1000,
        high: 1275,
        lines: [],
      },
      startUtc: '2027-06-02T14:00:00.000Z',
      durationMinutes: 120,
      newId: () => crypto.randomUUID(),
      now: new Date('2027-06-01T12:00:00.000Z'),
      enqueueFirstFeeAttempt: true,
    });
    if (booking.kind !== 'booked') throw Error(booking.kind);
    const meter = sqlite.raw
      .prepare(
        'SELECT id, job_id, status, payment_status FROM lead_meter_events WHERE workspace_id = ?',
      )
      .get(workspaceId) as { id: string };
    expect(meter).toMatchObject({
      job_id: booking.jobId,
      status: 'pending',
      payment_status: 'self_booking_queued',
    });
    const staging: Env = {
      ...env(),
      ENVIRONMENT: 'staging',
      SELF_BOOKING_COLLECTION_WORKSPACE_ID: workspaceId,
    };
    return {
      workspaceId,
      leadId,
      eventId: meter.id,
      staging,
      booking,
      session,
    };
  }

  it('collects a committed self-booking once, even with concurrent ticks and replay', async () => {
    installFetch();
    const { staging, workspaceId, eventId } = await seedSelfBooking();
    expect(calls).toHaveLength(0);
    expect(await chargePendingLeadFees(staging, workspaceId)).toEqual({
      attempted: 0,
      paid: 0,
      stillPending: 1,
    });
    const counts = await Promise.all([
      drainSelfBookedLeadFees(staging),
      drainSelfBookedLeadFees(staging),
    ]);
    expect(counts[0] + counts[1]).toBe(1);
    expect(await drainSelfBookedLeadFees(staging)).toBe(0);
    const posts = calls.filter((call) => call.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0].idempotencyKey).toBe('lead-fee-' + eventId);
    expect(new URLSearchParams(posts[0].body).get('amount')).toBe('100');
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      id: eventId,
      status: 'invoiced',
      payment_status: 'paid',
      stripe_payment_intent_id: 'pi_ok',
    });
  });

  it('does not sweep legacy fees or execute outside the scoped staging test cohort', async () => {
    installFetch();
    const { staging, workspaceId, eventId } = await seedSelfBooking();
    for (const disabled of [
      { ...staging, ENVIRONMENT: 'production' },
      { ...staging, STRIPE_SECRET_KEY: undefined },
      { ...staging, STRIPE_SECRET_KEY: 'sk_live_fake_fixture' },
      { ...staging, SELF_BOOKING_COLLECTION_WORKSPACE_ID: undefined },
      { ...staging, SELF_BOOKING_COLLECTION_WORKSPACE_ID: 'another-workspace' },
    ]) {
      expect(await drainSelfBookedLeadFees(disabled)).toBe(0);
    }
    sqlite.raw
      .prepare(
        'UPDATE lead_meter_events SET payment_status = NULL WHERE id = ?',
      )
      .run(eventId);
    expect(await drainSelfBookedLeadFees(staging)).toBe(0);
    expect(calls).toHaveLength(0);
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      workspace_id: workspaceId,
      status: 'pending',
      payment_status: null,
    });
  });

  it('quarantines an ambiguous first attempt and permits only provider reconciliation', async () => {
    installFetch({ lostChargeResponse: true });
    const { staging, eventId, workspaceId } = await seedSelfBooking();
    expect(await drainSelfBookedLeadFees(staging)).toBe(1);
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'pending',
      payment_status: 'self_booking_reconcile',
    });
    expect(await drainSelfBookedLeadFees(staging)).toBe(0);
    expect((await chargePendingLeadFees(staging, workspaceId)).attempted).toBe(
      0,
    );
    expect(await assertCanReceiveLeads(staging, workspaceId)).toMatchObject({
      ok: false,
      code: 'DELIVERY_PAUSED',
    });
    await expect(
      refundLeadFee(staging, eventId, 'fraud'),
    ).rejects.toMatchObject({
      code: 'COLLECTION_RECONCILIATION_REQUIRED',
    });
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    await reconcileLeadFeeCharge(
      staging,
      'succeeded',
      {
        id: 'pi_verified',
        metadata: { kind: 'lead_fee', meter_event_id: eventId },
      },
      '2027-06-01T12:01:00Z',
    );
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'invoiced',
      payment_status: 'paid',
      stripe_payment_intent_id: 'pi_verified',
    });
  });

  it('retains an ordinary cancelled booking fee and pauses delivery on a declined charge', async () => {
    installFetch({ decline: true });
    const { staging, session, booking, workspaceId } = await seedSelfBooking();
    await cancelQuotedJob({
      db: sqlite.db,
      session,
      job: {
        id: booking.jobId,
        scheduledStart: booking.scheduledStart,
        scheduledEnd: booking.scheduledEnd,
      },
      reason: 'no_longer_needed',
      newId: () => crypto.randomUUID(),
      now: new Date('2027-06-01T12:00:30Z'),
    });
    expect(await drainSelfBookedLeadFees(staging)).toBe(1);
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'pending',
      payment_status: 'failed',
      stripe_payment_intent_id: 'pi_fail',
    });
    expect(await assertCanReceiveLeads(staging, workspaceId)).toMatchObject({
      ok: false,
      code: 'DELIVERY_PAUSED',
    });
    expect(await drainSelfBookedLeadFees(staging)).toBe(0);
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('pauses the cohort when a card was removed, without creating an intent', async () => {
    installFetch({ card: null });
    const { staging, workspaceId } = await seedSelfBooking();
    expect(await drainSelfBookedLeadFees(staging)).toBe(1);
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'pending',
      payment_status: 'failed',
      stripe_payment_intent_id: null,
    });
    expect(await assertCanReceiveLeads(staging, workspaceId)).toMatchObject({
      ok: false,
      code: 'DELIVERY_PAUSED',
    });
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
  });

  it('does not call Stripe when the secret is unset and leaves the fee pending', async () => {
    installFetch();
    const { eventId } = seed();
    const bare = { DB: sqlite.db } as Env;
    const result = await chargeBookedLeadFee(bare, eventId);
    expect(result.outcome).toBe('unconfigured');
    expect(calls).toHaveLength(0);
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'pending',
      payment_status: 'unconfigured',
    });
  });

  it('charges $1 off-session once, with no receipt email and no invoice', async () => {
    installFetch();
    const { workspaceId, eventId, leadId } = seed();

    const result = await chargeBookedLeadFee(env(), eventId);

    expect(result).toMatchObject({
      outcome: 'paid',
      status: 'invoiced',
      paymentStatus: 'paid',
      stripePaymentIntentId: 'pi_ok',
    });
    const charge = calls.find(
      (call) => call.method === 'POST' && call.url.endsWith('/payment_intents'),
    );
    expect(charge?.version).toBe(STRIPE_API_VERSION);
    expect(charge?.idempotencyKey).toBe(`lead-fee-${eventId}`);
    expect(charge?.body).toContain('amount=100');
    expect(charge?.body).toContain('currency=usd');
    expect(charge?.body).toContain('customer=cus_test');
    expect(charge?.body).toContain('payment_method=pm_card');
    expect(charge?.body).toContain('off_session=true');
    expect(charge?.body).toContain('confirm=true');
    expect(charge?.body).not.toContain('receipt_email');
    expect(charge?.body).not.toContain('send_invoice');
    expect(charge?.body).toContain(
      `metadata%5Bworkspace_id%5D=${encodeURIComponent(workspaceId)}`,
    );
    expect(charge?.body).toContain(
      `metadata%5Blead_id%5D=${encodeURIComponent(leadId)}`,
    );
    expect(charge?.body).toContain(
      `metadata%5Bmeter_event_id%5D=${encodeURIComponent(eventId)}`,
    );
    expect(charge?.body).toContain('metadata%5Bkind%5D=lead_fee');
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'invoiced',
      payment_status: 'paid',
      stripe_payment_intent_id: 'pi_ok',
    });

    calls.length = 0;
    const again = await chargeBookedLeadFee(env(), eventId);
    expect(again.outcome).toBe('skipped_not_pending');
    expect(calls).toHaveLength(0);
  });

  it('leaves the fee pending when the customer has no saved card', async () => {
    installFetch({ card: null });
    const { eventId } = seed();
    const result = await chargeBookedLeadFee(env(), eventId);
    expect(result.outcome).toBe('no_payment_method');
    expect(
      calls.some(
        (call) =>
          call.method === 'POST' && call.url.includes('/payment_intents'),
      ),
    ).toBe(false);
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'pending',
      payment_status: 'no_payment_method',
      stripe_payment_intent_id: null,
    });
  });

  it('records a decline on the pending row and confirms that intent on retry', async () => {
    installFetch({ decline: true });
    const { eventId } = seed();
    const declined = await chargeBookedLeadFee(env(), eventId);
    expect(declined.outcome).toBe('failed');
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'pending',
      payment_status: 'failed',
      stripe_payment_intent_id: 'pi_fail',
    });

    calls.length = 0;
    installFetch({ confirmSucceeds: true });
    const retried = await chargeBookedLeadFee(env(), eventId);
    expect(retried.outcome).toBe('paid');
    expect(
      calls.some(
        (call) =>
          call.method === 'POST' && call.url.endsWith('/payment_intents'),
      ),
    ).toBe(false);
    const confirm = calls.find((call) => call.url.includes('/confirm'));
    expect(confirm?.method).toBe('POST');
    expect(confirm?.idempotencyKey).toBe(`lead-fee-confirm-${eventId}-pm_card`);
    expect(confirm?.body).toContain('off_session=true');
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'invoiced',
      payment_status: 'paid',
      stripe_payment_intent_id: 'pi_fail',
    });
  });

  it('keeps a processing charge pending until the webhook says it succeeded', async () => {
    installFetch({ processing: true });
    const { eventId } = seed();
    const result = await chargeBookedLeadFee(env(), eventId);
    expect(result.outcome).toBe('processing');
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'pending',
      payment_status: 'processing',
      stripe_payment_intent_id: 'pi_proc',
    });
  });

  it('does not call Stripe for a fee under the card minimum', async () => {
    installFetch();
    const { eventId } = seed({ price: 0 });
    const result = await chargeBookedLeadFee(env(), eventId);
    expect(result.outcome).toBe('below_minimum');
    expect(calls).toHaveLength(0);
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'pending',
      payment_status: 'below_minimum',
    });
  });

  it('skips the provider write when a pending refund wins during card lookup', async () => {
    const { eventId } = seed();
    installFetch({
      beforeCardLookup: async () => {
        await refundLeadFee(env(), eventId, 'platform_fault');
      },
    });
    const result = await chargeBookedLeadFee(env(), eventId);
    expect(result).toMatchObject({
      status: 'refunded',
      outcome: 'skipped_not_pending',
      stripePaymentIntentId: null,
    });
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'refunded',
      refund_reason: 'platform_fault',
    });
  });

  it.each(['create', 'confirm'])(
    'reserves the fee before %s and blocks competing refunds or collections',
    async (operation) => {
      const { eventId, workspaceId } = seed(
        operation === 'confirm'
          ? { paymentIntent: 'pi_fail', paymentStatus: 'failed' }
          : {},
      );
      sqlite.raw.exec("UPDATE lead_meter_events SET notes='prior history'");
      const started = Promise.withResolvers<void>();
      const proceed = Promise.withResolvers<void>();
      installFetch({
        beforeCapture: async () => {
          started.resolve();
          await proceed.promise;
        },
      });
      const collecting = chargeBookedLeadFee(env(), eventId);
      await started.promise;
      try {
        if (operation === 'confirm') {
          // Reordered webhook from the first decline on this same intent.
          await reconcileLeadFeeCharge(
            env(),
            'failed',
            {
              id: 'pi_fail',
              metadata: { kind: 'lead_fee', meter_event_id: eventId },
            },
            new Date().toISOString(),
          );
        }
        await expect(
          refundLeadFee(env(), eventId, 'fraud'),
        ).rejects.toMatchObject({
          code: 'COLLECTION_RECONCILIATION_REQUIRED',
        });
        expect(
          (await chargePendingLeadFees(env(), workspaceId)).attempted,
        ).toBe(0);
        expect((await chargeBookedLeadFee(env(), eventId)).outcome).toBe(
          'skipped_not_pending',
        );
        expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
          status: 'pending',
          payment_status: 'processing',
          refund_reason: null,
        });
      } finally {
        proceed.resolve();
      }
      expect((await collecting).outcome).toBe('paid');
      expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
      expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
        status: 'invoiced',
        payment_status: 'paid',
        refund_reason: null,
        notes: 'prior history',
      });
    },
  );

  it('does not let a stale preflight error clear an ambiguous capture', async () => {
    const { eventId } = seed();
    const started = Promise.withResolvers<void>();
    const proceed = Promise.withResolvers<void>();
    installFetch({
      beforeCardLookup: async () => {
        started.resolve();
        await proceed.promise;
        throw Error('Delayed card lookup failure');
      },
    });
    const stale = chargeBookedLeadFee(env(), eventId);
    await started.promise;
    installFetch({ unexpectedStatus: true });
    const current = await chargeBookedLeadFee(env(), eventId);
    proceed.resolve();
    await stale;
    expect(current.paymentStatus).toBe('processing');
    await expect(refundLeadFee(env(), eventId, 'fraud')).rejects.toMatchObject({
      code: 'COLLECTION_RECONCILIATION_REQUIRED',
    });
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'pending',
      payment_status: 'processing',
      refund_reason: null,
    });
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('quarantines lost ordinary charge responses until verified settlement', async () => {
    const { eventId, workspaceId } = seed();
    installFetch({ lostChargeResponse: true });
    const result = await chargeBookedLeadFee(env(), eventId);
    expect(result.paymentStatus).toBe('processing');
    expect((await chargePendingLeadFees(env(), workspaceId)).attempted).toBe(0);
    expect(await assertCanReceiveLeads(env(), workspaceId)).toMatchObject({
      ok: false,
      code: 'DELIVERY_PAUSED',
    });
    await expect(
      refundLeadFee(env(), eventId, 'platform_fault'),
    ).rejects.toMatchObject({
      code: 'COLLECTION_RECONCILIATION_REQUIRED',
    });
    await reconcileLeadFeeCharge(
      env(),
      'succeeded',
      {
        id: 'pi_verified',
        metadata: { kind: 'lead_fee', meter_event_id: eventId },
      },
      new Date().toISOString(),
    );
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'invoiced',
      payment_status: 'paid',
      stripe_payment_intent_id: 'pi_verified',
      notes: '',
      refund_reason: null,
    });
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('does not refund when the row is waived as the charge captures', async () => {
    const { eventId } = seed();
    installFetch({
      waiveOnCreate: (id) => {
        sqlite.raw
          .prepare(
            `UPDATE lead_meter_events SET status = 'waived', notes = 'withdrawn' WHERE id = ?`,
          )
          .run(id);
      },
    });
    const result = await chargeBookedLeadFee(env(), eventId);
    expect(result.outcome).toBe('skipped_not_pending');
    expect(result.status).toBe('waived');
    expect(calls.some((call) => call.url.includes('/refunds'))).toBe(false);
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'waived',
      stripe_payment_intent_id: 'pi_ok',
    });
  });

  it('leaves an already-collected fee invoiced when the lead is withdrawn', async () => {
    installFetch();
    const { workspaceId, eventId, leadId, userId } = seed();
    await chargeBookedLeadFee(env(), eventId);
    const outcome = await withdrawLead(sqlite.db, {
      workspaceId,
      leadId,
      now: new Date().toISOString(),
      actorUserId: userId,
      newId: () => crypto.randomUUID(),
    });
    expect(outcome.meterEventAdjustment).toBe('left_unchanged');
    expect(sqlite.rows('lead_meter_events')[0]).toMatchObject({
      status: 'invoiced',
      payment_status: 'paid',
    });
  });

  it('collects a still-pending fee and does not charge it twice', async () => {
    installFetch();
    const { workspaceId } = seed();
    const first = await chargePendingLeadFees(env(), workspaceId);
    expect(first).toEqual({ attempted: 1, paid: 1, stillPending: 0 });
    calls.length = 0;
    const second = await chargePendingLeadFees(env(), workspaceId);
    expect(second).toEqual({ attempted: 0, paid: 0, stillPending: 0 });
    expect(calls).toHaveLength(0);
  });
});

describe('lead-fee and subscription webhooks', () => {
  let sqlite: SqliteD1;

  function env(): Env {
    return {
      DB: sqlite.db,
      STRIPE_SECRET_KEY: 'sk_test_lead_fees',
      STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    } as Env;
  }

  beforeEach(() => {
    sqlite = createSqliteD1({ files: [SCHEMA] });
    vi.stubGlobal('fetch', async () =>
      jsonResponse({
        id: 'ch_test',
        receipt_url: 'https://pay.stripe.com/receipts/ch_test',
      }),
    );
  });

  afterEach(() => {
    sqlite.close();
    vi.unstubAllGlobals();
  });

  async function post(event: Record<string, unknown>): Promise<Response> {
    const payload = JSON.stringify(event);
    return paymentsRouter.fetch(
      new Request('https://api.greenput.com/api/payments/webhook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'stripe-signature': signWebhook(payload),
        },
        body: payload,
      }),
      env(),
    );
  }

  function seedLedger(): {
    workspaceId: string;
    pendingId: string;
    waivedId: string;
  } {
    const workspaceId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    sqlite.raw
      .prepare(
        `INSERT INTO workspaces (id, name, slug, email, stripe_customer_id)
         VALUES (?, 'Hi Power Electric', 'hi-power', 'pilot@example.com', 'cus_test')`,
      )
      .run(workspaceId);
    sqlite.raw
      .prepare(
        `INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash, created_at, updated_at)
         VALUES (?, ?, 'Pilot', 'Operator', 'pilot@example.com', 'owner', '', ?, ?)`,
      )
      .run(userId, workspaceId, now, now);

    const pendingLead = crypto.randomUUID();
    const waivedLead = crypto.randomUUID();
    const pendingId = crypto.randomUUID();
    const waivedId = crypto.randomUUID();
    for (const leadId of [pendingLead, waivedLead]) {
      sqlite.raw
        .prepare(
          `INSERT INTO leads (id, workspace_id, first_name, last_name, status, source, service_type, created_at, updated_at, created_by)
           VALUES (?, ?, 'Ada', 'Home', 'accepted', 'manual', 'electrical', ?, ?, ?)`,
        )
        .run(leadId, workspaceId, now, now, userId);
    }
    sqlite.raw
      .prepare(
        `INSERT INTO lead_meter_events
           (id, workspace_id, lead_id, vertical, service_type, price_usd, status,
            stripe_payment_intent_id, payment_status, created_at)
         VALUES (?, ?, ?, 'electrical', 'electrical', 1, 'pending', 'pi_fee', 'processing', ?)`,
      )
      .run(pendingId, workspaceId, pendingLead, now);
    sqlite.raw
      .prepare(
        `INSERT INTO lead_meter_events
           (id, workspace_id, lead_id, vertical, service_type, price_usd, status,
            stripe_payment_intent_id, payment_status, created_at)
         VALUES (?, ?, ?, 'electrical', 'electrical', 1, 'waived', 'pi_waived', NULL, ?)`,
      )
      .run(waivedId, workspaceId, waivedLead, now);
    sqlite.raw
      .prepare(
        `INSERT INTO subscriptions
           (id, workspace_id, stripe_subscription_id, stripe_customer_id, plan, status,
            current_period_start, current_period_end, created_at, updated_at)
         VALUES (?, ?, 'sub_123', 'cus_test', 'starter', 'active', ?, ?, ?, ?)`,
      )
      .run(crypto.randomUUID(), workspaceId, now, now, now, now);
    sqlite.raw
      .prepare(
        `INSERT INTO payments
           (id, workspace_id, stripe_payment_intent_id, amount, currency, status, created_at, updated_at)
         VALUES (?, ?, 'pi_123', 200, 'usd', 'pending', ?, ?)`,
      )
      .run(crypto.randomUUID(), workspaceId, now, now);
    return { workspaceId, pendingId, waivedId };
  }

  it('marks a pending lead-fee charge paid and does not un-waive', async () => {
    const { pendingId } = seedLedger();
    const paid = await post({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_fee',
          metadata: { kind: 'lead_fee', meter_event_id: pendingId },
        },
      },
    });
    expect(paid.status).toBe(200);
    const pending = sqlite.raw
      .prepare(
        'SELECT status, payment_status FROM lead_meter_events WHERE id = ?',
      )
      .get(pendingId) as { status: string; payment_status: string };
    expect(pending).toEqual({ status: 'invoiced', payment_status: 'paid' });

    const waived = await post({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_waived',
          metadata: { kind: 'lead_fee', meter_event_id: 'ignored' },
        },
      },
    });
    expect(waived.status).toBe(200);
    const waivedRow = sqlite.raw
      .prepare(
        'SELECT status, payment_status FROM lead_meter_events WHERE stripe_payment_intent_id = ?',
      )
      .get('pi_waived') as { status: string; payment_status: string | null };
    expect(waivedRow).toEqual({ status: 'waived', payment_status: null });
  });

  it('records a failed lead-fee charge without invoicing it', async () => {
    const { pendingId } = seedLedger();
    const res = await post({
      type: 'payment_intent.payment_failed',
      data: {
        object: {
          id: 'pi_fee',
          metadata: { kind: 'lead_fee', meter_event_id: pendingId },
        },
      },
    });
    expect(res.status).toBe(200);
    const row = sqlite.raw
      .prepare(
        'SELECT status, payment_status FROM lead_meter_events WHERE id = ?',
      )
      .get(pendingId) as { status: string; payment_status: string };
    expect(row).toEqual({ status: 'pending', payment_status: 'failed' });
  });

  it('marks a subscription invoice past_due from either API shape and ignores invoice.paid with no subscription', async () => {
    seedLedger();
    const acacia = await post({
      type: 'invoice.payment_failed',
      data: { object: { id: 'in_sub', subscription: 'sub_123' } },
    });
    expect(acacia.status).toBe(200);
    expect(sqlite.rows('subscriptions')[0]).toMatchObject({
      status: 'past_due',
    });

    sqlite.raw
      .prepare(
        `UPDATE subscriptions SET status = 'active' WHERE stripe_subscription_id = 'sub_123'`,
      )
      .run();
    const basil = await post({
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_basil',
          parent: { subscription_details: { subscription: 'sub_123' } },
        },
      },
    });
    expect(basil.status).toBe(200);
    expect(sqlite.rows('subscriptions')[0]).toMatchObject({
      status: 'past_due',
    });

    const paid = await post({
      type: 'invoice.paid',
      data: { object: { id: 'in_plain', metadata: { kind: 'lead_fees' } } },
    });
    expect(paid.status).toBe(200);
    const meter = sqlite.raw
      .prepare(
        `SELECT status FROM lead_meter_events WHERE stripe_payment_intent_id = 'pi_fee'`,
      )
      .get() as { status: string };
    expect(meter.status).toBe('pending');
  });

  it('reads the subscription period from the item when the parent fields are gone', async () => {
    seedLedger();
    const start = 1_700_000_000;
    const end = 1_702_592_000;
    const res = await post({
      type: 'customer.subscription.updated',
      data: {
        object: {
          id: 'sub_123',
          status: 'active',
          cancel_at_period_end: false,
          items: {
            data: [{ current_period_start: start, current_period_end: end }],
          },
        },
      },
    });
    expect(res.status).toBe(200);
    const row = sqlite.rows<Record<string, unknown>>('subscriptions')[0];
    expect(row?.['current_period_start']).toBe(
      new Date(start * 1000).toISOString(),
    );
    expect(row?.['current_period_end']).toBe(
      new Date(end * 1000).toISOString(),
    );
  });

  it('stores receipt_url from latest_charge and does not treat a job payment as a lead fee', async () => {
    const { workspaceId } = seedLedger();
    sqlite.raw.exec(`
      UPDATE workspaces SET stripe_account_id='shop-destination';
      INSERT INTO customers(id,workspace_id,first_name,last_name,created_by)
        SELECT 'buyer',workspace_id,'Sample','Customer',id FROM users LIMIT 1;
      INSERT INTO opportunities(id,workspace_id,lead_id,customer_id,title,created_by)
        SELECT 'opportunity',workspace_id,id,'buyer','Sample',created_by FROM leads LIMIT 1;
      INSERT INTO jobs(id,workspace_id,opportunity_id,customer_id,job_number,title,scheduled_start,scheduled_end,total,created_by)
        SELECT 'job',workspace_id,id,customer_id,'001',title,'2026-01-01','2026-01-02',200,created_by FROM opportunities;
      UPDATE payments SET job_id='job',customer_id='buyer' WHERE stripe_payment_intent_id='pi_123';
    `);
    const res = await post({
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_123',
          amount: 200,
          amount_received: 200,
          currency: 'usd',
          status: 'succeeded',
          metadata: { workspace_id: workspaceId, job_id: 'job' },
          transfer_data: { destination: 'shop-destination' },
          latest_charge: 'ch_test',
          payment_method_types: ['card'],
        },
      },
    });
    expect(res.status).toBe(200);
    expect(sqlite.rows('payments')[0]).toMatchObject({
      status: 'succeeded',
      receipt_url: 'https://pay.stripe.com/receipts/ch_test',
    });
    const meter = sqlite.raw
      .prepare(
        `SELECT status, payment_status FROM lead_meter_events WHERE stripe_payment_intent_id = 'pi_fee'`,
      )
      .get() as { status: string; payment_status: string };
    expect(meter).toEqual({ status: 'pending', payment_status: 'processing' });
  });
});
