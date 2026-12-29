import { IRequest, Router } from 'itty-router';
import type { Env } from '../env';
import { json, error, newId } from '../lib/response';
import { validate } from '../middleware/validate';
import {
  StripeConnectLinkSchema,
  CreatePaymentIntentSchema,
  CreateDepositSchema,
} from '@greenput/shared/validators';
import {
  createConnectAccount,
  createAccountLink,
  createLoginLink,
  createPaymentIntent,
  invoiceSubscriptionId,
  receiptUrlForPaymentIntent,
  retrieveConnectAccount,
  subscriptionPeriodUnix,
  verifyWebhookSignature,
  StripeError,
} from '../lib/stripe';
import {
  reconcileLeadFeeCharge,
  retryLeadFeesForStripeCustomer,
} from '../lib/lead-fee-billing';
import { reconcileUsageTopUp } from '../lib/usage-balance';
import {
  createDepositForBooking,
  handleDepositWebhookEvent,
  loadDepositById,
} from '../lib/deposits';

export const paymentsRouter = Router({ base: '/api/payments' });

// GET /api/payments — list payments for workspace
paymentsRouter.get('/', async (req: IRequest, env: Env) => {
  const workspaceId = (req as unknown as { workspaceId: string }).workspaceId;
  const url = new URL(req.url);
  const page = Math.max(1, Number(url.searchParams.get('page') ?? '1'));
  const perPage = Math.min(
    100,
    Math.max(1, Number(url.searchParams.get('perPage') ?? '25')),
  );
  const status = url.searchParams.get('status');
  const jobId = url.searchParams.get('jobId');

  let countSql =
    'SELECT COUNT(*) as total FROM payments WHERE workspace_id = ?';
  let listSql = 'SELECT * FROM payments WHERE workspace_id = ?';
  const binds: unknown[] = [workspaceId];

  if (status) {
    countSql += ' AND status = ?';
    listSql += ' AND status = ?';
    binds.push(status);
  }

  if (jobId) {
    countSql += ' AND job_id = ?';
    listSql += ' AND job_id = ?';
    binds.push(jobId);
  }

  listSql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';

  const countResult = await env.DB.prepare(countSql)
    .bind(...binds)
    .first<{ total: number }>();

  const total = countResult?.total ?? 0;

  const results = await env.DB.prepare(listSql)
    .bind(...binds, perPage, (page - 1) * perPage)
    .all();

  return json({
    data: results.results,
    meta: { total, page, perPage },
  });
});

// ── Booking deposits (DORMANT engine in lib/deposits.ts) ───────
// These routes are declared BEFORE /:id so the router does not read
// "deposits" as a payment id.

// POST /api/payments/deposits — the one remaining creation entry
// point for the dormant deposit engine: an authenticated operator
// action on an existing job. Schedule delivery has not created
// deposits since the model was revoked on 2026-10-20 (WS-0), and no
// homeowner-facing surface links to a deposit any more — see the
// DORMANT note at the top of lib/deposits.ts before adding a caller.
paymentsRouter.post(
  '/deposits',
  validate(CreateDepositSchema),
  async (req: IRequest, env: Env) => {
    const workspaceId = (req as unknown as { workspaceId: string }).workspaceId;
    const user = (req as unknown as { user: { id: string } }).user;
    const body = (req as unknown as { validatedBody: { jobId: string } })
      .validatedBody;

    const outcome = await createDepositForBooking(env, {
      workspaceId,
      jobId: body.jobId,
      actorUserId: user.id,
    });

    if (!outcome.created) {
      switch (outcome.reason) {
        case 'job_not_found':
          return error('Job not found', 404, 'NOT_FOUND');
        case 'payments_unavailable':
          return error(
            'Payments are not configured',
            503,
            'PAYMENTS_UNAVAILABLE',
          );
        case 'no_connect_account':
          return error(
            'Payment processing not set up. Complete Stripe Connect onboarding first.',
            400,
            'NO_CONNECT_ACCOUNT',
          );
        case 'no_fee':
          return error(
            'This booking has no charged lead fee to size a deposit from.',
            422,
            'NO_FEE',
          );
        default:
          return error(
            'Stripe could not open the deposit intent. The failure is recorded on the deposit; retrying is safe.',
            502,
            'STRIPE_ERROR',
          );
      }
    }

    return json(
      {
        data: {
          deposit: outcome.deposit,
          ...(outcome.clientSecret
            ? { clientSecret: outcome.clientSecret }
            : {}),
        },
      },
      outcome.alreadyExisted ? 200 : 201,
    );
  },
);

