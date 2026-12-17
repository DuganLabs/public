import { describe, it, expect, beforeEach } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSqliteD1, type SqliteD1 } from './helpers/sqlite-d1.js';
import { handleInternal } from '../src/routes/internal-passkeys.js';
import { sessionUser } from '../src/auth/session.js';
import type { Env } from '../src/env.js';

/**
 * Brief F5 / card pendingbusiness/T7: existing passkeys keep working on the
 * shared /owner login. No Warren, no browser: the stored credential records
 * (the exported shape of the live credentials table: id, user_id, public_key
 * as base64url COSE, counter, transports, created_at, nickname) are seeded
 * BEFORE migration 0007, the real migrations run, and then each key signs in
 * through the real shared login (libs/basenative createPasskeyAuth: options,
 * the shared verifier, counter bump over the APP binding) and the resulting
 * dl_owner_session resolves, through the real hub probe, to the same app user.
 *
 * The keys are generated here (P-256, like every key in the table). No live
 * key, credential id, email or secret is in this file; OWNER_AUTH_SECRET is a
 * test literal. Three records, as on PendingBusiness today.
 *
 * This fails without the change: drop 0007 and the APP passkey list query
 * errors on rp_id; drop the probe or the session mapping and the cookie never
 * becomes the app user; sign for the wrong rpId and the verifier refuses it.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../..');
// Plain-JS shared library, imported by path (it is not a dependency of this workspace).
const lib = (p: string) => import(/* @vite-ignore */ path.join(ROOT, 'libs/basenative/src', p));

const APEX = 'pendingbusiness.com';
const ORIGIN = 'https://private.pendingbusiness.com';
const C = { domain: APEX, name: 'PendingBusiness' };
const HUB_ENV_BASE = {
  OWNER_AUTH_SECRET: 'test-only-owner-auth-secret',
  OWNER_EMAILS: 'owner@example.com',
  OWNER_HANDLES: 'warren',
};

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

/** COSE_Key EC2 / P-256 / ES256, the way the app stored public_key. */
function coseKey(x: Uint8Array, y: Uint8Array): Uint8Array {
  return concat(
    Uint8Array.of(0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20),
    x,
    Uint8Array.of(0x22, 0x58, 0x20),
    y,
  );
}

/** Raw r||s (WebCrypto) to the ASN.1 DER a real authenticator returns. */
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
  record: Record<string, unknown>;
}

async function makeKey(i: number, counter: number, nickname: string | null): Promise<Key> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
  const x = new Uint8Array(Buffer.from(jwk.x!, 'base64url'));
  const y = new Uint8Array(Buffer.from(jwk.y!, 'base64url'));
  const id = b64url(crypto.getRandomValues(new Uint8Array(16 + i)));
  return {
    id,
    privateKey: pair.privateKey,
    record: {
      id,
      user_id: 1,
      public_key: b64url(coseKey(x, y)),
      counter,
      transports: JSON.stringify(i === 2 ? ['hybrid', 'internal'] : ['internal']),
      created_at: 1_764_000_000 + i,
      nickname,
    },
  };
}

