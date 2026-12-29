import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import {
  base64UrlEncode,
  base64UrlDecode,
  decodeUtf8,
  utf8Bytes,
} from '../lib/base64url';
import { IRequest, Router } from 'itty-router';
import type { Env } from '../env';
import {
  json,
  error,
  notFound,
  unauthorized,
  newId,
  paginate,
} from '../lib/response';
import { validate } from '../middleware/validate';
import {
  CustomerPortalMagicLinkSchema,
  DecideChangeOrderSchema,
} from '@greenput/shared/validators';
import { approveHomeownerChange } from './change-orders';
import { appendCommsEvent } from './comms';
import { rpOriginRefusal } from '../lib/webauthn-origin';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type { AuthenticatorTransportFuture } from '@simplewebauthn/types';
import {
  sendEmailVerification,
  validateEmailAddress,
} from '../lib/email-validation';

export const portalRouter = Router({ base: '/api/portal' });

const PORTAL_SESSION_TTL = 60 * 60 * 24 * 7; // 7 days
const MAGIC_LINK_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CHALLENGE_TTL_SECONDS = 300; // 5 minutes

interface PortalSession {
  // Legacy provider-scoped sessions carry customerId + workspaceId.
  customerId?: string;
  workspaceId?: string;
  // Global consumer sessions carry consumerId and may also carry a linked
  // customer/workspace for a single provider.
  consumerId?: string;
  email: string;
  firstName: string;
  lastName: string;
}

/** A provider workspace this consumer is linked to (via consumer_provider_links). */
interface ConsumerProviderLink {
  workspaceId: string;
  customerId: string;
  providerName: string;
}