// GET /api/payments/deposits/:id — one deposit
paymentsRouter.get('/deposits/:id', async (req: IRequest, env: Env) => {
  const workspaceId = (req as unknown as { workspaceId: string }).workspaceId;
  const deposit = await loadDepositById(env, workspaceId, req.params['id']);
  if (!deposit) return error('Deposit not found', 404, 'NOT_FOUND');
  return json({ data: deposit });
});

// GET /api/payments/deposits?jobId= — the deposit for a job (at most one)
paymentsRouter.get('/deposits', async (req: IRequest, env: Env) => {
  const workspaceId = (req as unknown as { workspaceId: string }).workspaceId;
  const url = new URL(req.url);
  const jobId = url.searchParams.get('jobId');
  const status = url.searchParams.get('status');

  let sql = 'SELECT * FROM deposits WHERE workspace_id = ?';
  const binds: unknown[] = [workspaceId];
  if (jobId) {
    sql += ' AND job_id = ?';
    binds.push(jobId);
  }
  if (status) {
    sql += ' AND status = ?';
    binds.push(status);
  }
  sql += ' ORDER BY created_at DESC';

  const results = await env.DB.prepare(sql)
    .bind(...binds)
    .all();
  return json({ data: results.results });
});

// GET /api/payments/connect — Stripe Connect state for Settings.
// Registered before /:id so "connect" is not read as a payment id.
paymentsRouter.get('/connect', async (req: IRequest, env: Env) => {
  const workspaceId = (req as unknown as { workspaceId: string }).workspaceId;
  const workspace = await env.DB.prepare(
    'SELECT stripe_account_id FROM workspaces WHERE id = ?',
  )
    .bind(workspaceId)
    .first<{ stripe_account_id: string | null }>();

  if (!workspace?.stripe_account_id) {
    return json({
      data: {
        status: 'not_started',
        chargesEnabled: false,
        payoutsEnabled: false,
      },
    });
  }
  if (!env.STRIPE_SECRET_KEY) {
    return json({
      data: {
        status: 'pending',
        chargesEnabled: false,
        payoutsEnabled: false,
      },
    });
  }
  try {
    const account = await retrieveConnectAccount(
      env,
      workspace.stripe_account_id,
    );
    const chargesEnabled = account.charges_enabled === true;
    const payoutsEnabled = account.payouts_enabled === true;
    return json({
      data: {
        // Login links only work once the account can actually take cards.
        // Until then the button keeps using an account-onboarding link.
        status: chargesEnabled && payoutsEnabled ? 'complete' : 'pending',
        chargesEnabled,
        payoutsEnabled,
      },
    });
  } catch (err) {
    if (err instanceof StripeError) {
      return error(err.message, err.status, err.code);
    }
    throw err;
  }
});

// GET /api/payments/:id — single payment
paymentsRouter.get('/:id', async (req: IRequest, env: Env) => {
  const workspaceId = (req as unknown as { workspaceId: string }).workspaceId;

  const payment = await env.DB.prepare(
    'SELECT * FROM payments WHERE id = ? AND workspace_id = ?',
  )
    .bind(req.params['id'], workspaceId)
    .first();

  if (!payment) return error('Payment not found', 404, 'NOT_FOUND');

  return json({ data: payment });
});

