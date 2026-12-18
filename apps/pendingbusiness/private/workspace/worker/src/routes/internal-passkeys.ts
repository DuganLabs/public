/**
 * Internal service-binding API for the public coming-soon Worker.
 * These routes must only be reachable when the request hostname ends
 * with `.internal` (service bindings). They are never registered on the
 * public router, so private.pendingbusiness.com/internal/* stays 404.
 */
import type { Env } from '../env.js';
import { invitedMemberStatus } from '../auth/members.js';

function isInternal(url: URL): boolean {
  return url.hostname.endsWith('.internal');
}

export async function handleInternal(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (!isInternal(url)) {
    return Response.json({ error: 'not-found' }, { status: 404 });
  }

  // Invited-member check for the hub's shared login and session probe (T659804).
  if (request.method === 'POST' && url.pathname === '/internal/invited-member') {
    return invitedMemberStatus(request, env);
  }

  if (request.method === 'GET' && url.pathname === '/internal/owner-passkeys') {
    const r = await env.DB.prepare(
      `SELECT c.id AS credential_id, u.email AS email, u.handle AS handle,
              c.public_key AS public_key, c.counter AS counter, c.rp_id AS rp_id
         FROM credentials c
         JOIN users u ON u.id = c.user_id`,
    ).all<{
      credential_id: string;
      email: string | null;
      handle: string | null;
      public_key: string;
      counter: number;
      rp_id: string | null;
    }>();
    return Response.json({
      passkeys: (r.results ?? []).map(row => ({
        credential_id: row.credential_id,
        email: row.email ?? '',
        handle: row.handle ?? '',
        public_key: row.public_key,
        counter: Number(row.counter ?? 0),
        rp_id: row.rp_id ?? '',
      })),
    });
  }

  if (request.method === 'POST' && url.pathname === '/internal/owner-passkeys/counter') {
    const body = (await request.json().catch(() => null)) as {
      credentialId?: unknown;
      counter?: unknown;
      rpId?: unknown;
    } | null;
    const credentialId = typeof body?.credentialId === 'string' ? body.credentialId : '';
    const counter = Number(body?.counter);
    if (!credentialId || !Number.isFinite(counter) || counter < 0) {
      return Response.json({ ok: false }, { status: 400 });
    }
    // A key that signed in on the shared login is bound to that rpId: tag it
    // lazily if migration 0007 left it untagged (same rule as owner_passkeys).
    const rpId = typeof body?.rpId === 'string' ? body.rpId.trim().toLowerCase() : '';
    await env.DB.prepare(
      "UPDATE credentials SET counter = ?, rp_id = COALESCE(rp_id, NULLIF(?, '')) WHERE id = ?",
    )
      .bind(counter, rpId, credentialId)
      .run();
    return Response.json({ ok: true });
  }

  return Response.json({ error: 'not-found' }, { status: 404 });
}