function getCookieValue(cookieHeader: string, name: string): string | null {
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function buildPortalCookie(token: string, env: Env, maxAge: number): string {
  const parts = [`gp_portal=${token}`, 'HttpOnly', 'Secure', 'Path=/'];
  parts.push(`Max-Age=${maxAge}`);

  if (env.ENVIRONMENT === 'production') {
    parts.push('Domain=.greenput.com');
    parts.push('SameSite=Lax');
  } else if (env.ENVIRONMENT === 'staging') {
    parts.push('Domain=.greenput.site');
    parts.push('SameSite=Lax');
  } else {
    parts.push('SameSite=Lax');
  }

  return parts.join('; ');
}

async function requirePortalAuth(
  request: IRequest & { portalUser?: PortalSession },
  env: Env,
): Promise<Response | void> {
  const cookieHeader = request.headers.get('cookie') ?? '';
  const token = getCookieValue(cookieHeader, 'gp_portal');

  if (!token) return unauthorized();

  const raw = await env.SESSIONS.get(`portal:${token}`);
  if (!raw) return unauthorized();

  try {
    const session: PortalSession = JSON.parse(raw);
    request.portalUser = session;
  } catch {
    return unauthorized();
  }
}

/**
 * WebAuthn relying-party config — identical rules to routes/webauthn.ts so a
 * consumer passkey and a contractor passkey share one RP per hostname.
 */
function rpConfig(
  env: Env,
  requestOrigin?: string,
): { rpID: string; rpName: string; origins: string[] } {
  if (env.ENVIRONMENT === 'development') {
    return {
      rpID: 'localhost',
      rpName: 'Greenput',
      origins: ['http://localhost:4200'],
    };
  }

  if (requestOrigin) {
    const pagesMatch = requestOrigin.match(
      /^https:\/\/[a-z0-9-]+\.(greenput-app\.pages\.dev)$/,
    );
    if (pagesMatch) {
      return {
        rpID: pagesMatch[1],
        rpName: 'Greenput',
        origins: [requestOrigin],
      };
    }
    if (/^https:\/\/app\.greenput\.site$/.test(requestOrigin)) {
      return {
        rpID: 'greenput.site',
        rpName: 'Greenput',
        origins: [requestOrigin],
      };
    }
  }

  return {
    rpID: 'greenput.com',
    rpName: 'Greenput',
    origins: ['https://app.greenput.com'],
  };
}

/** All provider workspaces a global consumer is linked to, with display names. */
async function loadConsumerLinks(
  env: Env,
  consumerId: string,
): Promise<ConsumerProviderLink[]> {
  const { results } = await env.DB.prepare(
    `SELECT l.workspace_id, l.customer_id, w.name AS provider_name
     FROM consumer_provider_links l
     JOIN workspaces w ON w.id = l.workspace_id
     WHERE l.consumer_id = ?
     ORDER BY l.created_at ASC`,
  )
    .bind(consumerId)
    .all<{
      workspace_id: string;
      customer_id: string;
      provider_name: string;
    }>();

  return (results ?? []).map((row) => ({
    workspaceId: row.workspace_id,
    customerId: row.customer_id,
    providerName: row.provider_name,
  }));
}

/** True when the session is a global consumer whose links should be honoured. */
function isGlobalConsumer(
  session: PortalSession,
): session is PortalSession & { consumerId: string } {
  return (
    typeof session.consumerId === 'string' && session.consumerId.length > 0
  );
}

/** Find the signed-in consumer's link (customer row) for a specific workspace. */
async function findConsumerWorkspaceLink(
  env: Env,
  consumerId: string,
  workspaceId: string,
): Promise<{ customerId: string } | null> {
  const row = await env.DB.prepare(
    `SELECT customer_id FROM consumer_provider_links
     WHERE consumer_id = ? AND workspace_id = ?
     LIMIT 1`,
  )
    .bind(consumerId, workspaceId)
    .first<{ customer_id: string }>();
  return row ? { customerId: row.customer_id } : null;
}

/**
 * Find or create the global consumer_accounts row for a verified email and
 * ensure a consumer_provider_links row ties it to the given provider workspace.
 * Returns the consumer id.
 */
async function ensureConsumerForVerifiedEmail(
  env: Env,
  input: {
    email: string;
    firstName: string;
    lastName: string;
    workspaceId: string;
    customerId: string;
  },
): Promise<string> {
  const email = input.email.trim().toLowerCase();
  const now = new Date().toISOString();

  let consumer = await env.DB.prepare(
    'SELECT id FROM consumer_accounts WHERE email = ? LIMIT 1',
  )
    .bind(email)
    .first<{ id: string }>();

  if (!consumer) {
    const consumerId = newId();
    await env.DB.prepare(
      `INSERT INTO consumer_accounts (
         id, email, first_name, last_name, email_verified_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(consumerId, email, input.firstName, input.lastName, now, now, now)
      .run();
    consumer = { id: consumerId };
  }

  await env.DB.prepare(
    `INSERT OR IGNORE INTO consumer_provider_links (
       id, consumer_id, workspace_id, customer_id, created_at
     ) VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(newId(), consumer.id, input.workspaceId, input.customerId, now)
    .run();

  return consumer.id;
}

/**
 * Ensure a chat_rooms row exists for a provider workspace + CRM customer and
 * return its id. Mirrors the direct-room creation in POST /signup.
 */
async function ensureProviderRoom(
  env: Env,
  input: {
    workspaceId: string;
    customerId: string;
    firstName: string;
    lastName: string;
  },
): Promise<string> {
  const existing = await env.DB.prepare(
    `SELECT id FROM chat_rooms
     WHERE workspace_id = ? AND entity_type = 'customer' AND entity_id = ?
     ORDER BY created_at ASC LIMIT 1`,
  )
    .bind(input.workspaceId, input.customerId)
    .first<{ id: string }>();

  if (existing) return existing.id;

  const ownerRow = await env.DB.prepare(
    `SELECT id FROM users WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1`,
  )
    .bind(input.workspaceId)
    .first<{ id: string }>();

  const roomId = newId();
  const now = new Date().toISOString();
  const roomName = `${input.firstName} ${input.lastName}`.trim();
  await env.DB.prepare(
    `INSERT INTO chat_rooms (id, workspace_id, name, entity_type, entity_id, created_by, created_at)
     VALUES (?, ?, ?, 'customer', ?, ?, ?)`,
  )
    .bind(
      roomId,
      input.workspaceId,
      roomName,
      input.customerId,
      ownerRow?.id ?? null,
      now,
    )
    .run();

  return roomId;
}

// The Worker blocks this legacy route. Only the local fixture may create
// a preview, without a mail transport or a hosted login token.
portalRouter.post(
  '/magic-link',
  validate(CustomerPortalMagicLinkSchema),
  async (req: IRequest, env: Env) => {
    if (env.ENVIRONMENT !== 'development')
      return json({ data: { sent: false } });

    const body = (req as unknown as { validatedBody: { email: string } })
      .validatedBody;
    const email = body.email.toLowerCase().trim();

    // Find customer by email
    const customer = await env.DB.prepare(
      'SELECT id, workspace_id FROM customers WHERE email = ?',
    )
      .bind(email)
      .first<{ id: string; workspace_id: string }>();

    if (!customer) return json({ data: { sent: false } });

    // Generate magic link token
    const token = newId();
    const expiresAt = new Date(Date.now() + MAGIC_LINK_TTL_MS).toISOString();

    await env.DB.prepare(
      `INSERT INTO portal_tokens (id, customer_id, workspace_id, token, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        newId(),
        customer.id,
        customer.workspace_id,
        token,
        expiresAt,
        new Date().toISOString(),
      )
      .run();

    return json({
      data: {
        sent: false,
        devVerifyUrl: `/portal/login?token=${encodeURIComponent(token)}`,
      },
    });
  },
);

// ── GET /api/portal/verify ─────────────────────────────────────
// Verify magic link token and create portal session
portalRouter.get('/verify', async (req: IRequest, env: Env) => {
  const url = new URL(req.url);
  const token = url.searchParams.get('token');

  if (!token) {
    return error('Token is required', 400, 'MISSING_TOKEN');
  }

  const record = await env.DB.prepare(
    `SELECT pt.*, c.first_name, c.last_name, c.email
     FROM portal_tokens pt
     JOIN customers c ON c.id = pt.customer_id
     WHERE pt.token = ? AND pt.used_at IS NULL`,
  )
    .bind(token)
    .first<{
      id: string;
      customer_id: string;
      workspace_id: string;
      token: string;
      expires_at: string;
      first_name: string;
      last_name: string;
      email: string;
    }>();

  if (!record) {
    return error('Invalid or already used token', 400, 'INVALID_TOKEN');
  }

  if (new Date(record.expires_at) < new Date()) {
    return error('Token has expired', 400, 'TOKEN_EXPIRED');
  }

  // Mark token as used
  await env.DB.prepare('UPDATE portal_tokens SET used_at = ? WHERE id = ?')
    .bind(new Date().toISOString(), record.id)
    .run();

  // Upgrade magic-link logins to a global consumer account: find or create the
  // consumer_accounts row for this verified email and link it to the provider
  // workspace's CRM customer row. Best-effort — a legacy session is still
  // minted even if the consumer tables are unavailable.
  let consumerId: string | undefined;
  try {
    consumerId = await ensureConsumerForVerifiedEmail(env, {
      email: record.email,
      firstName: record.first_name,
      lastName: record.last_name,
      workspaceId: record.workspace_id,
      customerId: record.customer_id,
    });
  } catch (err) {
    console.error('[Portal] consumer upgrade on verify failed:', err);
  }

  // Create portal session in KV
  const sessionToken = newId();
  const sessionData: PortalSession = {
    ...(consumerId ? { consumerId } : {}),
    customerId: record.customer_id,
    workspaceId: record.workspace_id,
    email: record.email,
    firstName: record.first_name,
    lastName: record.last_name,
  };

  await env.SESSIONS.put(
    `portal:${sessionToken}`,
    JSON.stringify(sessionData),
    {
      expirationTtl: PORTAL_SESSION_TTL,
    },
  );

  const response = json({
    data: {
      customer: {
        id: record.customer_id,
        email: record.email,
        firstName: record.first_name,
        lastName: record.last_name,
      },
    },
  });

  const headers = new Headers(response.headers);
  headers.append(
    'Set-Cookie',
    buildPortalCookie(sessionToken, env, PORTAL_SESSION_TTL),
  );

  return new Response(response.body, { status: 200, headers });
});

// ── GET /api/portal/jobs ───────────────────────────────────────
// List jobs for the authenticated customer
portalRouter.get(
  '/jobs',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const url = new URL(req.url);
    const { limit, offset, page } = paginate(url);

    const status = url.searchParams.get('status');

    if (isGlobalConsumer(session)) {
      const statusClause = status ? 'AND j.status = ?' : '';
      const params: unknown[] = [session.consumerId];
      if (status) params.push(status);

      const [rows, countRow] = await Promise.all([
        env.DB.prepare(
          `SELECT j.id, j.job_number, j.title, j.status, j.scheduled_start,
                  j.scheduled_end, j.total, j.invoiced_at, j.paid_at,
                  j.workspace_id, w.name AS provider_name
           FROM jobs j
           JOIN consumer_provider_links l
             ON l.customer_id = j.customer_id AND l.workspace_id = j.workspace_id
           JOIN workspaces w ON w.id = j.workspace_id
           WHERE l.consumer_id = ? ${statusClause}
           ORDER BY j.scheduled_start DESC
           LIMIT ? OFFSET ?`,
        )
          .bind(...params, limit, offset)
          .all(),
        env.DB.prepare(
          `SELECT COUNT(*) AS total
           FROM jobs j
           JOIN consumer_provider_links l
             ON l.customer_id = j.customer_id AND l.workspace_id = j.workspace_id
           WHERE l.consumer_id = ? ${statusClause}`,
        )
          .bind(...params)
          .first<{ total: number }>(),
      ]);

      return json({
        data: (rows.results ?? []).map((row) => ({
          ...row,
          workspaceId: row.workspace_id as string,
          providerName: row.provider_name as string,
        })),
        meta: { total: countRow?.total ?? 0, page, perPage: limit },
      });
    }

    let where = 'WHERE customer_id = ? AND workspace_id = ?';
    const params: unknown[] = [session.customerId, session.workspaceId];

    if (status) {
      where += ' AND status = ?';
      params.push(status);
    }

    const [rows, countRow] = await Promise.all([
      env.DB.prepare(
        `SELECT id, job_number, title, status, scheduled_start, scheduled_end, total, invoiced_at, paid_at
       FROM jobs ${where}
       ORDER BY scheduled_start DESC
       LIMIT ? OFFSET ?`,
      )
        .bind(...params, limit, offset)
        .all(),
      env.DB.prepare(`SELECT COUNT(*) AS total FROM jobs ${where}`)
        .bind(...params)
        .first<{ total: number }>(),
    ]);

    return json({
      data: rows.results,
      meta: { total: countRow?.total ?? 0, page, perPage: limit },
    });
  },
);

// ── GET /api/portal/jobs/:id ───────────────────────────────────
// Only the job's linked homeowner may see or affirm one immutable proposal.
async function portalJobScope(env: Env, session: PortalSession, jobId: string) {
  return isGlobalConsumer(session)
    ? env.DB.prepare(
        `SELECT j.id, j.workspace_id, j.customer_id, j.total, j.status
        FROM jobs j JOIN consumer_provider_links l
        ON l.customer_id=j.customer_id AND l.workspace_id=j.workspace_id
        WHERE j.id=? AND l.consumer_id=?`,
      )
        .bind(jobId, session.consumerId)
        .first<{
          id: string;
          workspace_id: string;
          customer_id: string;
          total: number;
          status: string;
        }>()
    : env.DB.prepare(
        `SELECT id, workspace_id, customer_id, total, status FROM jobs
        WHERE id=? AND customer_id=? AND workspace_id=?`,
      )
        .bind(jobId, session.customerId ?? '', session.workspaceId ?? '')
        .first<{
          id: string;
          workspace_id: string;
          customer_id: string;
          total: number;
          status: string;
        }>();
}

portalRouter.get(
  '/jobs/:id/change-orders',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const job = await portalJobScope(
      env,
      session,
      String(req.params?.['id'] ?? ''),
    );
    if (!job) return notFound('Job');
    // Do not expose recorder notes, internal reasons or audit identities.
    const { results } = await env.DB.prepare(
      `SELECT id, number, title, line_items, price_delta, status
    FROM change_orders WHERE workspace_id=? AND job_id=? ORDER BY created_at DESC LIMIT 200`,
    )
      .bind(job.workspace_id, job.id)
      .all<Record<string, unknown>>();
    const response = json({
      data: results.map((row) => ({
        id: row.id,
        number: row.number,
        title: row.title,
        status: row.status,
        lineItems: JSON.parse(String(row.line_items)),
        priceDelta: row.price_delta,
        approval: {
          proposalId: row.id,
          expectedJobTotal: job.total,
          expectedTotalAfter: job.total + Number(row.price_delta),
        },
        canApprove:
          row.status === 'proposed' &&
          !['invoiced', 'paid', 'cancelled'].includes(job.status),
      })),
    });
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  },
);

portalRouter.post(
  '/jobs/:id/change-orders/:orderId/approve',
  requirePortalAuth,
  // Cookie-authenticated write: require an intentional JSON request from
  // the first-party homeowner application, not an arbitrary tenant site.
  async (req: IRequest, env: Env) => {
    const origin = req.headers.get('origin');
    const allowed =
      env.ENVIRONMENT === 'development'
        ? 'http://localhost:4200'
        : env.ENVIRONMENT === 'staging'
          ? 'https://app.greenput.site'
          : 'https://app.greenput.com';
    if (
      origin !== allowed ||
      !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') ?? '')
    )
      return error(
        'Use the customer portal to approve this change.',
        403,
        'ORIGIN_NOT_ALLOWED',
      );
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const job = await portalJobScope(
      env,
      session,
      String(req.params?.['id'] ?? ''),
    );
    if (!job) return notFound('Job');
    const orderId = String(req.params?.['orderId'] ?? '');
    const order = await env.DB.prepare(
      'SELECT id FROM change_orders WHERE id=? AND workspace_id=? AND job_id=?',
    )
      .bind(orderId, job.workspace_id, job.id)
      .first();
    if (!order) return notFound('Change order');
    let parsed;
    try {
      parsed = DecideChangeOrderSchema.safeParse(await req.json());
    } catch {
      return error('Invalid approval.', 400, 'VALIDATION_ERROR');
    }
    if (!parsed.success)
      return error('Invalid approval.', 400, 'VALIDATION_ERROR');
    return approveHomeownerChange(env, job.workspace_id, orderId, parsed.data, {
      customerId: job.customer_id,
      ...(isGlobalConsumer(session) ? { consumerId: session.consumerId } : {}),
    });
  },
);

// Get job details with line items
portalRouter.get(
  '/jobs/:id',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const jobId = req.params!['id'];

    let job;
    if (isGlobalConsumer(session)) {
      job = await env.DB.prepare(
        `SELECT j.id, j.job_number, j.title, j.status, j.street, j.city, j.state, j.zip,
                j.scheduled_start, j.scheduled_end, j.actual_start, j.actual_end,
                j.total, j.notes, j.invoiced_at, j.paid_at,
                j.workspace_id, w.name AS provider_name
         FROM jobs j
         JOIN consumer_provider_links l
           ON l.customer_id = j.customer_id AND l.workspace_id = j.workspace_id
         JOIN workspaces w ON w.id = j.workspace_id
         WHERE j.id = ? AND l.consumer_id = ?`,
      )
        .bind(jobId, session.consumerId)
        .first();
    } else {
      job = await env.DB.prepare(
        `SELECT id, job_number, title, status, street, city, state, zip,
              scheduled_start, scheduled_end, actual_start, actual_end,
              total, notes, invoiced_at, paid_at
       FROM jobs
       WHERE id = ? AND customer_id = ? AND workspace_id = ?`,
      )
        .bind(jobId, session.customerId, session.workspaceId)
        .first();
    }

    if (!job) return notFound('Job');

    const lineItems = await env.DB.prepare(
      'SELECT id, description, quantity, unit_price, total FROM job_line_items WHERE job_id = ?',
    )
      .bind(jobId)
      .all();

    return json({
      data: {
        ...job,
        lineItems: lineItems.results,
      },
    });
  },
);

// ── GET /api/portal/estimates ──────────────────────────────────
// List estimates (only sent/accepted/rejected/expired — not drafts)
portalRouter.get(
  '/estimates',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const url = new URL(req.url);
    const { limit, offset, page } = paginate(url);

    if (isGlobalConsumer(session)) {
      const [rows, countRow] = await Promise.all([
        env.DB.prepare(
          `SELECT e.id, e.estimate_number, e.title, e.status, e.total, e.valid_until,
                  e.sent_at, e.accepted_at, e.workspace_id, w.name AS provider_name
           FROM estimates e
           JOIN consumer_provider_links l
             ON l.customer_id = e.customer_id AND l.workspace_id = e.workspace_id
           JOIN workspaces w ON w.id = e.workspace_id
           WHERE l.consumer_id = ? AND e.status IN ('sent', 'accepted', 'rejected', 'expired')
           ORDER BY e.created_at DESC
           LIMIT ? OFFSET ?`,
        )
          .bind(session.consumerId, limit, offset)
          .all(),
        env.DB.prepare(
          `SELECT COUNT(*) AS total
           FROM estimates e
           JOIN consumer_provider_links l
             ON l.customer_id = e.customer_id AND l.workspace_id = e.workspace_id
           WHERE l.consumer_id = ? AND e.status IN ('sent', 'accepted', 'rejected', 'expired')`,
        )
          .bind(session.consumerId)
          .first<{ total: number }>(),
      ]);

      return json({
        data: (rows.results ?? []).map((row) => ({
          ...row,
          workspaceId: row.workspace_id as string,
          providerName: row.provider_name as string,
        })),
        meta: { total: countRow?.total ?? 0, page, perPage: limit },
      });
    }

    const [rows, countRow] = await Promise.all([
      env.DB.prepare(
        `SELECT id, estimate_number, title, status, total, valid_until, sent_at, accepted_at
       FROM estimates
       WHERE customer_id = ? AND workspace_id = ? AND status IN ('sent', 'accepted', 'rejected', 'expired')
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      )
        .bind(session.customerId, session.workspaceId, limit, offset)
        .all(),
      env.DB.prepare(
        `SELECT COUNT(*) AS total FROM estimates
       WHERE customer_id = ? AND workspace_id = ? AND status IN ('sent', 'accepted', 'rejected', 'expired')`,
      )
        .bind(session.customerId, session.workspaceId)
        .first<{ total: number }>(),
    ]);

    return json({
      data: rows.results,
      meta: { total: countRow?.total ?? 0, page, perPage: limit },
    });
  },
);

// ── GET /api/portal/invoices ───────────────────────────────────
// List invoiced/paid jobs
portalRouter.get(
  '/invoices',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const url = new URL(req.url);
    const { limit, offset, page } = paginate(url);

    if (isGlobalConsumer(session)) {
      const [rows, countRow] = await Promise.all([
        env.DB.prepare(
          `SELECT j.id, j.job_number, j.title, j.status, j.total, j.invoiced_at, j.paid_at,
                  j.workspace_id, w.name AS provider_name
           FROM jobs j
           JOIN consumer_provider_links l
             ON l.customer_id = j.customer_id AND l.workspace_id = j.workspace_id
           JOIN workspaces w ON w.id = j.workspace_id
           WHERE l.consumer_id = ? AND j.status IN ('invoiced', 'paid')
           ORDER BY j.invoiced_at DESC
           LIMIT ? OFFSET ?`,
        )
          .bind(session.consumerId, limit, offset)
          .all(),
        env.DB.prepare(
          `SELECT COUNT(*) AS total
           FROM jobs j
           JOIN consumer_provider_links l
             ON l.customer_id = j.customer_id AND l.workspace_id = j.workspace_id
           WHERE l.consumer_id = ? AND j.status IN ('invoiced', 'paid')`,
        )
          .bind(session.consumerId)
          .first<{ total: number }>(),
      ]);

      return json({
        data: (rows.results ?? []).map((row) => ({
          ...row,
          workspaceId: row.workspace_id as string,
          providerName: row.provider_name as string,
        })),
        meta: { total: countRow?.total ?? 0, page, perPage: limit },
      });
    }

    const [rows, countRow] = await Promise.all([
      env.DB.prepare(
        `SELECT id, job_number, title, status, total, invoiced_at, paid_at
       FROM jobs
       WHERE customer_id = ? AND workspace_id = ? AND status IN ('invoiced', 'paid')
       ORDER BY invoiced_at DESC
       LIMIT ? OFFSET ?`,
      )
        .bind(session.customerId, session.workspaceId, limit, offset)
        .all(),
      env.DB.prepare(
        `SELECT COUNT(*) AS total FROM jobs
       WHERE customer_id = ? AND workspace_id = ? AND status IN ('invoiced', 'paid')`,
      )
        .bind(session.customerId, session.workspaceId)
        .first<{ total: number }>(),
    ]);

    return json({
      data: rows.results,
      meta: { total: countRow?.total ?? 0, page, perPage: limit },
    });
  },
);