// POST /api/payments/connect/onboard — start Stripe Connect onboarding
paymentsRouter.post('/connect/onboard', async (req: IRequest, env: Env) => {
  const workspaceId = (req as unknown as { workspaceId: string }).workspaceId;

  if (!env.STRIPE_SECRET_KEY) {
    return error('Payments are not configured', 503, 'PAYMENTS_UNAVAILABLE');
  }

  const workspace = await env.DB.prepare(
    'SELECT * FROM workspaces WHERE id = ?',
  )
    .bind(workspaceId)
    .first<Record<string, unknown>>();

  if (!workspace) return error('Workspace not found', 404);

  try {
    let stripeAccountId = workspace['stripe_account_id'] as string | null;

    if (!stripeAccountId) {
      const account = await createConnectAccount(env, {
        email: workspace['email'] as string,
        workspaceId,
      });
      stripeAccountId = account.id;

      await env.DB.prepare(
        'UPDATE workspaces SET stripe_account_id = ? WHERE id = ?',
      )
        .bind(stripeAccountId, workspaceId)
        .run();
    }

    const parsed = StripeConnectLinkSchema.safeParse(
      await req.json().catch(() => ({})),
    );
    const body = parsed.success
      ? parsed.data
      : { refreshUrl: undefined, returnUrl: undefined };

    const accountLink = await createAccountLink(env, {
      accountId: stripeAccountId,
      refreshUrl:
        body.refreshUrl ?? 'https://app.greenput.com/settings/payments',
      returnUrl: body.returnUrl ?? 'https://app.greenput.com/settings/payments',
    });

    return json({ data: { url: accountLink.url } });
  } catch (err) {
    if (err instanceof StripeError) {
      return error(err.message, err.status, err.code);
    }
    throw err;
  }
});

// POST /api/payments/connect/login — Stripe Express dashboard for an
// account that has already finished onboarding. Account Links of type
// account_onboarding are for the incomplete account; a finished one
// uses a login link.
paymentsRouter.post('/connect/login', async (req: IRequest, env: Env) => {
  const workspaceId = (req as unknown as { workspaceId: string }).workspaceId;
  if (!env.STRIPE_SECRET_KEY) {
    return error('Payments are not configured', 503, 'PAYMENTS_UNAVAILABLE');
  }
  const workspace = await env.DB.prepare(
    'SELECT stripe_account_id FROM workspaces WHERE id = ?',
  )
    .bind(workspaceId)
    .first<{ stripe_account_id: string | null }>();
  if (!workspace?.stripe_account_id) {
    return error(
      'Payment processing not set up. Complete Stripe Connect onboarding first.',
      400,
      'NO_CONNECT_ACCOUNT',
    );
  }
  try {
    const link = await createLoginLink(env, workspace.stripe_account_id);
    return json({ data: { url: link.url } });
  } catch (err) {
    if (err instanceof StripeError) {
      return error(err.message, err.status, err.code);
    }
    throw err;
  }
});