/** What a browser sends to /owner/api/auth/login/verify for this key. */
async function assertion(key: Key, challenge: string, counter: number, rpId = APEX) {
  const clientDataJSON = enc.encode(
    JSON.stringify({ type: 'webauthn.get', challenge, origin: ORIGIN, crossOrigin: false }),
  );
  const count = new Uint8Array(4);
  new DataView(count.buffer).setUint32(0, counter);
  const authenticatorData = concat(await sha256(enc.encode(rpId)), Uint8Array.of(0x05), count);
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

describe('F5 migration: existing PendingBusiness passkeys on the shared /owner login', () => {
  let keys: Key[];
  let d1: SqliteD1;
  let before: Record<string, unknown>[];
  let appEnv: Env;
  let hubEnv: Record<string, unknown>;
  let auth: {
    authLoginOptions: (c: unknown, url: URL, env: unknown) => Promise<Response>;
    authLoginVerify: (
      c: unknown,
      url: URL,
      req: Request,
      env: unknown,
      o?: unknown,
    ) => Promise<Response>;
  };
  let hub: { fetch: (r: Request, env: unknown) => Promise<Response> };

  beforeEach(async () => {
    keys = [
      await makeKey(0, 12, 'MacBook'),
      await makeKey(1, 0, null),
      await makeKey(2, 57, 'Phone'),
    ];
    d1 = createSqliteD1({
      beforeMigration: (file, raw) => {
        if (!file.startsWith('0007')) return;
        // The table as it is in production before this change: untagged.
        const cols = (
          raw.prepare('PRAGMA table_info(credentials)').all() as { name: string }[]
        ).map(c => c.name);
        expect(cols).not.toContain('rp_id');
        const insert = raw.prepare(
          'INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at, nickname) VALUES (?, ?, ?, ?, ?, ?, ?)',
        );
        for (const k of keys) {
          const r = k.record;
          insert.run(
            r.id as string,
            r.user_id as number,
            r.public_key as string,
            r.counter as number,
            r.transports as string,
            r.created_at as number,
            r.nickname as string | null,
          );
        }
      },
    });
    before = keys.map(k => k.record);

    const { createPasskeyAuth } = await lib('auth/passkeys.js');
    const { memoryPasskeyStore } = await lib('auth-store.js');
    const { withOwnerSessionProbe } = await lib('auth/session-probe.js');
    const store = memoryPasskeyStore();
    auth = createPasskeyAuth({ passkeyStore: () => store, storeLabel: 'test store' });
    appEnv = {
      DB: d1.db,
      ASSETS: {} as Fetcher,
      OWNER_EMAIL: 'owner@example.com',
      RP_NAME: 'PendingBusiness',
      RP_ID: APEX,
      RP_ORIGIN: ORIGIN,
      ADMIN_HANDLES: 'wmd,warren',
    };
    // dl-pendingbusiness -> pending-business (APP) and back (OWNER), as service bindings.
    hubEnv = {
      ...HUB_ENV_BASE,
      APP: {
        fetch: (input: string, init?: RequestInit) =>
          handleInternal(new Request(input, init), appEnv),
      },
    };
    hub = withOwnerSessionProbe(
      { fetch: async () => new Response('hub page', { status: 404 }) },
      { domain: APEX },
    );
    appEnv.OWNER = {
      fetch: (input: string, init?: RequestInit) => hub.fetch(new Request(input, init), hubEnv),
    } as unknown as Fetcher;
  });

  async function signIn(key: Key, counter: number, rpId = APEX): Promise<Response> {
    const optRes = await auth.authLoginOptions(
      C,
      new URL(ORIGIN + '/owner/api/auth/login/options'),
      hubEnv,
    );
    const opt = (await optRes.json()) as {
      rpId: string;
      challenge: string;
      allowCredentials: { id: string }[];
    };
    expect(opt.rpId).toBe(APEX);
    expect(opt.allowCredentials.map(c => c.id)).toEqual(
      expect.arrayContaining(keys.map(k => k.id)),
    );
    const url = new URL(ORIGIN + '/owner/api/auth/login/verify');
    const body = await assertion(key, opt.challenge, counter, rpId);
    return auth.authLoginVerify(
      C,
      url,
      new Request(url, { method: 'POST', body: JSON.stringify(body) }),
      hubEnv,
      {
        ownerMount: '/owner',
      },
    );
  }

  it('0007 tags all three records with the apex rpId and changes nothing else (no data loss)', () => {
    const rows = d1.raw
      .prepare(
        'SELECT id, user_id, public_key, counter, transports, created_at, nickname, rp_id FROM credentials ORDER BY created_at',
      )
      .all() as Record<string, unknown>[];
    expect(rows).toHaveLength(3);
    for (const [i, row] of rows.entries()) {
      const { rp_id, ...rest } = row;
      expect(rp_id).toBe(APEX);
      expect(rest).toEqual(before[i]);
    }
  });

  it('each existing passkey signs in on /owner/login and lands in the app as the same user', async () => {
    for (const [i, key] of keys.entries()) {
      const next = Number(before[i].counter) + 1;
      const res = await signIn(key, next);
      expect(res.status, 'key ' + i).toBe(200);
      const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
      expect(cookie).toMatch(/^dl_owner_session=/);

      const me = await sessionUser(new Request(ORIGIN + '/app', { headers: { cookie } }), appEnv);
      expect(me).toEqual({ id: 1, handle: 'warren', role: 'user' });

      const row = d1.raw
        .prepare('SELECT counter, rp_id FROM credentials WHERE id = ?')
        .get(key.id) as {
        counter: number;
        rp_id: string;
      };
      expect(row).toEqual({ counter: next, rp_id: APEX });
    }
  });

  it('the shared verifier refuses an assertion made for another rpId', async () => {
    const res = await signIn(keys[0], 13, 'private.pendingbusiness.com');
    expect(res.status).toBe(401);
  });

  it('a key that is not in the exported records is refused', async () => {
    const stranger = await makeKey(9, 0, null);
    const optRes = await auth.authLoginOptions(
      C,
      new URL(ORIGIN + '/owner/api/auth/login/options'),
      hubEnv,
    );
    const opt = (await optRes.json()) as { challenge: string };
    const url = new URL(ORIGIN + '/owner/api/auth/login/verify');
    const body = await assertion(stranger, opt.challenge, 1);
    const res = await auth.authLoginVerify(
      C,
      url,
      new Request(url, { method: 'POST', body: JSON.stringify(body) }),
      hubEnv,
    );
    expect(res.status).toBe(401);
  });

  it('0007 backfills an empty rp_id too, so no app key is left untagged and offered to every RP', async () => {
    // A row whose rp_id is '' (not NULL) would fall through to the label fallback in
    // the shared login and, with no label, match every RP. Re-run the migration's
    // backfill statement over such rows.
    d1.raw.exec("UPDATE credentials SET rp_id = ''");
    d1.raw.exec(
      "UPDATE credentials SET rp_id = '  ' WHERE id = (SELECT id FROM credentials ORDER BY created_at LIMIT 1)",
    );
    const sql = readFileSync(
      path.join(
        ROOT,
        'apps/pendingbusiness/private/workspace/migrations/0007_credentials_rp_id.sql',
      ),
      'utf8',
    );
    const backfill = sql.split('\n').filter(l => /^UPDATE credentials/.test(l));
    expect(backfill).toHaveLength(1);
    d1.raw.exec(backfill[0]);
    const tags = (d1.raw.prepare('SELECT rp_id FROM credentials').all() as { rp_id: string }[]).map(
      r => r.rp_id,
    );
    expect(tags).toEqual([APEX, APEX, APEX]);

    // Tagged keys are offered only for their own RP: another site's login options
    // (same store, rpId t4bs.com) list none of them.
    const optRes = await auth.authLoginOptions(
      { domain: 't4bs.com', name: 'T4BS' },
      new URL('https://private.t4bs.com/owner/api/auth/login/options'),
      hubEnv,
    );
    const opt = (await optRes.json()) as { rpId: string; allowCredentials: { id: string }[] };
    expect(opt.rpId).toBe('t4bs.com');
    for (const k of keys) expect(opt.allowCredentials.map(c => c.id)).not.toContain(k.id);
  });

  it('rollback: dropping the rp_id column leaves every key and counter in place', () => {
    d1.raw.exec('ALTER TABLE credentials DROP COLUMN rp_id');
    const rows = d1.raw
      .prepare(
        'SELECT id, user_id, public_key, counter, transports, created_at, nickname FROM credentials ORDER BY created_at',
      )
      .all();
    expect(rows).toEqual(before);
  });
});
