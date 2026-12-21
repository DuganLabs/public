import { describe, it, expect, beforeEach } from 'vitest';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { createSqliteD1, type SqliteD1 } from './helpers/sqlite-d1.js';
import { sessionUser } from '../src/auth/session.js';
import type { Env } from '../src/env.js';
import worker from '../src/index.js';

/**
 * Card pendingbusiness/T659804: invited members sign in on the shared
 * /owner/login. Owner-free: generated P-256 keys, example.com addresses and a
 * test-only OWNER_AUTH_SECRET. Each case runs the real shared login
 * (libs/basenative createPasskeyAuth behind the real dl-pendingbusiness entry,
 * wired as apps/pendingbusiness/www/src/index.js wires it), the real hub probe, the real APP
 * binding to this worker's /internal routes, the real migrations, and the app's
 * own session mapping and page gate.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const lib = (p: string) => import(/* @vite-ignore */ pathToFileURL(path.join(ROOT, p)).href);

const APEX = 'pendingbusiness.com';
const ORIGIN = 'https://private.pendingbusiness.com';

const OWNER = 'owner@example.com';
const READER = 'svc-reader@example.com';
const MEMBER = 'member@example.com';
const REVOKED = 'revoked@example.com';
const PENDING = 'pending@example.com';
const STRANGER = 'stranger@example.com';

const enc = new TextEncoder();
const b64url = (u: Uint8Array) =>
  Buffer.from(u).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256 = async (u: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', u));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
};
function coseKey(x: Uint8Array, y: Uint8Array): Uint8Array {
  return concat(
    Uint8Array.of(0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20),
    x,
    Uint8Array.of(0x22, 0x58, 0x20),
    y,
  );
}
function toDer(sig: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.slice(i);
    if (v[0] & 0x80) v = concat(Uint8Array.of(0), v);
    return concat(Uint8Array.of(0x02, v.length), v);
  };
  const body = concat(int(sig.slice(0, 32)), int(sig.slice(32)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

interface Key {
  id: string;
  privateKey: CryptoKey;
  cose: string;
}

async function makeKey(n: number): Promise<Key> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
  const x = new Uint8Array(Buffer.from(jwk.x!, 'base64url'));
  const y = new Uint8Array(Buffer.from(jwk.y!, 'base64url'));
  return {
    id: b64url(crypto.getRandomValues(new Uint8Array(16 + n))),
    privateKey: pair.privateKey,
    cose: b64url(coseKey(x, y)),
  };
}

async function assertion(key: Key, challenge: string, counter: number) {
  const clientDataJSON = enc.encode(
    JSON.stringify({ type: 'webauthn.get', challenge, origin: ORIGIN, crossOrigin: false }),
  );
  const count = new Uint8Array(4);
  new DataView(count.buffer).setUint32(0, counter);
  const authenticatorData = concat(await sha256(enc.encode(APEX)), Uint8Array.of(0x05), count);
  const signed = concat(authenticatorData, await sha256(clientDataJSON));
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, signed),
  );
  return {
    credentialId: key.id,
    challenge,
    clientDataJSON: b64url(clientDataJSON),
    authenticatorData: b64url(authenticatorData),
    signature: b64url(toDer(sig)),
  };
}

type Handler = { fetch: (r: Request, env: unknown, ctx?: unknown) => Promise<Response> };

