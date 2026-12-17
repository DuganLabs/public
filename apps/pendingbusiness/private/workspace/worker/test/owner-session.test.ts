import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteD1, type SqliteD1 } from './helpers/sqlite-d1.js';
import { fakeOwnerHub, ownerCookie } from './helpers/owner-hub.js';
import { sessionUser } from '../src/auth/session.js';
import type { Env } from '../src/env.js';

/**
 * Which users row a shared /owner session signs in as (brief F5), over the
 * real migrations. The seeded user 1 (handle warren) stands in for the live
 * owner row, whose email may still be a placeholder.
 */
function envFor(d1: SqliteD1, owner: Fetcher | null = fakeOwnerHub()): Env {
  return {
    DB: d1.db,
    ASSETS: {} as Fetcher,
    ...(owner ? { OWNER: owner } : {}),
    OWNER_EMAIL: 'owner@example.com',
    RP_NAME: 'PendingBusiness',
    RP_ID: 'pendingbusiness.com',
    RP_ORIGIN: 'https://private.pendingbusiness.com',
    ADMIN_HANDLES: 'wmd,warren',
  };
}
const req = (cookie?: string, method = 'GET') =>
  new Request('https://private.pendingbusiness.com/api/situation', {
    method,
    headers: cookie ? { cookie } : {},
  });
const userCount = (d1: SqliteD1) =>
  (d1.raw.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;

describe('shared owner session -> app user', () => {
  let d1: SqliteD1;
  beforeEach(() => {
    d1 = createSqliteD1();
  });

  it('the primary owner is the seeded admin row even when its email is a placeholder', async () => {
    d1.raw.prepare("UPDATE users SET email = 'warren@placeholder.invalid' WHERE id = 1").run();
    const me = await sessionUser(req(ownerCookie('Owner@Example.com')), envFor(d1));
    expect(me?.id).toBe(1);
    expect(me?.handle).toBe('warren');
  });

  it('an email that matches a row signs in as that row', async () => {
    d1.raw
      .prepare(
        "INSERT INTO users (id, email, display_name, filing_status, state, handle) VALUES (5, 'second@example.com', 'S', 'mfj', 'CA', 'second')",
      )
      .run();
    expect((await sessionUser(req(ownerCookie('second@example.com')), envFor(d1)))?.id).toBe(5);
  });

  it('the read-only test owner gets its own empty row, never the owner row', async () => {
    const before = userCount(d1);
    const me = await sessionUser(req(ownerCookie('reader-svc@example.com')), envFor(d1));
    expect(me).not.toBeNull();
    expect(me!.id).not.toBe(1);
    expect(me!.role).toBe('user');
    expect(userCount(d1)).toBe(before + 1);
    const again = await sessionUser(req(ownerCookie('reader-svc@example.com')), envFor(d1));
    expect(again!.id).toBe(me!.id);
    expect(userCount(d1)).toBe(before + 1);
  });

  it('the read-only test owner is not signed in for a write', async () => {
    expect(
      await sessionUser(req(ownerCookie('reader-svc@example.com'), 'POST'), envFor(d1)),
    ).toBeNull();
  });

  it('no cookie, a refused cookie, the retired pb_auth cookie, or no hub binding: nobody', async () => {
    expect(await sessionUser(req(), envFor(d1))).toBeNull();
    expect(await sessionUser(req(ownerCookie('stale')), envFor(d1))).toBeNull();
    expect(await sessionUser(req('pb_auth=tok-warren'), envFor(d1))).toBeNull();
    expect(await sessionUser(req(ownerCookie('owner@example.com')), envFor(d1, null))).toBeNull();
  });

  it('the hub is asked only when the shared cookie is present', async () => {
    let calls = 0;
    const counting = {
      fetch: async (...a: Parameters<Fetcher['fetch']>) => {
        calls++;
        return fakeOwnerHub().fetch(...a);
      },
    } as unknown as Fetcher;
    await sessionUser(req('other=1'), envFor(d1, counting));
    expect(calls).toBe(0);
    await sessionUser(req(ownerCookie('owner@example.com')), envFor(d1, counting));
    expect(calls).toBe(1);
  });
});
