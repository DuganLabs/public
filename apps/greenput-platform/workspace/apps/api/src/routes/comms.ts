/**
 * Local-first Comms REST & Offline Sync routes (`/api/comms/*`):
 *  - `GET /api/comms/sync?after={lastSeenSeq}&roomId={optional}`:
 *      Delta catch-up replaying missed events in monotonic `seq` order.
 *  - `POST /api/comms/events`:
 *      Idempotent outbox drain / HTTP send keyed by client-generated UUIDv7
 *      `clientId`, assigning strict server-side monotonic `seq` and dispatching
 *      Declarative Web Push (`web_push: 8030`) with `TTL` to offline recipients.
 *  - `POST /api/comms/ack`:
 *      Persist `user.lastAckedSeq` per thread in `comms_cursors`.
 *  - `GET /api/comms/push/vapid-key`, `POST /api/comms/push/subscribe`,
 *    `DELETE /api/comms/push/subscribe`:
 *      VAPID Web Push subscription management.
 *  - `POST /api/comms/digest/check` + `dispatchUnreadDigests()`:
 *      Delayed 15-minute unread check: when `user.lastAckedSeq < thread.latestSeq`,
 *      sends a transactional digest email exclusively via Twilio SendGrid.
 */

import { Router, type IRequest } from 'itty-router';
import { sendEmail } from '@greenput/shared/notifications';
import type { Env } from '../env';
import type { SessionUser } from '../middleware/auth';
import { error, json, newId, notFound } from '../lib/response';
import {
  buildDeclarativePushPayload,
  dispatchWebPush,
  type PushSubscriptionRow,
} from '../lib/web-push';

function principal(req: IRequest): {
  userId: string;
  workspaceId: string;
  name: string;
} {
  const authed = req as unknown as {
    user?: SessionUser;
    workspaceId?: string;
  };
  const user = authed.user;
  return {
    userId: user?.id ?? '',
    workspaceId: authed.workspaceId ?? user?.workspaceId ?? '',
    name: user ? `${user.firstName} ${user.lastName}`.trim() || user.email : '',
  };
}

export const commsRouter = Router({ base: '/api/comms' });

class CommsEventConflict extends Error {}

export const UNREAD_DIGEST_DELAY_MS = 15 * 60 * 1000;

interface CommsEventRow {
  readonly id: string;
  readonly room_id: string;
  readonly seq: number;
  readonly client_id: string;
  readonly sender_id: string;
  readonly sender_name: string;
  readonly event_type: string;
  readonly payload: string;
  readonly created_at: string;
}

