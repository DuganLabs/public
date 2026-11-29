import { IRequest, Router } from 'itty-router';
import { sendEmail } from '@greenput/shared/notifications';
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
import { CustomerPortalMagicLinkSchema } from '@greenput/shared/validators';
import { appendCommsEvent } from './comms';
import {
  sendEmailVerification,
  validateEmailAddress,
} from '../lib/email-validation';

export const portalRouter = Router({ base: '/api/portal' });

const PORTAL_SESSION_TTL = 60 * 60 * 24 * 7; // 7 days
const MAGIC_LINK_TTL_MS = 30 * 60 * 1000; // 30 minutes

interface PortalSession {
  customerId: string;
  workspaceId: string;
  email: string;
  firstName: string;
  lastName: string;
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
  request: Request & { portalUser?: PortalSession },
  env: Env,
): Promise<Response | void> {
  const cookieHeader = request.headers.get('cookie') ?? '';
  const token = getCookieValue(cookieHeader, 'gp_portal');

  if (!token) return unauthorized();

  const raw = await env.SESSIONS.get(`portal:${token}`);
  if (!raw) return unauthorized();

  try {
    const session: PortalSession = JSON.parse(raw);
    (request as unknown as Record<string, unknown>).portalUser = session;
  } catch {
    return unauthorized();
  }
}

