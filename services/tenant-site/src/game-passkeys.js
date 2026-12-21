// The T4BS game's own passkeys on the shared owner login (t4bs/T7, brief pendingbusiness/F5).
//
// Warren's game passkey lives in the game's D1 (tabs-db, credentials + users), not in
// dl-leads owner_passkeys. PendingBusiness hands its app keys to the shared login over an
// APP service binding (/internal/owner-passkeys). A Worker cannot bind to a Pages project,
// so this hub binds tabs-db directly as GAME_DB and answers the same two calls in process.
// libs/basenative/src/auth/passkeys.js is unchanged: it sees env.APP as it does on
// PendingBusiness.
//
//   GET  /internal/owner-passkeys          every game credential with its handle and rp_id
//   POST /internal/owner-passkeys/counter  bump a counter after a verified sign-in, and tag
//                                          an untagged key with the rpId it signed in on
//
// Migration 0008 (apps/t4bs/private/migrations) adds credentials.rp_id and tags existing
// keys t4bs.com. Until it has run (the hub deploys first), the list falls back to the
// untagged columns so the owner's key keeps working; it is still offered only here, the
// one hub that binds GAME_DB. The read-only test owner's key is in dl-leads, never here.
const LIST_TAGGED = 'SELECT c.id AS credential_id, u.handle AS handle, c.public_key AS public_key, c.counter AS counter, c.rp_id AS rp_id FROM credentials c JOIN users u ON u.id = c.user_id';
const LIST_UNTAGGED = 'SELECT c.id AS credential_id, u.handle AS handle, c.public_key AS public_key, c.counter AS counter FROM credentials c JOIN users u ON u.id = c.user_id';
const BUMP_TAGGED = "UPDATE credentials SET counter = ?1, rp_id = COALESCE(NULLIF(TRIM(rp_id), ''), NULLIF(?2, '')) WHERE id = ?3";
const BUMP_UNTAGGED = 'UPDATE credentials SET counter = ?1 WHERE id = ?2';

const missingColumn = (err) => /no such column|has no column/i.test(String(err?.message ?? err));
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** An APP-binding-shaped fetcher over the game's D1. */
export function gamePasskeys(db) {
  return {
    async fetch(input, init) {
      const request = input instanceof Request && !init ? input : new Request(input, init);
      const url = new URL(request.url);
      if (!url.hostname.endsWith('.internal')) return reply({ ok: false }, 404);

      if (request.method === 'GET' && url.pathname === '/internal/owner-passkeys') {
        let rows;
        try {
          rows = (await db.prepare(LIST_TAGGED).all()).results ?? [];
        } catch (err) {
          if (!missingColumn(err)) throw err;
          rows = (await db.prepare(LIST_UNTAGGED).all()).results ?? [];
        }
        return reply({
          passkeys: rows.map((r) => ({
            credential_id: r.credential_id,
            email: '',
            handle: r.handle ?? '',
            public_key: r.public_key,
            counter: Number(r.counter ?? 0),
            rp_id: String(r.rp_id ?? '').trim().toLowerCase(),
          })),
        });
      }

      if (request.method === 'POST' && url.pathname === '/internal/owner-passkeys/counter') {
        const body = await request.json().catch(() => null);
        const credentialId = typeof body?.credentialId === 'string' ? body.credentialId : '';
        const counter = Number(body?.counter);
        if (!credentialId || !Number.isFinite(counter) || counter < 0) return reply({ ok: false }, 400);
        const rpId = typeof body?.rpId === 'string' ? body.rpId.trim().toLowerCase() : '';
        try {
          await db.prepare(BUMP_TAGGED).bind(counter, rpId, credentialId).run();
        } catch (err) {
          if (!missingColumn(err)) throw err;
          await db.prepare(BUMP_UNTAGGED).bind(counter, credentialId).run();
        }
        return reply({ ok: true });
      }

      return reply({ ok: false }, 404);
    },
  };
}

/** Give the site the game's passkeys as env.APP when GAME_DB is bound (production only). */
export function withGamePasskeys(site) {
  return {
    fetch(request, env, ctx) {
      if (!env?.GAME_DB || env.APP) return site.fetch(request, env, ctx);
      return site.fetch(request, { ...env, APP: gamePasskeys(env.GAME_DB) }, ctx);
    },
  };
}