// ── GET /api/portal/providers ──────────────────────────────────
// Public directory of service providers a consumer can connect with
portalRouter.get('/providers', async (_req: IRequest, env: Env) => {
  const { results } = await env.DB.prepare(
    `SELECT id, name, slug, trade, city, state
     FROM workspaces
     ORDER BY created_at DESC
     LIMIT 25`,
  ).all();

  return json({
    data: (results ?? []).map((row) => ({
      id: row.id as string,
      name: row.name as string,
      slug: (row.slug as string | null) ?? null,
      trade: (row.trade as string) ?? '',
      city: (row.city as string) ?? '',
      state: (row.state as string) ?? '',
    })),
  });
});

// ── POST /api/portal/signup ────────────────────────────────────
// Create a first-class global consumer account. Optionally link it to a
// provider workspace (CRM customer row + chat room). A duplicate email is a
// 409 — an existing account is never reused to mint an unverified session.
portalRouter.post('/signup', async (req: IRequest, env: Env) => {
  let body: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    workspaceId?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return error('Invalid JSON body', 400, 'INVALID_BODY');
  }

  const firstName = (body.firstName ?? '').trim();
  const lastName = (body.lastName ?? '').trim();
  const emailCheck = validateEmailAddress(body.email ?? '');
  const email = emailCheck.email;
  const phone = (body.phone ?? '').trim();
  const workspaceId = (body.workspaceId ?? '').trim();

  if (!firstName || !lastName || !emailCheck.valid) {
    return error(
      emailCheck.reason ??
        'First name, last name, and a valid email address are required.',
      400,
      'INVALID_SIGNUP',
    );
  }

  // Reject an existing consumer outright — never reuse the account or an
  // existing CRM customer row to mint a session for an unverified caller.
  const existingConsumer = await env.DB.prepare(
    'SELECT id FROM consumer_accounts WHERE email = ? LIMIT 1',
  )
    .bind(email)
    .first<{ id: string }>();

  if (existingConsumer) {
    return error(
      'An account with this email already exists. Sign in instead.',
      409,
      'DUPLICATE',
    );
  }

  const now = new Date().toISOString();
  const consumerId = newId();
  await env.DB.prepare(
    `INSERT INTO consumer_accounts (
       id, email, first_name, last_name, phone, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(consumerId, email, firstName, lastName, phone, now, now)
    .run();

  // Optional provider link: only when a workspaceId is supplied do we create a
  // CRM customer row, a consumer_provider_links row, and a direct chat room.
  let linkedProvider: { id: string; name: string; trade: string } | null = null;
  let roomId: string | null = null;

  if (workspaceId) {
    const workspace = await env.DB.prepare(
      'SELECT id, name, trade FROM workspaces WHERE id = ?',
    )
      .bind(workspaceId)
      .first<{ id: string; name: string; trade: string }>();

    if (!workspace) {
      return error(
        'Selected service provider was not found.',
        404,
        'NO_PROVIDER_AVAILABLE',
      );
    }

    const ownerRow = await env.DB.prepare(
      `SELECT id FROM users WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1`,
    )
      .bind(workspace.id)
      .first<{ id: string }>();

    if (!ownerRow) {
      return error(
        'Selected provider is not ready to accept consumers yet.',
        409,
        'PROVIDER_NOT_READY',
      );
    }

    let customer = await env.DB.prepare(
      `SELECT id, workspace_id, first_name, last_name, email
       FROM customers
       WHERE workspace_id = ? AND LOWER(email) = ?
       LIMIT 1`,
    )
      .bind(workspace.id, email)
      .first<{
        id: string;
        workspace_id: string;
        first_name: string;
        last_name: string;
        email: string;
      }>();

    if (!customer) {
      const customerId = newId();
      await env.DB.prepare(
        `INSERT INTO customers (
           id, workspace_id, first_name, last_name, email, phone,
           preferred_contact, created_at, updated_at, created_by
         ) VALUES (?, ?, ?, ?, ?, ?, 'email', ?, ?, ?)`,
      )
        .bind(
          customerId,
          workspace.id,
          firstName,
          lastName,
          email,
          phone,
          now,
          now,
          ownerRow.id,
        )
        .run();

      customer = {
        id: customerId,
        workspace_id: workspace.id,
        first_name: firstName,
        last_name: lastName,
        email,
      };
    }

    await env.DB.prepare(
      `INSERT OR IGNORE INTO consumer_provider_links (
         id, consumer_id, workspace_id, customer_id, created_at
       ) VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(newId(), consumerId, workspace.id, customer.id, now)
      .run();

    roomId = await ensureProviderRoom(env, {
      workspaceId: workspace.id,
      customerId: customer.id,
      firstName,
      lastName,
    });

    linkedProvider = {
      id: workspace.id,
      name: workspace.name,
      trade: workspace.trade,
    };
  }

  const sessionToken = newId();
  const sessionData: PortalSession = {
    consumerId,
    ...(linkedProvider ? { workspaceId: linkedProvider.id } : {}),
    email,
    firstName,
    lastName,
  };

  await env.SESSIONS.put(
    `portal:${sessionToken}`,
    JSON.stringify(sessionData),
    { expirationTtl: PORTAL_SESSION_TTL },
  );

  const verification = await sendEmailVerification(env, {
    subjectType: 'consumer',
    subjectId: consumerId,
    email,
    firstName,
  }).catch(() => ({ sent: false }));

  const providers = await loadConsumerLinks(env, consumerId);

  const response = json(
    {
      data: {
        consumer: {
          id: consumerId,
          email,
          firstName,
          lastName,
        },
        providers: providers.map((p) => ({
          workspaceId: p.workspaceId,
          name: p.providerName,
        })),
        ...(linkedProvider ? { provider: linkedProvider } : {}),
        ...(roomId ? { roomId } : {}),
        ...('devVerifyUrl' in verification && verification.devVerifyUrl
          ? { devEmailVerifyUrl: verification.devVerifyUrl }
          : {}),
      },
    },
    201,
  );

  const headers = new Headers(response.headers);
  headers.append(
    'Set-Cookie',
    buildPortalCookie(sessionToken, env, PORTAL_SESSION_TTL),
  );
  return new Response(response.body, { status: 201, headers });
});

