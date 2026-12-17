/**
 * A stand-in for the OWNER service binding: the dl-pendingbusiness owner hub
 * that answers who a dl_owner_session cookie belongs to (brief F5).
 *
 * The real hub verifies an HMAC-signed session (requireOwner). Here the cookie
 * value simply names the identity it vouches for, so a test picks its caller
 * by cookie: `dl_owner_session=owner@example.com`. A value containing
 * "stale" or "does-not-exist" is refused, like an expired or forged session.
 * Values starting with "reader" are the read-only test owner: refused for
 * anything but GET/HEAD, as requireOwner does.
 */
export const PRIMARY_OWNER = 'owner@example.com';

export function ownerCookie(email: string): string {
  return 'dl_owner_session=' + email;
}

export function fakeOwnerHub(opts: { primary?: string } = {}): Fetcher {
  const primary = (opts.primary ?? PRIMARY_OWNER).toLowerCase();
  return {
    fetch: async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const m = /(?:^|;\s*)dl_owner_session=([^;]+)/.exec(headers.get('cookie') ?? '');
      const email = m ? decodeURIComponent(m[1]).trim().toLowerCase() : '';
      if (!email || email.includes('stale') || email.includes('does-not-exist')) {
        return Response.json({ ok: false, deny: 'bad-token' }, { status: 401 });
      }
      const method = (headers.get('x-owner-method') ?? 'GET').toUpperCase();
      const reader = email.startsWith('reader');
      if (reader && method !== 'GET' && method !== 'HEAD') {
        return Response.json({ ok: false, deny: 'read-only' }, { status: 401 });
      }
      return Response.json({
        ok: true,
        email,
        role: reader ? 'reader' : 'owner',
        primary: email === primary,
      });
    },
  } as unknown as Fetcher;
}