describe('T659804: invited members sign in to PendingBusiness on the shared /owner login', () => {
  let d1: SqliteD1;
  let appEnv: Env;
  let hubEnv: Record<string, unknown>;
  let hub: Handler;
  let keys: Record<string, Key>;
  const ctx = { waitUntil() {}, passThroughOnException() {} };

  const addUser = (id: number, email: string, handle: string | null, role = 'user') =>
    d1.raw
      .prepare(
        'INSERT INTO users (id, email, display_name, filing_status, state, handle, role) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, email, 'Test ' + id, 'single', 'CA', handle, role);
  const addMember = (email: string, status: string) =>
    d1.raw.prepare('INSERT INTO members (email, status) VALUES (?, ?)').run(email, status);
  const addAppKey = (key: Key, userId: number) =>
    d1.raw
      .prepare(
        'INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at, rp_id) VALUES (?, ?, ?, 0, ?, ?, ?)',
      )
      .run(key.id, userId, key.cose, '["internal"]', 1_764_000_000, APEX);
  const usersDump = () => d1.raw.prepare('SELECT * FROM users ORDER BY id').all();

  beforeEach(async () => {
    d1 = createSqliteD1();
    const { memoryPasskeyStore } = await lib('libs/basenative/src/auth-store.js');
    const store = memoryPasskeyStore();
    // The hub exactly as apps/pendingbusiness/www/src/index.js wires it (same
    // ownerMount, same env.invitedMember injection, same probe option), built from
    // the plain-JS shared libraries by path: the nested workspace cannot resolve
    // the site entry's @duganlabs/greenput and @duganlabs/pm imports in CI.
    const { invitedMember } = await lib('services/tenant-site/src/invited-members.js');
    const { createSite } = await lib('libs/basenative/src/site.js');
    const { withOwnerSessionProbe } = await lib('libs/basenative/src/auth/session-probe.js');
    const content = JSON.parse(
      readFileSync(
        path.join(ROOT, 'services/tenant-site/tenants/pendingbusiness/content.json'),
        'utf8',
      ),
    );
    const brandAssets = await import(
      /* @vite-ignore */ pathToFileURL(
        path.join(ROOT, 'services/tenant-site/tenants/pendingbusiness/brand/assets.generated.js'),
      ).href
    );
    const site = createSite(content, brandAssets.default, {
      ownerMount: '/owner',
      passkeyStore: () => store,
      passkeyStoreLabel: 'test store',
    }) as Handler;
    const withMembers: Handler = {
      fetch: (r, env, c) => site.fetch(r, { ...(env as object), invitedMember }, c),
    };
    const probed = withOwnerSessionProbe(withMembers, { domain: APEX, invitedMember }) as Handler;
    hub = {
      fetch: (r, env) => probed.fetch(r, env, ctx),
    };

    keys = {
      owner: await makeKey(0),
      reader: await makeKey(1),
      member: await makeKey(2),
      revoked: await makeKey(3),
      pending: await makeKey(4),
      stranger: await makeKey(5),
    };
    // Hub store (dl-leads owner_passkeys): the owner and the read-only test owner.
    // owner_passkeys holds SPKI keys (unlike the app's COSE credentials).
    const { coseToSpki } = await lib('libs/basenative/src/auth/cose.js');
    const spki = (k: Key) => b64url(coseToSpki(k.cose));
    await store.savePasskey({
      credentialId: keys.owner.id,
      email: OWNER,
      publicKeySpki: spki(keys.owner),
      rpId: APEX,
    });
    await store.savePasskey({
      credentialId: keys.reader.id,
      email: READER,
      publicKeySpki: spki(keys.reader),
      rpId: APEX,
    });

    // App store (credentials): member, revoked member, pending invite, unknown user.
    addUser(2, MEMBER, 'member', 'admin');
    addUser(3, REVOKED, 'revoked');
    addUser(4, PENDING, 'pending');
    addUser(5, STRANGER, 'stranger');
    addAppKey(keys.member, 2);
    addAppKey(keys.revoked, 3);
    addAppKey(keys.pending, 4);
    addAppKey(keys.stranger, 5);
    addMember(MEMBER, 'active');
    addMember(REVOKED, 'prospect'); // was active, revoked back to prospect
    addMember(PENDING, 'pending'); // invited, not accepted

    appEnv = {
      DB: d1.db,
      ASSETS: {
        fetch: async () =>
          new Response('<html>asset</html>', { headers: { 'content-type': 'text/html' } }),
      } as unknown as Fetcher,
      OWNER_EMAIL: OWNER,
      RP_NAME: 'PendingBusiness',
      RP_ID: APEX,
      RP_ORIGIN: ORIGIN,
      ADMIN_HANDLES: 'wmd,warren',
    };
    hubEnv = {
      OWNER_AUTH_SECRET: 'test-only-owner-auth-secret',
      OWNER_EMAILS: OWNER,
      TEST_OWNER_EMAILS: READER,
      OWNER_HANDLES: 'warren',
      APP: {
        fetch: (input: string | Request, init?: RequestInit) =>
          (worker as unknown as Handler).fetch(new Request(input, init), appEnv, ctx),
      },
    };
    appEnv.OWNER = {
      fetch: (input: string, init?: RequestInit) => hub.fetch(new Request(input, init), hubEnv),
    } as unknown as Fetcher;
  });

  /** Sign in with a key through the real shared /owner login. */
  async function signIn(key: Key, env: Record<string, unknown> = hubEnv) {
    const optRes = await hub.fetch(
      new Request(ORIGIN + '/owner/api/auth/login/options', { method: 'POST', body: '{}' }),
      env,
    );
    const opt = (await optRes.json()) as { challenge: string };

    const body = await assertion(key, opt.challenge, 1);
    const res = await hub.fetch(
      new Request(ORIGIN + '/owner/api/auth/login/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      env,
    );
    const json = (await res.json()) as { ok?: boolean; email?: string; redirect?: string };
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
    return { status: res.status, json, cookie };
  }

  const appGet = (p: string, cookie: string, method = 'GET') =>
    (worker as unknown as Handler).fetch(
      new Request(ORIGIN + p, { method, headers: cookie ? { cookie } : {} }),
      appEnv,
      ctx,
    );
  const probe = async (cookie: string, method = 'GET') => {
    const r = await hub.fetch(
      new Request('https://owner.internal/internal/owner-session', {
        headers: { cookie, 'x-owner-method': method },
      }),
      hubEnv,
    );
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };

  it('a hub-listed owner signs in and reaches the app as the owner row, with full owner rights', async () => {
    const s = await signIn(keys.owner);
    expect(s.status).toBe(200);
    expect(s.json.email).toBe(OWNER);
    expect(s.json.redirect).toBe('/owner');
    expect(await probe(s.cookie)).toMatchObject({
      status: 200,
      body: { ok: true, email: OWNER, role: 'owner', primary: true },
    });
    const me = await sessionUser(
      new Request(ORIGIN + '/app', { headers: { cookie: s.cookie } }),
      appEnv,
    );
    expect(me?.id).toBe(1);
    expect((await appGet('/app', s.cookie)).status).toBe(200);
    const hubPage = await hub.fetch(
      new Request(ORIGIN + '/owner', { headers: { cookie: s.cookie } }),
      hubEnv,
    );
    expect(hubPage.status).toBe(200);
  });

  it('an active invited member signs in on /owner/login and reaches the app as their own row, as role user', async () => {
    const s = await signIn(keys.member);
    expect(s.status).toBe(200);
    expect(s.json.email).toBe(MEMBER);
    expect(s.json.redirect).toBe('/');
    expect(s.cookie).toMatch(/^dl_owner_session=/);
    expect(await probe(s.cookie)).toMatchObject({
      status: 200,
      body: { ok: true, email: MEMBER, role: 'member', primary: false },
    });
    const me = await sessionUser(
      new Request(ORIGIN + '/app', { headers: { cookie: s.cookie } }),
      appEnv,
    );
    // Their own row (id 2), and never admin even though that row says 'admin'.
    expect(me).toEqual({ id: 2, handle: 'member', role: 'user' });
    expect((await appGet('/app', s.cookie)).status).toBe(200);
    const who = (await (await appGet('/api/auth/me', s.cookie)).json()) as {
      user: { id: string; isAdmin: boolean } | null;
    };
    expect(who.user?.id).toBe('2');
    expect(who.user?.isAdmin).toBe(false);
    // A member may write their own data (not read-only like the test owner).
    expect((await probe(s.cookie, 'POST')).status).toBe(200);
  });

  it('a member session does not open the owner hub', async () => {
    const s = await signIn(keys.member);
    const r = await hub.fetch(
      new Request(ORIGIN + '/owner', { headers: { cookie: s.cookie }, redirect: 'manual' }),
      hubEnv,
    );
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/owner/login');
  });

  it('a revoked member is refused at sign-in (fail closed)', async () => {
    const s = await signIn(keys.revoked);
    expect(s.status).toBe(401);
    expect(s.cookie).toBe('');
  });

  it('a revoked member with a session issued while active loses access on the next request', async () => {
    d1.raw.prepare("UPDATE members SET status = 'active' WHERE email = ?").run(REVOKED);
    const s = await signIn(keys.revoked);
    expect(s.status).toBe(200);
    expect((await appGet('/app', s.cookie)).status).toBe(200);
    d1.raw.prepare('DELETE FROM members WHERE email = ?').run(REVOKED);
    expect((await probe(s.cookie)).status).toBe(401);
    const page = await appGet('/app', s.cookie);
    expect(page.status).toBe(302);
    expect(page.headers.get('location')).toContain('/owner/login');
    expect((await appGet('/api/situation', s.cookie)).status).toBe(401);
  });

  it('a pending (invited, not accepted) member is refused', async () => {
    expect((await signIn(keys.pending)).status).toBe(401);
  });

  it('an unknown email (users row with a passkey, no membership) is refused at sign-in', async () => {
    const s = await signIn(keys.stranger);
    expect(s.status).toBe(401);
    expect(s.cookie).toBe('');
  });

  it('a validly signed session for an unknown, non-member email is refused by the probe and the app', async () => {
    const { signOwnerSession } = await lib('libs/basenative/src/auth/webauthn.js');
    const cookie =
      'dl_owner_session=' + (await signOwnerSession(STRANGER, 'test-only-owner-auth-secret'));
    expect((await probe(cookie)).status).toBe(401);
    expect((await appGet('/api/situation', cookie)).status).toBe(401);
    const forged = 'dl_owner_session=' + (await signOwnerSession(MEMBER, 'another-secret'));
    expect((await probe(forged)).status).toBe(401);
  });

  it('an active member with no users row of their own is not signed in and no row is created', async () => {
    d1.raw.prepare('DELETE FROM credentials WHERE user_id = 2').run();
    d1.raw.prepare('DELETE FROM users WHERE id = 2').run();
    const { signOwnerSession } = await lib('libs/basenative/src/auth/webauthn.js');
    const cookie =
      'dl_owner_session=' + (await signOwnerSession(MEMBER, 'test-only-owner-auth-secret'));
    const before = usersDump();
    expect(
      await sessionUser(new Request(ORIGIN + '/app', { headers: { cookie } }), appEnv),
    ).toBeNull();
    expect(usersDump()).toEqual(before);
  });

  it('the membership endpoint answers only on the internal host, and fails closed on bad input', async () => {
    const call = (url: string, body: unknown) =>
      (worker as unknown as Handler).fetch(
        new Request(url, { method: 'POST', body: JSON.stringify(body) }),
        appEnv,
        ctx,
      );
    const pub = await call(ORIGIN + '/internal/invited-member', { email: MEMBER });
    // On the public host the path is not an internal route: it falls through to the
    // static assets and never answers the membership check.
    expect(pub.headers.get('content-type') ?? '').not.toContain('application/json');
    expect(await pub.text()).not.toContain('"member"');
    const ok = await call('https://app.internal/internal/invited-member', {
      email: 'Member@Example.com',
    });
    expect(await ok.json()).toEqual({ member: true });
    for (const email of [REVOKED, PENDING, STRANGER, '', 42, null]) {
      const r = await call('https://app.internal/internal/invited-member', { email });
      expect(await r.json(), String(email)).toEqual({ member: false });
    }
  });

  it('if the membership lookup fails, member sign-in fails closed and owners still sign in', async () => {
    d1.raw.exec('DROP TABLE members');
    expect((await signIn(keys.member)).status).toBe(401);
    expect((await signIn(keys.owner)).status).toBe(200);
  });

  it('without the PendingBusiness opt-in, the same member key is refused (other sites unchanged)', async () => {
    const { createPasskeyAuth } = await lib('libs/basenative/src/auth/passkeys.js');
    const { memoryPasskeyStore } = await lib('libs/basenative/src/auth-store.js');
    const auth = createPasskeyAuth({ passkeyStore: () => memoryPasskeyStore() });
    const opt = (await (
      await auth.authLoginOptions(
        { domain: APEX },
        new URL(ORIGIN + '/owner/api/auth/login/options'),
        hubEnv,
      )
    ).json()) as { challenge: string };
    const url = new URL(ORIGIN + '/owner/api/auth/login/verify');
    const res = await auth.authLoginVerify(
      { domain: APEX },
      url,
      new Request(url, {
        method: 'POST',
        body: JSON.stringify(await assertion(keys.member, opt.challenge, 1)),
      }),
      hubEnv,
      { ownerMount: '/owner' },
    );
    expect(res.status).toBe(401);
    const { withOwnerSessionProbe } = await lib('libs/basenative/src/auth/session-probe.js');
    const { signOwnerSession } = await lib('libs/basenative/src/auth/webauthn.js');
    const plain = withOwnerSessionProbe({ fetch: async () => new Response('x') }, { domain: APEX });
    const cookie =
      'dl_owner_session=' + (await signOwnerSession(MEMBER, 'test-only-owner-auth-secret'));
    const p = await plain.fetch(
      new Request('https://owner.internal/internal/owner-session', { headers: { cookie } }),
      hubEnv,
    );
    expect(p.status).toBe(401);
  });

  it('the gp-tenant-site entry opts in: it injects invitedMember on pendingbusiness env and on owner.internal probe', () => {
    const entry = readFileSync(
      path.join(ROOT, 'services/tenant-site/src/private-hosts.js'),
      'utf8',
    );
    expect(entry).toContain('invitedMember: pbInvitedMember');
    expect(entry).toContain('domain: pendingbusinessContent.domain');
    expect(entry).toContain("siteOptions: { ownerMount: '/owner' }");
  });

  describe('svc-test-owner (#283) is unchanged', () => {
    it('the read-only test owner signs in, resolves as reader on GET, and is refused on writes', async () => {
      const s = await signIn(keys.reader);
      expect(s.status).toBe(200);
      expect(s.json.email).toBe(READER);
      expect(await probe(s.cookie)).toMatchObject({
        status: 200,
        body: { ok: true, email: READER, role: 'reader' },
      });
      expect((await probe(s.cookie, 'POST')).status).toBe(401);
    });

    it('a read-only test owner listed as an active member stays a reader: no writes, no rows written', async () => {
      addMember(READER, 'active');
      const s = await signIn(keys.reader);
      expect(s.status).toBe(200);
      expect((await probe(s.cookie, 'POST')).status).toBe(401);
      const before = usersDump();
      expect(
        await sessionUser(new Request(ORIGIN + '/app', { headers: { cookie: s.cookie } }), appEnv),
      ).toBeNull();
      expect(usersDump()).toEqual(before);
    });
  });
});