// ── POST /api/portal/providers/:workspaceId/connect ────────────
// Link the signed-in global consumer to another provider workspace: create or
// link the CRM customer row, insert consumer_provider_links, and ensure a
// direct chat room exists.
portalRouter.post(
  '/providers/:workspaceId/connect',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const workspaceId = (req.params!['workspaceId'] ?? '').trim();

    if (!workspaceId) {
      return error('workspaceId is required', 400, 'MISSING_WORKSPACE');
    }

    if (!isGlobalConsumer(session)) {
      return error(
        'A global consumer account is required to connect providers.',
        409,
        'CONSUMER_REQUIRED',
      );
    }

    const workspace = await env.DB.prepare(
      'SELECT id, name, trade FROM workspaces WHERE id = ?',
    )
      .bind(workspaceId)
      .first<{ id: string; name: string; trade: string }>();

    if (!workspace) return notFound('Provider');

    const ownerRow = await env.DB.prepare(
      `SELECT id FROM users WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1`,
    )
      .bind(workspace.id)
      .first<{ id: string }>();

    if (!ownerRow) {
      return error(
        'Selected provider is not ready to accept consumers yet.',
        409,
        'PROVIDER_NOT_READY',
      );
    }

    const now = new Date().toISOString();
    const email = session.email.toLowerCase();

    let customer = await env.DB.prepare(
      `SELECT id, workspace_id, first_name, last_name, email
       FROM customers
       WHERE workspace_id = ? AND LOWER(email) = ?
       LIMIT 1`,
    )
      .bind(workspace.id, email)
      .first<{
        id: string;
        workspace_id: string;
        first_name: string;
        last_name: string;
        email: string;
      }>();

    if (!customer) {
      const customerId = newId();
      await env.DB.prepare(
        `INSERT INTO customers (
           id, workspace_id, first_name, last_name, email, phone,
           preferred_contact, created_at, updated_at, created_by
         ) VALUES (?, ?, ?, ?, ?, '', 'email', ?, ?, ?)`,
      )
        .bind(
          customerId,
          workspace.id,
          session.firstName,
          session.lastName,
          email,
          now,
          now,
          ownerRow.id,
        )
        .run();

      customer = {
        id: customerId,
        workspace_id: workspace.id,
        first_name: session.firstName,
        last_name: session.lastName,
        email,
      };
    }

    await env.DB.prepare(
      `INSERT OR IGNORE INTO consumer_provider_links (
         id, consumer_id, workspace_id, customer_id, created_at
       ) VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(newId(), session.consumerId, workspace.id, customer.id, now)
      .run();

    const roomId = await ensureProviderRoom(env, {
      workspaceId: workspace.id,
      customerId: customer.id,
      firstName: session.firstName,
      lastName: session.lastName,
    });

    return json({
      data: {
        provider: {
          id: workspace.id,
          name: workspace.name,
          trade: workspace.trade,
        },
        roomId,
      },
    });
  },
);

// ── GET /api/portal/me ─────────────────────────────────────────
portalRouter.get('/me', requirePortalAuth, async (req: IRequest, env: Env) => {
  const session = (req as unknown as { portalUser: PortalSession }).portalUser;

  if (isGlobalConsumer(session)) {
    const consumer = await env.DB.prepare(
      'SELECT id, email, first_name, last_name, phone FROM consumer_accounts WHERE id = ?',
    )
      .bind(session.consumerId)
      .first<{
        id: string;
        email: string;
        first_name: string;
        last_name: string;
        phone: string;
      }>();

    const providers = await loadConsumerLinks(env, session.consumerId);

    return json({
      data: {
        consumer: {
          id: session.consumerId,
          email: consumer?.email ?? session.email,
          firstName: consumer?.first_name ?? session.firstName,
          lastName: consumer?.last_name ?? session.lastName,
          phone: consumer?.phone ?? '',
        },
        providers: providers.map((p) => ({
          workspaceId: p.workspaceId,
          customerId: p.customerId,
          name: p.providerName,
        })),
      },
    });
  }

  const provider = await env.DB.prepare(
    'SELECT id, name, trade, phone, email FROM workspaces WHERE id = ?',
  )
    .bind(session.workspaceId)
    .first<{
      id: string;
      name: string;
      trade: string;
      phone: string;
      email: string;
    }>();

  return json({
    data: {
      customer: {
        id: session.customerId,
        email: session.email,
        firstName: session.firstName,
        lastName: session.lastName,
      },
      provider: provider ?? {
        id: session.workspaceId,
        name: 'GreenPut Provider',
        trade: '',
        phone: '',
        email: '',
      },
    },
  });
});

// ── POST /api/portal/logout ────────────────────────────────────
portalRouter.post('/logout', async (req: IRequest, env: Env) => {
  const cookieHeader = req.headers.get('cookie') ?? '';
  const token = getCookieValue(cookieHeader, 'gp_portal');
  if (token) {
    await env.SESSIONS.delete(`portal:${token}`);
  }
  const response = json({ data: { ok: true } });
  const headers = new Headers(response.headers);
  headers.append('Set-Cookie', buildPortalCookie('', env, 0));
  return new Response(response.body, { status: 200, headers });
});

// ── Consumer messaging rooms + WebRTC signaling + local-first comms ──

async function findOwnedPortalRoom(
  env: Env,
  session: PortalSession,
  roomId: string,
): Promise<{ id: string; name: string; workspaceId: string } | null> {
  if (isGlobalConsumer(session)) {
    const row = await env.DB.prepare(
      `SELECT r.id, r.name, r.workspace_id FROM chat_rooms r
       JOIN consumer_provider_links l
         ON l.workspace_id = r.workspace_id AND l.customer_id = r.entity_id
       WHERE r.id = ? AND r.entity_type = 'customer' AND l.consumer_id = ?`,
    )
      .bind(roomId, session.consumerId)
      .first<{ id: string; name: string; workspace_id: string }>();
    return row
      ? { id: row.id, name: row.name, workspaceId: row.workspace_id }
      : null;
  }

  const row = await env.DB.prepare(
    `SELECT id, name FROM chat_rooms
     WHERE id = ? AND workspace_id = ? AND entity_type = 'customer' AND entity_id = ?`,
  )
    .bind(roomId, session.workspaceId, session.customerId)
    .first<{ id: string; name: string }>();
  return row
    ? { id: row.id, name: row.name, workspaceId: session.workspaceId ?? '' }
    : null;
}

portalRouter.get(
  '/rooms',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;

    if (isGlobalConsumer(session)) {
      const { results } = await env.DB.prepare(
        `SELECT r.id, r.name, r.entity_type, r.entity_id, r.created_at,
                r.workspace_id, w.name AS provider_name
         FROM chat_rooms r
         JOIN consumer_provider_links l
           ON l.workspace_id = r.workspace_id AND l.customer_id = r.entity_id
         JOIN workspaces w ON w.id = r.workspace_id
         WHERE r.entity_type = 'customer' AND l.consumer_id = ?
         ORDER BY r.created_at DESC`,
      )
        .bind(session.consumerId)
        .all();

      return json({
        data: (results ?? []).map((r) => ({
          id: r.id as string,
          name: r.name as string,
          entityType: r.entity_type as string,
          entityId: r.entity_id as string,
          workspaceId: r.workspace_id as string,
          providerName: r.provider_name as string,
          createdAt: r.created_at as string,
        })),
      });
    }

    const { results } = await env.DB.prepare(
      `SELECT id, name, entity_type, entity_id, created_at
       FROM chat_rooms
       WHERE workspace_id = ? AND entity_type = 'customer' AND entity_id = ?
       ORDER BY created_at DESC`,
    )
      .bind(session.workspaceId, session.customerId)
      .all();

    let rooms = results ?? [];
    if (rooms.length === 0) {
      const ownerRow = await env.DB.prepare(
        `SELECT id FROM users WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1`,
      )
        .bind(session.workspaceId)
        .first<{ id: string }>();
      if (ownerRow) {
        const roomId = newId();
        const now = new Date().toISOString();
        const name = `${session.firstName} ${session.lastName}`.trim();
        await env.DB.prepare(
          `INSERT INTO chat_rooms (id, workspace_id, name, entity_type, entity_id, created_by, created_at)
           VALUES (?, ?, ?, 'customer', ?, ?, ?)`,
        )
          .bind(
            roomId,
            session.workspaceId,
            name,
            session.customerId,
            ownerRow.id,
            now,
          )
          .run();
        rooms = [
          {
            id: roomId,
            name,
            entity_type: 'customer',
            entity_id: session.customerId,
            created_at: now,
          },
        ];
      }
    }

    return json({
      data: rooms.map((r) => ({
        id: r.id as string,
        name: r.name as string,
        entityType: r.entity_type as string,
        entityId: r.entity_id as string,
        createdAt: r.created_at as string,
      })),
    });
  },
);

portalRouter.get(
  '/rooms/:id/ws',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const upgradeHeader = req.headers.get('Upgrade');
    if (upgradeHeader !== 'websocket') {
      return error('Expected WebSocket upgrade', 426, 'UPGRADE_REQUIRED');
    }

    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const roomId = req.params!['id'] ?? '';
    const room = await findOwnedPortalRoom(env, session, roomId);
    if (!room) return notFound('Chat room');

    const url = new URL(req.url);
    url.searchParams.set('roomId', roomId);
    url.searchParams.set('workspaceId', room.workspaceId);
    url.searchParams.set(
      'userId',
      isGlobalConsumer(session)
        ? `consumer:${session.consumerId}`
        : `customer:${session.customerId}`,
    );
    url.searchParams.set(
      'userName',
      `${session.firstName} ${session.lastName}`.trim() || session.email,
    );

    const doId = env.CHAT_ROOM.idFromName(roomId);
    const roomStub = env.CHAT_ROOM.get(doId);
    return roomStub.fetch(
      new Request(url.toString(), { headers: req.headers }),
    );
  },
);

portalRouter.get(
  '/comms/sync',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const url = new URL(req.url);
    const afterParam = Number(url.searchParams.get('after') ?? '0');
    const after =
      Number.isFinite(afterParam) && afterParam >= 0
        ? Math.trunc(afterParam)
        : 0;
    const roomId = url.searchParams.get('roomId')?.trim() ?? '';

    if (!roomId) {
      return error('roomId is required', 400, 'MISSING_ROOM_ID');
    }
    const room = await findOwnedPortalRoom(env, session, roomId);
    if (!room) return notFound('Chat room');

    const { results } = await env.DB.prepare(
      `SELECT id, room_id, seq, client_id, sender_id, sender_name, event_type, payload, created_at
       FROM comms_events
       WHERE workspace_id = ? AND room_id = ? AND seq > ?
       ORDER BY seq ASC
       LIMIT 500`,
    )
      .bind(room.workspaceId, roomId, after)
      .all();

    const events = (results ?? []).map((row) => ({
      id: row.id as string,
      roomId: row.room_id as string,
      seq: row.seq as number,
      clientId: row.client_id as string,
      senderId: row.sender_id as string,
      senderName: row.sender_name as string,
      eventType: row.event_type as string,
      payload: row.payload as string,
      createdAt: row.created_at as string,
    }));
    const latestSeq =
      events.length > 0 ? (events[events.length - 1]?.seq ?? after) : after;

    return json({ data: { events, latestSeq } });
  },
);

portalRouter.post(
  '/comms/events',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    let body: {
      roomId?: string;
      clientId?: string;
      eventType?: string;
      payload?: string;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return error('Invalid JSON body', 400, 'INVALID_BODY');
    }

    const roomId = body.roomId?.trim() ?? '';
    const clientId = body.clientId?.trim() ?? '';
    const payload = typeof body.payload === 'string' ? body.payload : '';
    const eventType = body.eventType === 'system' ? 'system' : 'message';

    if (!roomId || !clientId || !payload.trim()) {
      return error(
        'roomId, clientId, and payload are required',
        400,
        'INVALID_EVENT',
      );
    }

    const room = await findOwnedPortalRoom(env, session, roomId);
    if (!room) return notFound('Chat room');

    const { event, deduplicated } = await appendCommsEvent(env, {
      roomId,
      workspaceId: room.workspaceId,
      clientId,
      senderId: isGlobalConsumer(session)
        ? `consumer:${session.consumerId}`
        : `customer:${session.customerId}`,
      senderName:
        `${session.firstName} ${session.lastName}`.trim() || session.email,
      eventType,
      payload,
    });

    return json({ data: { event, deduplicated } }, deduplicated ? 200 : 201);
  },
);

portalRouter.post(
  '/comms/ack',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    let body: { roomId?: string; seq?: number };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return error('Invalid JSON body', 400, 'INVALID_BODY');
    }

    const roomId = body.roomId?.trim() ?? '';
    const seq = typeof body.seq === 'number' ? Math.trunc(body.seq) : 0;
    if (!roomId || seq <= 0) {
      return error('roomId and positive seq are required', 400, 'INVALID_ACK');
    }
    const room = await findOwnedPortalRoom(env, session, roomId);
    if (!room) return notFound('Chat room');

    return json({ data: { roomId, lastAckedSeq: seq } });
  },
);

// ── Consumer WebAuthn passkeys ─────────────────────────────────
// Same @simplewebauthn/server flows and RP config as routes/webauthn.ts, but
// keyed on the global consumer_accounts identity (consumer_passkeys).

portalRouter.post(
  '/webauthn/register/options',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    if (!isGlobalConsumer(session)) {
      return error(
        'A global consumer account is required to register a passkey.',
        409,
        'CONSUMER_REQUIRED',
      );
    }

    const existingCreds = await env.DB.prepare(
      'SELECT credential_id, transports FROM consumer_passkeys WHERE consumer_id = ?',
    )
      .bind(session.consumerId)
      .all<{ credential_id: string; transports: string | null }>();

    const excludeCredentials = (existingCreds.results ?? []).map((c) => ({
      id: c.credential_id,
      transports: c.transports
        ? (JSON.parse(c.transports) as AuthenticatorTransportFuture[])
        : undefined,
    }));

    const origin = req.headers.get('origin') ?? undefined;
    const { rpID, rpName } = rpConfig(env, origin);

    const options = await generateRegistrationOptions({
      rpID,
      rpName,
      userID: utf8Bytes(session.consumerId),
      userName: session.email,
      userDisplayName: `${session.firstName} ${session.lastName}`.trim(),
      attestationType: 'none',
      excludeCredentials,
      authenticatorSelection: {
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'preferred',
      },
    });

    await env.SESSIONS.put(
      `challenge:portal-reg:${session.consumerId}`,
      options.challenge,
      { expirationTtl: CHALLENGE_TTL_SECONDS },
    );

    return json({ data: options });
  },
);

portalRouter.post(
  '/webauthn/register/verify',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    if (!isGlobalConsumer(session)) {
      return error(
        'A global consumer account is required to register a passkey.',
        409,
        'CONSUMER_REQUIRED',
      );
    }

    const body = await req.json<RegistrationResponseJSON>();
    const expectedChallenge = await env.SESSIONS.get(
      `challenge:portal-reg:${session.consumerId}`,
    );
    if (!expectedChallenge) {
      return error('Challenge expired or not found', 400, 'CHALLENGE_EXPIRED');
    }

    const origin = req.headers.get('origin') ?? undefined;
    const { rpID, origins } = rpConfig(env, origin);

    let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      verification = await verifyRegistrationResponse({
        response: body,
        expectedChallenge,
        expectedOrigin: origins,
        expectedRPID: rpID,
        requireUserPresence: true,
        requireUserVerification: false,
      });
    } catch (err) {
      const refusal = await rpOriginRefusal({
        err,
        body,
        origins,
        rpID,
        env,
        req: req as unknown as Request,
        surface: 'customer',
      });
      if (refusal) return refusal;
      throw err;
    }

    if (!verification.verified || !verification.registrationInfo) {
      return error(
        'Registration verification failed',
        400,
        'VERIFICATION_FAILED',
      );
    }

    const { credential, credentialDeviceType, credentialBackedUp, aaguid } =
      verification.registrationInfo;

    await env.DB.prepare(
      `INSERT INTO consumer_passkeys
         (id, consumer_id, credential_id, public_key, counter, device_type, backed_up, transports, aaguid)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        newId(),
        session.consumerId,
        credential.id,
        base64UrlEncode(credential.publicKey),
        credential.counter,
        credentialDeviceType,
        credentialBackedUp ? 1 : 0,
        JSON.stringify(credential.transports ?? []),
        aaguid ?? null,
      )
      .run();

    await env.SESSIONS.delete(`challenge:portal-reg:${session.consumerId}`);

    const remaining = await env.DB.prepare(
      'SELECT credential_id FROM consumer_passkeys WHERE consumer_id = ?',
    )
      .bind(session.consumerId)
      .all<{ credential_id: string }>();

    return json({
      data: {
        verified: true,
        credentialId: credential.id,
        rpId: rpID,
        userId: base64UrlEncode(utf8Bytes(session.consumerId)),
        acceptedCredentialIds: (remaining.results ?? []).map(
          (r) => r.credential_id,
        ),
      },
    });
  },
);