// POST /api/payments/intent — create a payment intent for a job
paymentsRouter.post(
  '/intent',
  validate(CreatePaymentIntentSchema),
  async (req: IRequest, env: Env) => {
    const workspaceId = (req as unknown as { workspaceId: string }).workspaceId;
    const user = (req as unknown as { user: { id: string } }).user;

    if (!env.STRIPE_SECRET_KEY) {
      return error('Payments are not configured', 503, 'PAYMENTS_UNAVAILABLE');
    }

    const body = (
      req as unknown as {
        validatedBody: {
          jobId: string;
          amount: number;
          currency: string;
          description?: string;
        };
      }
    ).validatedBody;

    // Do not initiate a payment for a job whose customer has moved out of
    // this workspace. Check the same relationship again at reconciliation.
    const job = await env.DB.prepare(
      `SELECT j.customer_id, j.job_number FROM jobs j
         JOIN customers c ON c.id=j.customer_id AND c.workspace_id=j.workspace_id
        WHERE j.id=? AND j.workspace_id=?`,
    )
      .bind(body.jobId, workspaceId)
      .first<Record<string, unknown>>();

    if (!job) return error('Job not found', 404, 'NOT_FOUND');

    // Get workspace's Stripe Connect account
    const workspace = await env.DB.prepare(
      'SELECT stripe_account_id FROM workspaces WHERE id = ?',
    )
      .bind(workspaceId)
      .first<{ stripe_account_id: string | null }>();

    if (!workspace?.stripe_account_id) {
      return error(
        'Payment processing not set up. Complete Stripe Connect onboarding first.',
        400,
        'NO_CONNECT_ACCOUNT',
      );
    }

    try {
      const paymentIntent = await createPaymentIntent(env, {
        amount: body.amount,
        currency: body.currency,
        connectedAccountId: workspace.stripe_account_id,
        description: body.description ?? `Payment for job ${job['job_number']}`,
        metadata: {
          workspace_id: workspaceId,
          job_id: body.jobId,
        },
      });

      const now = new Date().toISOString();
      const paymentId = newId();

      await env.DB.prepare(
        `INSERT INTO payments (
        id, workspace_id, job_id, customer_id, stripe_payment_intent_id,
        amount, currency, status, description, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          paymentId,
          workspaceId,
          body.jobId,
          job['customer_id'],
          paymentIntent.id,
          body.amount,
          body.currency ?? 'usd',
          'pending',
          body.description ?? `Payment for job ${job['job_number']}`,
          now,
          now,
        )
        .run();

      await env.DB.prepare(
        `INSERT INTO activity_log (id, workspace_id, user_id, entity_type, entity_id, action, meta, created_at)
       VALUES (?, ?, ?, 'job', ?, 'payment_created', ?, ?)`,
      )
        .bind(
          newId(),
          workspaceId,
          user.id,
          body.jobId,
          JSON.stringify({
            paymentId,
            amount: body.amount,
            currency: body.currency ?? 'usd',
          }),
          now,
        )
        .run();

      return json(
        {
          data: {
            paymentId,
            clientSecret: paymentIntent.client_secret,
            stripePaymentIntentId: paymentIntent.id,
          },
        },
        201,
      );
    } catch (err) {
      if (err instanceof StripeError) {
        return error(err.message, err.status, err.code);
      }
      throw err;
    }
  },
);

// The job intent above is a platform destination charge. Compare the amount
// with the exact payment request (a job can have more than one payment).
// The job credit, platform fee and any existing refund are independent.
async function reconcileJobPayment(
  env: Env,
  pi: Record<string, unknown>,
  paid: boolean,
  now: string,
) {
  const metadata = pi['metadata'] as Record<string, unknown> | undefined;
  const transfer = pi['transfer_data'] as Record<string, unknown> | undefined;
  const workspace = metadata?.['workspace_id'];
  const job = metadata?.['job_id'];
  const destination = transfer?.['destination'];
  const id = pi['id'];
  const amount = pi['amount'];
  const currency = pi['currency'];
  if (
    metadata?.['kind'] !== undefined ||
    typeof id !== 'string' ||
    !id.trim() ||
    typeof workspace !== 'string' ||
    !workspace.trim() ||
    typeof job !== 'string' ||
    !job.trim() ||
    typeof destination !== 'string' ||
    !destination.trim() ||
    typeof amount !== 'number' ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    typeof currency !== 'string' ||
    !/^[a-z]{3}$/i.test(currency) ||
    (paid
      ? pi['status'] !== 'succeeded' || pi['amount_received'] !== amount
      : pi['status'] !== 'requires_payment_method' ||
        pi['amount_received'] !== 0)
  )
    return;

  // An intent can retry a decline. Success and refund are terminal here.
  // Repeat all eligibility checks at the write, including after receipt I/O.
  const scope = `stripe_payment_intent_id=? AND workspace_id=? AND job_id=?
    AND amount=? AND lower(currency)=?
    AND (status IN ('pending','processing') OR (status='failed' AND ?=1))
    AND EXISTS (
      SELECT 1 FROM jobs j
      JOIN customers c ON c.id=j.customer_id AND c.workspace_id=j.workspace_id
      JOIN workspaces w ON w.id=j.workspace_id
      WHERE j.id=payments.job_id AND j.workspace_id=payments.workspace_id
        AND j.customer_id=payments.customer_id AND w.stripe_account_id=?)
    AND NOT EXISTS (SELECT 1 FROM lead_meter_events WHERE stripe_payment_intent_id=payments.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM deposits WHERE stripe_payment_intent_id=payments.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM workspace_usage_ledger WHERE stripe_payment_intent_id=payments.stripe_payment_intent_id)`;
  const values = [
    id,
    workspace,
    job,
    amount,
    currency.toLowerCase(),
    paid ? 1 : 0,
    destination,
  ];
  if (!paid) {
    await env.DB.prepare(
      `UPDATE payments SET status='failed',updated_at=? WHERE ${scope}`,
    )
      .bind(now, ...values)
      .run();
    return;
  }

  const candidate = await env.DB.prepare(
    `SELECT id FROM payments WHERE ${scope}`,
  )
    .bind(...values)
    .first<{ id: string }>();
  if (!candidate) return;
  // A missing latest_charge must not fail a matching success. Ignore stale
  // events before looking up a charge so replays cannot clear a receipt.
  const receipt = await receiptUrlForPaymentIntent(env, pi);
  const methods = pi['payment_method_types'];
  const method =
    Array.isArray(methods) && typeof methods[0] === 'string'
      ? methods[0]
      : null;
  // The verified signed event, not the staff "mark paid" action, is evidence.
  // Store it atomically with the matched merchant credit. Legacy success rows
  // without evidence are not promoted to verified invoice payments.
  const evidenceId = 'merchant-capture:' + id;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_log(id,workspace_id,entity_type,entity_id,action,meta,created_at)
       SELECT ?,workspace_id,'job',job_id,'merchant_capture_verified',?,? FROM payments
       WHERE id=? AND ${scope}`,
    ).bind(
      evidenceId,
      JSON.stringify({
        paymentId: candidate.id,
        intentId: id,
        amount,
        currency: currency.toLowerCase(),
      }),
      now,
      candidate.id,
      ...values,
    ),
    env.DB.prepare(
      `UPDATE payments SET status='succeeded',payment_method_type=?,receipt_url=?,updated_at=?
       WHERE id=? AND ${scope}`,
    ).bind(method, receipt, now, candidate.id, ...values),
  ]);
}