function mapEventRow(row: CommsEventRow) {
  return {
    id: row.id,
    roomId: row.room_id,
    seq: row.seq,
    clientId: row.client_id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    eventType: row.event_type,
    payload: row.payload,
    createdAt: row.created_at,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Persist an event idempotently by `(room_id, client_id)` with a strict
 * server-side monotonic `seq` per room.
 */
export async function appendCommsEvent(
  env: Env,
  input: {
    readonly roomId: string;
    readonly workspaceId: string;
    readonly clientId: string;
    readonly senderId: string;
    readonly senderName: string;
    readonly eventType: string;
    readonly payload: string;
  },
): Promise<{
  readonly event: ReturnType<typeof mapEventRow>;
  readonly deduplicated: boolean;
}> {
  const id = newId();
  const now = new Date().toISOString();
  // Assign the sequence inside the INSERT. WebSocket and HTTP attempts can
  // overlap, including retries after the response was lost.
  const insert = env.DB.prepare(
    `INSERT INTO comms_events (id, room_id, workspace_id, seq, client_id, sender_id, sender_name, event_type, payload, created_at)
     SELECT ?, ?, ?, COALESCE(MAX(seq), 0) + 1, ?, ?, ?, ?, ?, ?
     FROM comms_events WHERE room_id = ?
     ON CONFLICT(room_id, client_id) DO NOTHING`,
  ).bind(
    id,
    input.roomId,
    input.workspaceId,
    input.clientId,
    input.senderId,
    input.senderName,
    input.eventType,
    input.payload,
    now,
    input.roomId,
  );
  const statements = [insert];

  // The cursor table references staff users, never portal identities.
  if (
    !input.senderId.startsWith('customer:') &&
    !input.senderId.startsWith('consumer:')
  ) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO comms_cursors (room_id, user_id, last_acked_seq, last_digest_sent_seq, updated_at)
         SELECT room_id, sender_id, seq, seq, created_at FROM comms_events WHERE id = ?
         ON CONFLICT(room_id, user_id) DO UPDATE SET
           last_acked_seq = MAX(comms_cursors.last_acked_seq, excluded.last_acked_seq),
           updated_at = excluded.updated_at`,
      ).bind(id),
    );
  }
  await env.DB.batch(statements);
  const persisted = await env.DB.prepare(
    `SELECT id, room_id, seq, client_id, sender_id, sender_name, event_type, payload, created_at
     FROM comms_events WHERE room_id = ? AND client_id = ? AND workspace_id = ?`,
  )
    .bind(input.roomId, input.clientId, input.workspaceId)
    .first<CommsEventRow>();
  if (!persisted) throw new Error('Expected a persisted chat event');
  if (
    persisted.sender_id !== input.senderId ||
    persisted.event_type !== input.eventType ||
    persisted.payload !== input.payload
  ) {
    throw new CommsEventConflict();
  }
  return { event: mapEventRow(persisted), deduplicated: persisted.id !== id };
}

/**
 * Send Declarative Web Push notifications (`web_push: 8030`) with `TTL`
 * to all workspace subscribers other than the sender, cleaning up 404/410
 * expired subscriptions automatically.
 */
async function fanOutWebPush(
  env: Env,
  workspaceId: string,
  senderId: string,
  event: ReturnType<typeof mapEventRow>,
): Promise<number> {
  const subs = await env.DB.prepare(
    `SELECT id, endpoint, p256dh, auth, declarative_supported
     FROM push_subscriptions
     WHERE workspace_id = ? AND user_id != ?`,
  )
    .bind(workspaceId, senderId)
    .all<PushSubscriptionRow>();

  const rows = subs.results ?? [];
  if (rows.length === 0) return 0;

  const appOrigin = (env.APP_ORIGIN ?? 'https://app.greenput.com').replace(
    /\/+$/,
    '',
  );
  const payload = buildDeclarativePushPayload({
    title: `${event.senderName} sent a message`,
    body: event.payload.slice(0, 140),
    navigate: `${appOrigin}/chat/${encodeURIComponent(event.roomId)}`,
    roomId: event.roomId,
    seq: event.seq,
    tag: `gp-room-${event.roomId}`,
  });

  let delivered = 0;
  for (const sub of rows) {
    const result = await dispatchWebPush(env, sub, payload, 86400);
    if (result.ok) {
      delivered += 1;
    } else if (result.gone) {
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?')
        .bind(sub.id)
        .run();
    }
  }
  return delivered;
}

/**
 * Delayed unread digest check (invoked by the ChatRoom Durable Object 15-min
 * alarm or `POST /api/comms/digest/check`).
 *
 * For each workspace member whose `user.lastAckedSeq < thread.latestSeq` (and
 * who hasn't already received a digest for `thread.latestSeq`), sends a
 * transactional digest email exclusively via Twilio SendGrid.
 */
export async function dispatchUnreadDigests(
  env: Env,
  options: {
    readonly roomId: string;
    readonly minAgeMs?: number;
    readonly nowMs?: number;
  },
): Promise<{ readonly sent: number; readonly recipients: string[] }> {
  const nowMs = options.nowMs ?? Date.now();
  const minAgeMs = options.minAgeMs ?? UNREAD_DIGEST_DELAY_MS;

  const latest = await env.DB.prepare(
    `SELECT workspace_id, MAX(seq) AS latest_seq, MAX(created_at) AS latest_at
     FROM comms_events
     WHERE room_id = ?
     GROUP BY workspace_id`,
  )
    .bind(options.roomId)
    .first<{ workspace_id: string; latest_seq: number; latest_at: string }>();

  if (!latest || !latest.latest_seq) {
    return { sent: 0, recipients: [] };
  }

  const latestTs = Date.parse(latest.latest_at);
  if (
    minAgeMs > 0 &&
    Number.isFinite(latestTs) &&
    nowMs - latestTs < minAgeMs
  ) {
    return { sent: 0, recipients: [] };
  }

  // Find workspace users where user.lastAckedSeq < thread.latestSeq
  // and last_digest_sent_seq < thread.latestSeq.
  const unreadUsers = await env.DB.prepare(
    `SELECT u.id, u.email, u.first_name,
            COALESCE(c.last_acked_seq, 0) AS last_acked_seq,
            COALESCE(c.last_digest_sent_seq, 0) AS last_digest_sent_seq
     FROM users u
     LEFT JOIN comms_cursors c
       ON c.user_id = u.id AND c.room_id = ?
     WHERE u.workspace_id = ?
       AND COALESCE(c.last_acked_seq, 0) < ?
       AND COALESCE(c.last_digest_sent_seq, 0) < ?`,
  )
    .bind(
      options.roomId,
      latest.workspace_id,
      latest.latest_seq,
      latest.latest_seq,
    )
    .all<{
      id: string;
      email: string;
      first_name: string;
      last_acked_seq: number;
      last_digest_sent_seq: number;
    }>();

  const recipients: string[] = [];
  const appOrigin = (env.APP_ORIGIN ?? 'https://app.greenput.com').replace(
    /\/+$/,
    '',
  );
  const roomUrl = `${appOrigin}/chat/${encodeURIComponent(options.roomId)}`;
  const nowIso = new Date(nowMs).toISOString();

  for (const user of unreadUsers.results ?? []) {
    const missed = await env.DB.prepare(
      `SELECT sender_name, payload, created_at
       FROM comms_events
       WHERE room_id = ? AND seq > ? AND sender_id != ?
       ORDER BY seq ASC
       LIMIT 10`,
    )
      .bind(options.roomId, user.last_acked_seq, user.id)
      .all<{ sender_name: string; payload: string; created_at: string }>();

    const missedRows = missed.results ?? [];
    if (missedRows.length === 0) continue;

    const listItems = missedRows
      .map(
        (m) =>
          `<li><strong>${escapeHtml(m.sender_name)}:</strong> ${escapeHtml(m.payload)}</li>`,
      )
      .join('');

    const html = `<section>
  <h1>You have ${missedRows.length} unread message${missedRows.length === 1 ? '' : 's'} on GreenPut</h1>
  <p>Hi ${escapeHtml(user.first_name || 'there')}, you missed recent activity in your thread:</p>
  <ul>${listItems}</ul>
  <p><a href="${roomUrl}">Open conversation in GreenPut</a></p>
  <p><small>Sent by GreenPut via Twilio SendGrid. Need help? Email support@greenput.com.</small></p>
</section>`;

    const text = `You have ${missedRows.length} unread messages on GreenPut.\nOpen: ${roomUrl}`;

    const result = await sendEmail(env, {
      to: user.email,
      subject: `GreenPut: ${missedRows.length} unread message${missedRows.length === 1 ? '' : 's'}`,
      html,
      text,
    });

    if (result.success) {
      recipients.push(user.email);
      await env.DB.prepare(
        `INSERT INTO comms_cursors (room_id, user_id, last_acked_seq, last_digest_sent_seq, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(room_id, user_id) DO UPDATE SET
           last_digest_sent_seq = MAX(comms_cursors.last_digest_sent_seq, excluded.last_digest_sent_seq),
           updated_at = excluded.updated_at`,
      )
        .bind(
          options.roomId,
          user.id,
          user.last_acked_seq,
          latest.latest_seq,
          nowIso,
        )
        .run();
    }
  }

  return { sent: recipients.length, recipients };
}

// ── GET /api/comms/sync?after={lastSeenSeq}&roomId={optional} ─────────────
commsRouter.get('/sync', async (req: IRequest, env: Env) => {
  const { workspaceId } = principal(req);
  const url = new URL(req.url);
  const afterRaw = Number(url.searchParams.get('after') ?? '0');
  const after =
    Number.isFinite(afterRaw) && afterRaw >= 0 ? Math.trunc(afterRaw) : 0;
  const roomId = url.searchParams.get('roomId');
  const limitRaw = Number(url.searchParams.get('limit') ?? '200');
  const limit = Math.min(
    Math.max(1, Number.isFinite(limitRaw) ? Math.trunc(limitRaw) : 200),
    500,
  );

  let rows: CommsEventRow[];
  if (roomId) {
    const res = await env.DB.prepare(
      `SELECT id, room_id, seq, client_id, sender_id, sender_name, event_type, payload, created_at
       FROM comms_events
       WHERE workspace_id = ? AND room_id = ? AND seq > ?
       ORDER BY seq ASC
       LIMIT ?`,
    )
      .bind(workspaceId, roomId, after, limit)
      .all<CommsEventRow>();
    rows = res.results ?? [];
  } else {
    const res = await env.DB.prepare(
      `SELECT id, room_id, seq, client_id, sender_id, sender_name, event_type, payload, created_at
       FROM comms_events
       WHERE workspace_id = ? AND seq > ?
       ORDER BY seq ASC
       LIMIT ?`,
    )
      .bind(workspaceId, after, limit)
      .all<CommsEventRow>();
    rows = res.results ?? [];
  }

  const events = rows.map(mapEventRow);
  const latestSeq =
    events.length > 0 ? (events[events.length - 1]?.seq ?? after) : after;

  return json({ data: { events, latestSeq } });
});

// ── POST /api/comms/events (idempotent outbox ingestion + Web Push) ───────
commsRouter.post('/events', async (req: IRequest, env: Env) => {
  const { userId, workspaceId, name } = principal(req);

  let body: {
    roomId?: unknown;
    clientId?: unknown;
    senderId?: unknown;
    eventType?: unknown;
    payload?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return error('Invalid JSON body', 400, 'INVALID_BODY');
  }

  const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
  const clientId =
    typeof body.clientId === 'string' ? body.clientId.trim() : '';
  const payload = typeof body.payload === 'string' ? body.payload : '';
  const eventType =
    body.eventType === 'system' || body.eventType === 'message'
      ? body.eventType
      : 'message';

  if (!roomId || !clientId || !payload.trim()) {
    return error(
      'roomId, clientId (UUIDv7), and non-empty payload are required.',
      400,
      'INVALID_COMMS_EVENT',
    );
  }

  if (body.senderId !== undefined && body.senderId !== userId) {
    return error(
      'Sign in as the sender to retry this message',
      401,
      'SEND_SESSION_CHANGED',
    );
  }
  const room = await env.DB.prepare(
    'SELECT id FROM chat_rooms WHERE id = ? AND workspace_id = ?',
  )
    .bind(roomId, workspaceId)
    .first();
  if (!room) return notFound('Chat room');

  let result: Awaited<ReturnType<typeof appendCommsEvent>>;
  try {
    result = await appendCommsEvent(env, {
      roomId,
      workspaceId,
      clientId,
      senderId: userId,
      senderName: name,
      eventType,
      payload,
    });
  } catch (cause) {
    if (cause instanceof CommsEventConflict) {
      return error(
        'Message could not be confirmed',
        409,
        'COMMS_EVENT_CONFLICT',
      );
    }
    throw cause;
  }
  const { event, deduplicated } = result;
  if (!deduplicated) {
    // A push or live relay failure must not hide a committed event.
    await Promise.allSettled([
      relayCommsEvent(env, event),
      fanOutWebPush(env, workspaceId, userId, event),
    ]);
  }

  return json(
    {
      data: {
        event,
        deduplicated,
        latestSeq: event.seq,
      },
    },
    deduplicated ? 200 : 201,
  );
});

export async function relayCommsEvent(
  env: Env,
  event: ReturnType<typeof mapEventRow>,
): Promise<void> {
  const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(event.roomId));
  await stub.fetch('https://chat-room.internal/internal/events', {
    method: 'POST',
    body: JSON.stringify(event),
  });
}

// ── POST /api/comms/ack ───────────────────────────────────────────────────
commsRouter.post('/ack', async (req: IRequest, env: Env) => {
  const { userId, workspaceId } = principal(req);

  let body: { roomId?: unknown; seq?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return error('Invalid JSON body', 400, 'INVALID_BODY');
  }

  const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
  const seq = typeof body.seq === 'number' ? Math.trunc(body.seq) : 0;
  if (!roomId || seq <= 0) {
    return error('roomId and positive seq are required', 400, 'INVALID_ACK');
  }
  const acknowledged = await env.DB.prepare(
    'SELECT seq FROM comms_events WHERE room_id = ? AND workspace_id = ? AND seq = ?',
  )
    .bind(roomId, workspaceId, seq)
    .first();
  if (!acknowledged) return notFound('Chat event');

  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO comms_cursors (room_id, user_id, last_acked_seq, last_digest_sent_seq, updated_at)
     VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(room_id, user_id) DO UPDATE SET
       last_acked_seq = MAX(comms_cursors.last_acked_seq, excluded.last_acked_seq),
       updated_at = excluded.updated_at`,
  )
    .bind(roomId, userId, seq, now)
    .run();

  return json({ data: { roomId, lastAckedSeq: seq } });
});

// ── VAPID Web Push subscription routes ────────────────────────────────────
commsRouter.get('/push/vapid-key', async (_req: IRequest, env: Env) => {
  return json({
    data: {
      configured: Boolean(env.VAPID_PUBLIC_KEY),
      publicKey: env.VAPID_PUBLIC_KEY ?? null,
    },
  });
});

commsRouter.post('/push/subscribe', async (req: IRequest, env: Env) => {
  const { userId, workspaceId } = principal(req);

  let body: {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
    declarativeSupported?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return error('Invalid JSON body', 400, 'INVALID_BODY');
  }

  const endpoint =
    typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
  const p256dh =
    typeof body.keys?.p256dh === 'string' ? body.keys.p256dh.trim() : '';
  const auth = typeof body.keys?.auth === 'string' ? body.keys.auth.trim() : '';
  const declarativeSupported = body.declarativeSupported === true ? 1 : 0;

  if (!endpoint || !p256dh || !auth) {
    return error(
      'endpoint, keys.p256dh, and keys.auth are required.',
      400,
      'INVALID_PUSH_SUBSCRIPTION',
    );
  }

  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (id, user_id, workspace_id, endpoint, p256dh, auth, declarative_supported, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       workspace_id = excluded.workspace_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       declarative_supported = excluded.declarative_supported,
       updated_at = excluded.updated_at`,
  )
    .bind(
      newId(),
      userId,
      workspaceId,
      endpoint,
      p256dh,
      auth,
      declarativeSupported,
      now,
      now,
    )
    .run();

  return json({ data: { subscribed: true, endpoint } }, 201);
});

commsRouter.delete('/push/subscribe', async (req: IRequest, env: Env) => {
  const { userId } = principal(req);
  let body: { endpoint?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return error('Invalid JSON body', 400, 'INVALID_BODY');
  }
  const endpoint =
    typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
  if (!endpoint) return error('endpoint is required', 400, 'INVALID_BODY');

  await env.DB.prepare(
    'DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?',
  )
    .bind(endpoint, userId)
    .run();

  return json({ data: { unsubscribed: true } });
});

// ── POST /api/comms/digest/check (15-min unread SendGrid digest trigger) ──
commsRouter.post('/digest/check', async (req: IRequest, env: Env) => {
  let body: { roomId?: unknown; minAgeMs?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return error('Invalid JSON body', 400, 'INVALID_BODY');
  }
  const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
  if (!roomId) return error('roomId is required', 400, 'INVALID_BODY');

  const minAgeMs =
    typeof body.minAgeMs === 'number' && body.minAgeMs >= 0
      ? body.minAgeMs
      : UNREAD_DIGEST_DELAY_MS;

  const result = await dispatchUnreadDigests(env, { roomId, minAgeMs });
  return json({ data: result });
});