portalRouter.post(
  '/webauthn/login/options',
  async (req: IRequest, env: Env) => {
    const origin = req.headers.get('origin') ?? undefined;
    const { rpID } = rpConfig(env, origin);

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'preferred',
    });

    await env.SESSIONS.put(
      `challenge:portal-auth:${options.challenge}`,
      'pending',
      { expirationTtl: CHALLENGE_TTL_SECONDS },
    );

    return json({ data: options });
  },
);

portalRouter.post('/webauthn/login/verify', async (req: IRequest, env: Env) => {
  const body = await req.json<AuthenticationResponseJSON>();
  const credentialId = body.id;

  if (!credentialId) {
    return error('Missing credential ID', 400, 'MISSING_CREDENTIAL');
  }

  const cred = await env.DB.prepare(
    'SELECT * FROM consumer_passkeys WHERE credential_id = ?',
  )
    .bind(credentialId)
    .first<{
      id: string;
      consumer_id: string;
      credential_id: string;
      public_key: string;
      counter: number;
      transports: string | null;
    }>();

  if (!cred) {
    return error('Passkey credential not found', 404, 'CREDENTIAL_NOT_FOUND');
  }

  const clientData = JSON.parse(decodeUtf8(body.response.clientDataJSON));
  const expectedChallenge = clientData.challenge;

  const challengeExists = await env.SESSIONS.get(
    `challenge:portal-auth:${expectedChallenge}`,
  );
  if (!challengeExists) {
    return error('Challenge expired or not found', 400, 'CHALLENGE_EXPIRED');
  }

  const origin = req.headers.get('origin') ?? undefined;
  const { rpID, origins } = rpConfig(env, origin);

  const publicKeyBytes = base64UrlDecode(cred.public_key);

  let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
  try {
    verification = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin: origins,
      expectedRPID: rpID,
      credential: {
        id: cred.credential_id,
        publicKey: publicKeyBytes,
        counter: cred.counter,
        transports: cred.transports ? JSON.parse(cred.transports) : undefined,
      },
    });
  } catch (err) {
    const refusal = await rpOriginRefusal({
      err,
      body,
      origins,
      rpID,
      env,
      req: req as unknown as Request,
      surface: 'customer',
    });
    if (refusal) return refusal;
    throw err;
  }

  if (!verification.verified) {
    return unauthorized();
  }

  const nowIso = new Date().toISOString();

  await env.DB.prepare(
    'UPDATE consumer_passkeys SET counter = ?, last_used_at = ? WHERE id = ?',
  )
    .bind(verification.authenticationInfo.newCounter, nowIso, cred.id)
    .run();

  await env.SESSIONS.delete(`challenge:portal-auth:${expectedChallenge}`);

  const consumer = await env.DB.prepare(
    'SELECT id, email, first_name, last_name FROM consumer_accounts WHERE id = ?',
  )
    .bind(cred.consumer_id)
    .first<{
      id: string;
      email: string;
      first_name: string;
      last_name: string;
    }>();

  if (!consumer) return unauthorized();

  await env.DB.prepare(
    'UPDATE consumer_accounts SET last_seen_at = ? WHERE id = ?',
  )
    .bind(nowIso, consumer.id)
    .run();

  const sessionToken = newId();
  const sessionData: PortalSession = {
    consumerId: consumer.id,
    email: consumer.email,
    firstName: consumer.first_name,
    lastName: consumer.last_name,
  };
  await env.SESSIONS.put(
    `portal:${sessionToken}`,
    JSON.stringify(sessionData),
    { expirationTtl: PORTAL_SESSION_TTL },
  );

  const response = json({
    data: {
      consumer: {
        id: consumer.id,
        email: consumer.email,
        firstName: consumer.first_name,
        lastName: consumer.last_name,
      },
      rpId: rpID,
      userId: base64UrlEncode(utf8Bytes(consumer.id)),
    },
  });

  const headers = new Headers(response.headers);
  headers.append(
    'Set-Cookie',
    buildPortalCookie(sessionToken, env, PORTAL_SESSION_TTL),
  );
  return new Response(response.body, { status: 200, headers });
});
