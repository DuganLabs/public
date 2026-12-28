// Server-only adapter to GreenPut's existing global consumer account store.
// A legacy CRM session and the public /portal/me response are insufficient
// because neither establishes a currently verified consumer address.
export const PORTAL_ORIGINS = new Set(['https://api.greenput.com', 'https://account.greenput.com']);
export const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export const opaqueId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_:-]{1,128}$/.test(id);

export function address(raw) {
  if (typeof raw !== 'string' || raw.length > 254 || /[\x00-\x1f\x7f]/.test(raw)) return null;
  const value = raw.trim().toLowerCase();
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value) ? value : null;
}

export function singleCookie(request, name) {
  const cookies = (request.headers.get('cookie') ?? '').split(';')
    .map((part) => part.trim()).filter((part) => part.startsWith(name + '='));
  return cookies.length === 1 ? cookies[0].slice(name.length + 1) : null;
}

export async function lookupPortalIdentity(token, { SESSIONS, DB } = {}) {
  if (!SESSIONS || !DB || !UUID.test(token)) return null;
  const raw = await SESSIONS.get('portal:' + token);
  if (!raw) return null;
  let session;
  try { session = JSON.parse(raw); } catch { return null; }
  if (!opaqueId(session?.consumerId) || !address(session.email)) return null;
  const account = await DB.prepare(
    'SELECT id, email, email_verified_at FROM consumer_accounts WHERE id = ?'
  ).bind(session.consumerId).first();
  if (!account || address(account.email) !== address(session.email)
    || !Number.isFinite(Date.parse(account.email_verified_at))) return null;
  return { subject: account.id, verified: true, email: address(account.email) };
}

export async function resolvePortalIdentity(request, portal) {
  if (!PORTAL_ORIGINS.has(new URL(request.url).origin)) return null;
  return lookupPortalIdentity(singleCookie(request, 'gp_portal'), portal);
}
