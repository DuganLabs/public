// Shared helpers for the double opt-in and suppression modules (consent_events ledger, migration 0006).
export const iso = (ms) => new Date(ms).toISOString();
export const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export { sha256 };

/** Salted hash of an address for the suppression list (SUPPRESSION_SALT is optional; the default keeps the list stable). */
export const hashEmail = (env, email) => sha256((env.SUPPRESSION_SALT ?? 'dl-suppress-v1') + ':' + String(email).trim().toLowerCase());

export async function isSuppressed(env, email) {
  const row = await env.DB.prepare('SELECT 1 AS x FROM suppressions WHERE email_hash = ?').bind(await hashEmail(env, email)).first();
  return !!row;
}

/** One ledger row. ctx: { ipHash, ua, page, consentVersion }. Rows with a nonce are written once per (lead, event, nonce). */
export async function ledger(env, row, event, nonce, ctx, now) {
  await env.DB.prepare(
    'INSERT OR IGNORE INTO consent_events (lead_id, event, nonce, source, consent_version, page_url, ip_hash, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(row.id, event, nonce, row.source, ctx.consentVersion ?? row.consent_version ?? null, ctx.page ?? null, ctx.ipHash ?? null, ctx.ua ?? null, iso(now)).run();
}