// Signed refund objects are observations only. The payment-intent binding
// is already unique and belongs to a merchant job, not the platform fee.
// Track individual refund IDs and statuses; no refund is initiated here.
async function observeMerchantRefund(
  env: Env,
  refund: Record<string, unknown>,
  now: string,
) {
  const id = refund['id'],
    intent = refund['payment_intent'],
    amount = refund['amount'];
  const currency = refund['currency'],
    status = refund['status'];
  if (
    typeof id !== 'string' ||
    !id ||
    typeof intent !== 'string' ||
    !intent ||
    typeof amount !== 'number' ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    typeof currency !== 'string' ||
    typeof status !== 'string' ||
    !['pending', 'requires_action', 'succeeded', 'failed', 'canceled'].includes(
      status,
    )
  )
    return;
  await env.DB.prepare(
    `INSERT OR IGNORE INTO activity_log(id,workspace_id,entity_type,entity_id,action,meta,created_at)
    SELECT ?,p.workspace_id,'job',p.job_id,'merchant_refund_observed',
      json_object('paymentId',p.id,'intentId',p.stripe_payment_intent_id,'refundId',?,'amount',?,'currency',lower(p.currency),'status',?),?
    FROM payments p JOIN jobs j ON j.id=p.job_id AND j.workspace_id=p.workspace_id AND j.customer_id=p.customer_id
    JOIN customers c ON c.id=p.customer_id AND c.workspace_id=p.workspace_id
    WHERE p.stripe_payment_intent_id=? AND lower(p.currency)=? AND p.amount>=?
    AND NOT EXISTS (SELECT 1 FROM lead_meter_events WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM deposits WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM workspace_usage_ledger WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)`,
  )
    .bind(
      'merchant-refund:' + id + ':' + status,
      id,
      amount,
      status,
      now,
      intent,
      currency.toLowerCase(),
      amount,
    )
    .run();
}