// ── POST /api/portal/magic-link ────────────────────────────────
// Send a magic link email to a customer (no auth required)
portalRouter.post(
  '/magic-link',
  validate(CustomerPortalMagicLinkSchema),
  async (req: IRequest, env: Env) => {
    const body = (req as unknown as { validatedBody: { email: string } })
      .validatedBody;
    const email = body.email.toLowerCase().trim();

    // Find customer by email
    const customer = await env.DB.prepare(
      'SELECT id, workspace_id, first_name, last_name, email FROM customers WHERE email = ?',
    )
      .bind(email)
      .first<{
        id: string;
        workspace_id: string;
        first_name: string;
        last_name: string;
        email: string;
      }>();

    // Always return success to prevent email enumeration
    if (!customer) {
      return json({ data: { sent: true } });
    }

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

    // Build the magic link URL pointing at the platform consumer portal
    const portalBase =
      env.ENVIRONMENT === 'production'
        ? 'https://app.greenput.com'
        : env.ENVIRONMENT === 'staging'
          ? 'https://app.greenput.site'
          : 'http://localhost:4200';

    const verifyPath = `/portal/login?token=${encodeURIComponent(token)}`;
    const magicLink = `${portalBase}${verifyPath}`;

    if (env.SENDGRID_API_KEY) {
      await sendEmail(
        {
          to: email,
          subject: 'Your GreenPut sign-in link',
          html: `<p>Hi ${customer.first_name},</p><p><a href="${magicLink}">Sign in to your GreenPut customer portal</a>. This link expires in 30 minutes.</p>`,
          text: `Sign in to your GreenPut customer portal: ${magicLink} (expires in 30 minutes).`,
        },
        env.SENDGRID_API_KEY,
      ).catch((err) => {
        console.error('[Portal] Failed to send magic link email:', err);
      });
    } else {
      console.log(`[Portal] Magic link for ${email}: ${magicLink}`);
    }

    if (env.ENVIRONMENT === 'development') {
      return json({ data: { sent: true, devVerifyUrl: verifyPath } });
    }

    return json({ data: { sent: true } });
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

  // Create portal session in KV
  const sessionToken = newId();
  const sessionData: PortalSession = {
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
// Get job details with line items
portalRouter.get(
  '/jobs/:id',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
    const jobId = req.params!['id'];

    const job = await env.DB.prepare(
      `SELECT id, job_number, title, status, street, city, state, zip,
            scheduled_start, scheduled_end, actual_start, actual_end,
            total, notes, invoiced_at, paid_at
     FROM jobs
     WHERE id = ? AND customer_id = ? AND workspace_id = ?`,
    )
      .bind(jobId, session.customerId, session.workspaceId)
      .first();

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
// Create or sign in a homeowner/consumer account linked to a provider workspace
// and ensure a direct provider<->consumer chat room exists.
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

  if (!firstName || !lastName || !emailCheck.valid) {
    return error(
      emailCheck.reason ??
        'First name, last name, and a valid email address are required.',
      400,
      'INVALID_SIGNUP',
    );
  }

  const workspace = body.workspaceId
    ? await env.DB.prepare(
        'SELECT id, name, trade FROM workspaces WHERE id = ?',
      )
        .bind(body.workspaceId)
        .first<{ id: string; name: string; trade: string }>()
    : await env.DB.prepare(
        'SELECT id, name, trade FROM workspaces ORDER BY created_at DESC LIMIT 1',
      ).first<{ id: string; name: string; trade: string }>();

  if (!workspace) {
    return error(
      'No service provider workspace is available yet.',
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

  const now = new Date().toISOString();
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

  let room = await env.DB.prepare(
    `SELECT id, name FROM chat_rooms
     WHERE workspace_id = ? AND entity_type = 'customer' AND entity_id = ?
     ORDER BY created_at ASC LIMIT 1`,
  )
    .bind(workspace.id, customer.id)
    .first<{ id: string; name: string }>();

  if (!room) {
    const roomId = newId();
    const roomName = `${customer.first_name} ${customer.last_name}`.trim();
    await env.DB.prepare(
      `INSERT INTO chat_rooms (id, workspace_id, name, entity_type, entity_id, created_by, created_at)
       VALUES (?, ?, ?, 'customer', ?, ?, ?)`,
    )
      .bind(roomId, workspace.id, roomName, customer.id, ownerRow.id, now)
      .run();
    room = { id: roomId, name: roomName };
  }

  const sessionToken = newId();
  const sessionData: PortalSession = {
    customerId: customer.id,
    workspaceId: workspace.id,
    email: customer.email,
    firstName: customer.first_name,
    lastName: customer.last_name,
  };

  await env.SESSIONS.put(
    `portal:${sessionToken}`,
    JSON.stringify(sessionData),
    { expirationTtl: PORTAL_SESSION_TTL },
  );

  const verification = await sendEmailVerification(env, {
    subjectType: 'customer',
    subjectId: customer.id,
    email: customer.email,
    firstName: customer.first_name,
  }).catch(() => ({ sent: false }));

  const response = json(
    {
      data: {
        customer: {
          id: customer.id,
          email: customer.email,
          firstName: customer.first_name,
          lastName: customer.last_name,
        },
        provider: {
          id: workspace.id,
          name: workspace.name,
          trade: workspace.trade,
        },
        roomId: room.id,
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

// ── GET /api/portal/me ─────────────────────────────────────────
portalRouter.get('/me', requirePortalAuth, async (req: IRequest, env: Env) => {
  const session = (req as unknown as { portalUser: PortalSession }).portalUser;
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
): Promise<{ id: string; name: string } | null> {
  return env.DB.prepare(
    `SELECT id, name FROM chat_rooms
     WHERE id = ? AND workspace_id = ? AND entity_type = 'customer' AND entity_id = ?`,
  )
    .bind(roomId, session.workspaceId, session.customerId)
    .first<{ id: string; name: string }>();
}

portalRouter.get(
  '/rooms',
  requirePortalAuth,
  async (req: IRequest, env: Env) => {
    const session = (req as unknown as { portalUser: PortalSession })
      .portalUser;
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
    url.searchParams.set('workspaceId', session.workspaceId);
    url.searchParams.set('userId', `customer:${session.customerId}`);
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
      .bind(session.workspaceId, roomId, after)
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
      workspaceId: session.workspaceId,
      clientId,
      senderId: `customer:${session.customerId}`,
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