// A charge-level refund notification can precede individual refund events.
// Treat any unaccounted-for reported refund amount as uncertain, not as
// a verified receipt or a terminal refund.
async function observeMerchantRefundTotal(
  env: Env,
  charge: Record<string, unknown>,
  now: string,
) {
  const id = charge['id'],
    intent = charge['payment_intent'],
    amount = charge['amount_captured'],
    returned = charge['amount_refunded'];
  const transfer = charge['transfer_data'] as
    Record<string, unknown> | undefined;
  const destination = transfer?.['destination'];
  const currency = charge['currency'];
  if (
    typeof id !== 'string' ||
    !id ||
    typeof intent !== 'string' ||
    !intent ||
    typeof destination !== 'string' ||
    typeof currency !== 'string' ||
    typeof amount !== 'number' ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    typeof returned !== 'number' ||
    !Number.isSafeInteger(returned) ||
    returned <= 0 ||
    returned > amount ||
    charge['paid'] !== true ||
    charge['captured'] !== true
  )
    return;
  await env.DB.prepare(
    `INSERT OR IGNORE INTO activity_log(id,workspace_id,entity_type,entity_id,action,meta,created_at)
    SELECT ?,p.workspace_id,'job',p.job_id,'merchant_refund_total_observed',
      json_object('paymentId',p.id,'intentId',p.stripe_payment_intent_id,'amount',?,'currency',lower(p.currency)),?
    FROM payments p JOIN jobs j ON j.id=p.job_id AND j.workspace_id=p.workspace_id AND j.customer_id=p.customer_id
    JOIN customers c ON c.id=p.customer_id AND c.workspace_id=p.workspace_id
    JOIN workspaces w ON w.id=p.workspace_id
    WHERE p.stripe_payment_intent_id=? AND lower(p.currency)=? AND p.amount=? AND w.stripe_account_id=?
    AND NOT EXISTS (SELECT 1 FROM lead_meter_events WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM deposits WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM workspace_usage_ledger WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)`,
  )
    .bind(
      'merchant-refund-total:' + id + ':' + returned,
      returned,
      now,
      intent,
      currency.toLowerCase(),
      amount,
      destination,
    )
    .run();
}

// POST /api/payments/webhook — Stripe webhook handler (no auth — verified via signature)
paymentsRouter.post('/webhook', async (req: IRequest, env: Env) => {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    return error('Webhook not configured', 503);
  }

  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return error('Missing stripe-signature header', 400, 'MISSING_SIGNATURE');
  }

  const rawBody = await req.text();
  const valid = await verifyWebhookSignature(
    rawBody,
    signature,
    env.STRIPE_WEBHOOK_SECRET,
  );

  if (!valid) {
    return error('Invalid signature', 401, 'INVALID_SIGNATURE');
  }

  const event = JSON.parse(rawBody) as {
    account?: string;
    type: string;
    data: { object: Record<string, unknown> };
  };

  const now = new Date().toISOString();

  switch (event.type) {
    case 'payment_intent.succeeded':
    case 'payment_intent.payment_failed': {
      const pi = event.data.object;
      const metadata = pi['metadata'] as Record<string, unknown> | undefined;
      const paid = event.type === 'payment_intent.succeeded';
      if (
        metadata?.['kind'] === undefined &&
        metadata?.['job_id'] !== undefined
      ) {
        if (event.account == null)
          await reconcileJobPayment(env, pi, paid, now);
        return json({ received: true });
      }
      const result = paid ? 'succeeded' : 'failed';
      await reconcileLeadFeeCharge(env, result, pi, now);
      await reconcileUsageTopUp(env, result, pi);
      break;
    }

    case 'charge.refunded': {
      if (event.account == null)
        await observeMerchantRefundTotal(env, event.data.object, now);
      break;
    }
    case 'refund.created':
    case 'refund.updated':
    case 'refund.failed':
    case 'charge.refund.updated': {
      if (event.account == null)
        await observeMerchantRefund(env, event.data.object, now);
      break;
    }

    case 'customer.subscription.updated': {
      const sub = event.data.object;
      const period = subscriptionPeriodUnix(sub);
      const cancelAtEnd = sub['cancel_at_period_end'] ? 1 : 0;
      if (period) {
        await env.DB.prepare(
          `UPDATE subscriptions SET
            status = ?,
            cancel_at_period_end = ?,
            current_period_start = ?,
            current_period_end = ?,
            updated_at = ?
          WHERE stripe_subscription_id = ?`,
        )
          .bind(
            sub['status'],
            cancelAtEnd,
            new Date(period.start * 1000).toISOString(),
            new Date(period.end * 1000).toISOString(),
            now,
            sub['id'],
          )
          .run();
      } else {
        // Period missing (neither the acacia fields nor the basil item
        // fields). Update status only — do not write an invalid date.
        await env.DB.prepare(
          `UPDATE subscriptions SET
            status = ?,
            cancel_at_period_end = ?,
            updated_at = ?
          WHERE stripe_subscription_id = ?`,
        )
          .bind(sub['status'], cancelAtEnd, now, sub['id'])
          .run();
      }
      break;
    }

    case 'customer.subscription.deleted': {
      const sub = event.data.object;
      await env.DB.prepare(
        'UPDATE subscriptions SET status = ?, updated_at = ? WHERE stripe_subscription_id = ?',
      )
        .bind('canceled', now, sub['id'])
        .run();
      break;
    }

    case 'checkout.session.completed': {
      const session = event.data.object;
      const meta = (session['metadata'] ?? {}) as Record<string, unknown>;
      const customerId =
        typeof session['customer'] === 'string' ? session['customer'] : null;
      let workspaceId =
        typeof meta['workspace_id'] === 'string' ? meta['workspace_id'] : null;

      if (!workspaceId && customerId) {
        const ws = await env.DB.prepare(
          'SELECT id FROM workspaces WHERE stripe_customer_id = ?',
        )
          .bind(customerId)
          .first<{ id: string }>();
        workspaceId = ws?.id ?? null;
      }

      if (workspaceId) {
        await env.DB.prepare(
          `UPDATE workspaces SET billing_status = 'active', updated_at = ? WHERE id = ?`,
        )
          .bind(now, workspaceId)
          .run();

        await env.DB.prepare(
          `INSERT INTO activity_log (id, workspace_id, entity_type, entity_id, action, meta, created_at)
           VALUES (?, ?, 'workspace', ?, 'checkout_completed', ?, ?)`,
        )
          .bind(
            newId(),
            workspaceId,
            String(session['id'] ?? ''),
            JSON.stringify({
              sessionId: session['id'],
              amountTotal: session['amount_total'] ?? null,
              paymentStatus: session['payment_status'] ?? null,
              mode: session['mode'] ?? null,
            }),
            now,
          )
          .run();
      }
      break;
    }

    case 'invoice.payment_failed':
    case 'invoice.paid':
    case 'invoice.payment_succeeded':
    case 'invoice.marked_uncollectible':
    case 'invoice.voided': {
      const invoice = event.data.object;
      const stripeInvoiceId =
        typeof invoice['id'] === 'string' ? invoice['id'] : null;
      const customerId =
        typeof invoice['customer'] === 'string' ? invoice['customer'] : null;
      const meta = (invoice['metadata'] ?? {}) as Record<string, unknown>;
      let workspaceId =
        typeof meta['workspace_id'] === 'string' ? meta['workspace_id'] : null;

      if (!workspaceId && customerId) {
        const ws = await env.DB.prepare(
          'SELECT id FROM workspaces WHERE stripe_customer_id = ?',
        )
          .bind(customerId)
          .first<{ id: string }>();
        workspaceId = ws?.id ?? null;
      }

      if (
        event.type === 'invoice.paid' ||
        event.type === 'invoice.payment_succeeded'
      ) {
        if (stripeInvoiceId && workspaceId) {
          const amountDue = Number(invoice['amount_due'] ?? 0);
          const amountPaid = Number(invoice['amount_paid'] ?? amountDue);
          const currency =
            typeof invoice['currency'] === 'string'
              ? invoice['currency']
              : 'usd';
          const hostedUrl =
            typeof invoice['hosted_invoice_url'] === 'string'
              ? invoice['hosted_invoice_url']
              : null;
          const invoicePdf =
            typeof invoice['invoice_pdf'] === 'string'
              ? invoice['invoice_pdf']
              : null;

          await env.DB.prepare(
            `INSERT INTO stripe_invoices (
               id, workspace_id, stripe_invoice_id, stripe_customer_id,
               amount_due_cents, amount_paid_cents, currency, status,
               hosted_invoice_url, invoice_pdf, paid_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?)
             ON CONFLICT(stripe_invoice_id) DO UPDATE SET
               status = 'paid',
               amount_paid_cents = excluded.amount_paid_cents,
               hosted_invoice_url = COALESCE(excluded.hosted_invoice_url, stripe_invoices.hosted_invoice_url),
               invoice_pdf = COALESCE(excluded.invoice_pdf, stripe_invoices.invoice_pdf),
               paid_at = excluded.paid_at,
               updated_at = excluded.updated_at`,
          )
            .bind(
              newId(),
              workspaceId,
              stripeInvoiceId,
              customerId ?? '',
              amountDue,
              amountPaid,
              currency,
              hostedUrl,
              invoicePdf,
              now,
              now,
              now,
            )
            .run();

          await env.DB.prepare(
            `UPDATE workspaces SET billing_status = 'active', updated_at = ? WHERE id = ?`,
          )
            .bind(now, workspaceId)
            .run();
        }
      } else if (event.type === 'invoice.payment_failed') {
        // Acacia: invoice.subscription. Basil: parent.subscription_details.
        const subId = invoiceSubscriptionId(invoice);
        if (subId) {
          await env.DB.prepare(
            'UPDATE subscriptions SET status = ?, updated_at = ? WHERE stripe_subscription_id = ?',
          )
            .bind('past_due', now, subId)
            .run();
        }
        if (stripeInvoiceId) {
          await env.DB.prepare(
            `UPDATE stripe_invoices SET status = 'open', updated_at = ? WHERE stripe_invoice_id = ?`,
          )
            .bind(now, stripeInvoiceId)
            .run();
        }
      } else if (
        stripeInvoiceId &&
        (event.type === 'invoice.voided' ||
          event.type === 'invoice.marked_uncollectible')
      ) {
        const nextStatus =
          event.type === 'invoice.voided' ? 'void' : 'uncollectible';
        await env.DB.prepare(
          `UPDATE stripe_invoices SET status = ?, updated_at = ? WHERE stripe_invoice_id = ?`,
        )
          .bind(nextStatus, now, stripeInvoiceId)
          .run();
      }
      break;
    }

    case 'charge.dispute.created': {
      const dispute = event.data.object;
      const disputeId =
        typeof dispute['id'] === 'string' ? dispute['id'] : newId();
      const chargeId =
        typeof dispute['charge'] === 'string' ? dispute['charge'] : '';
      const amountCents = Number(dispute['amount'] ?? 0);
      const currency =
        typeof dispute['currency'] === 'string' ? dispute['currency'] : 'usd';
      const reason =
        typeof dispute['reason'] === 'string' ? dispute['reason'] : null;
      const status =
        typeof dispute['status'] === 'string'
          ? dispute['status']
          : 'needs_response';
      const meta = (dispute['metadata'] ?? {}) as Record<string, unknown>;
      const workspaceId =
        typeof meta['workspace_id'] === 'string' ? meta['workspace_id'] : null;

      await env.DB.prepare(
        `INSERT INTO stripe_disputes (
           id, workspace_id, stripe_dispute_id, stripe_charge_id,
           amount_cents, currency, reason, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(stripe_dispute_id) DO UPDATE SET
           status = excluded.status,
           reason = COALESCE(excluded.reason, stripe_disputes.reason),
           updated_at = excluded.updated_at`,
      )
        .bind(
          newId(),
          workspaceId,
          disputeId,
          chargeId,
          amountCents,
          currency,
          reason,
          status,
          now,
          now,
        )
        .run();

      if (workspaceId) {
        await env.DB.prepare(
          `INSERT INTO activity_log (id, workspace_id, entity_type, entity_id, action, meta, created_at)
           VALUES (?, ?, 'workspace', ?, 'dispute_created', ?, ?)`,
        )
          .bind(
            newId(),
            workspaceId,
            disputeId,
            JSON.stringify({ chargeId, amountCents, currency, reason, status }),
            now,
          )
          .run();
      }
      break;
    }

    case 'payment_method.attached':
    case 'customer.updated':
    case 'setup_intent.succeeded':
      // A new or replaced card. Collect any lead fee that is still
      // pending for this customer. No matching workspace is a no-op.
      await retryLeadFeesForStripeCustomer(env, event.type, event.data.object);
      break;

    default:
      // Unhandled event type — acknowledge receipt
      break;
  }

  // Booking deposits reconcile off the same events (lib/deposits.ts):
  // an authorization landing, a declined card, an authorization voided
  // or expired out of band. Job payments above key on the payments
  // table; deposits key on their own — an intent belongs to at most one
  // of them, so the two never fight over an event.
  if (event.type.startsWith('payment_intent.')) {
    await handleDepositWebhookEvent(env, event);
  }

  return json({ received: true });
});
