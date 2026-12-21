/* t4bs/T7 (brief pendingbusiness/F5): the game's existing passkeys keep working on
   the shared /owner passkey login.

   T4BS has two owner passkeys today: the game's own (tabs-db credentials, handle
   "wmd", public_key as base64url COSE) and one in dl-leads owner_passkeys tagged
   t4bs.com. Here a stand-in for each is generated (P-256, as every key there is).
   The game record is seeded BEFORE migration 0008, the real schema.sql and
   migrations run on SQLite (node:sqlite, D1's engine), and then each key signs in
   through the real shared login (libs/basenative createPasskeyAuth: options, the
   shared verifier, the counter bump), with the game's keys reaching it through the
   real hub wrapper (apps/t4bs/www/src/game-passkeys.js, GAME_DB), and the
   resulting dl_owner_session resolves through the real hub probe
   (withOwnerSessionProbe) and the game's real currentUser to the same game user.

   No live key, credential id, email or secret is in this file; OWNER_AUTH_SECRET
   is a test literal.

   This fails without the change: drop 0008 and the first test errors on rp_id;
   drop the GAME_DB wrapper and the game key is never offered; drop the probe or
   the mapping and the cookie never becomes the game user. */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { currentUser } from "../functions/_shared/util.js";
import { withGamePasskeys } from "../../../../services/tenant-site/src/game-passkeys.js";
import { createPasskeyAuth } from "../../../../libs/basenative/src/auth/passkeys.js";
import { memoryPasskeyStore } from "../../../../libs/basenative/src/auth-store.js";
import { withOwnerSessionProbe } from "../../../../libs/basenative/src/auth/session-probe.js";
import { signOwnerSession } from "../../../../libs/basenative/src/auth/webauthn.js";

const here = (p) => new URL(p, import.meta.url);
const APEX = "t4bs.com";
const ORIGIN = "https://private.t4bs.com";
const C = { domain: APEX, name: "T4BS" };
const OWNER = "owner@example.com";
const READER = "reader@example.com";

/* ── A D1 over node:sqlite (prepare/bind/first/all/run, ?N params). ── */
function sqliteD1() {
  const raw = new DatabaseSync(":memory:");
  const writes = [];
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    async first() { return raw.prepare(sql).get(...args) ?? null; },
    async all() { return { results: raw.prepare(sql).all(...args) }; },
    async run() { if (!/^\s*select/i.test(sql)) writes.push(sql.trim().split(/\s+/).slice(0, 3).join(" ")); return { meta: raw.prepare(sql).run(...args) }; },
  });
  return { raw, writes, db: { prepare: (sql) => stmt(sql) } };
}

function migrate(d1, { before, upTo = Infinity } = {}) {
  d1.raw.exec(readFileSync(here("../schema.sql"), "utf8"));
  const files = readdirSync(here("../migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    if (Number.parseInt(f, 10) > upTo) break;
    if (before) before(f);
    d1.raw.exec(readFileSync(here("../migrations/" + f), "utf8"));
  }
}

/* ── WebAuthn bits a browser would produce. ── */
const enc = new TextEncoder();
const b64url = (u) => Buffer.from(u).toString("base64url");
const sha256 = async (u) => new Uint8Array(await crypto.subtle.digest("SHA-256", u));
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};
const coseKey = (x, y) => concat(Uint8Array.of(0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20), x, Uint8Array.of(0x22, 0x58, 0x20), y);
function toDer(sig) {
  const int = (b) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.slice(i);
    if (v[0] & 0x80) v = concat(Uint8Array.of(0), v);
    return concat(Uint8Array.of(0x02, v.length), v);
  };
  const body = concat(int(sig.slice(0, 32)), int(sig.slice(32)));
  return concat(Uint8Array.of(0x30, body.length), body);
}
async function makeKey(n) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  return {
    id: b64url(crypto.getRandomValues(new Uint8Array(16 + n))),
    privateKey: pair.privateKey,
    cose: b64url(coseKey(Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url"))),
    spki: b64url(spki),
  };
}
async function assertion(key, challenge, counter, rpId = APEX) {
  const clientDataJSON = enc.encode(JSON.stringify({ type: "webauthn.get", challenge, origin: ORIGIN, crossOrigin: false }));
  const count = new Uint8Array(4);
  new DataView(count.buffer).setUint32(0, counter);
  const authenticatorData = concat(await sha256(enc.encode(rpId)), Uint8Array.of(0x05), count);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, concat(authenticatorData, await sha256(clientDataJSON))));
  return { credentialId: key.id, challenge, clientDataJSON: b64url(clientDataJSON), authenticatorData: b64url(authenticatorData), signature: b64url(toDer(sig)) };
}

const SECRET = "test-only-owner-auth-secret";
const USER_ID = "00000000-0000-4000-8000-000000000001";

describe("t4bs/T7: existing T4BS passkeys on the shared /owner login", () => {
  /** @type {any} */ let d1; /** @type {any} */ let gameKey; /** @type {any} */ let leadsKey;
  /** @type {any} */ let hubEnv; /** @type {any} */ let gameEnv; /** @type {any} */ let hub; /** @type {any} */ let before;

  async function setup({ upTo } = {}) {
    gameKey = await makeKey(0);
    leadsKey = await makeKey(1);
    d1 = sqliteD1();
    migrate(d1, {
      upTo,
      before: (f) => {
        if (!f.startsWith("0008")) return;
        // tabs-db as it is in production before this change: one game passkey, untagged.
        const cols = d1.raw.prepare("PRAGMA table_info(credentials)").all().map((c) => c.name);
        assert.ok(!cols.includes("rp_id"));
        d1.raw.prepare("INSERT INTO users (id, handle, role) VALUES (?, 'wmd', 'admin')").run(USER_ID);
        d1.raw.prepare("INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, 0, ?, 1777170423)").run(gameKey.id, USER_ID, gameKey.cose, JSON.stringify(["internal"]));
      },
    });
    if (upTo !== undefined && upTo < 8) {
      d1.raw.prepare("INSERT INTO users (id, handle, role) VALUES (?, 'wmd', 'admin')").run(USER_ID);
      d1.raw.prepare("INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, 0, ?, 1777170423)").run(gameKey.id, USER_ID, gameKey.cose, JSON.stringify(["internal"]));
    }
    before = d1.raw.prepare("SELECT id, user_id, public_key, counter, transports, created_at FROM credentials").all();
    d1.writes.length = 0;

    const store = memoryPasskeyStore();
    await store.savePasskey({ credentialId: leadsKey.id, email: OWNER, publicKeySpki: leadsKey.spki, label: OWNER + " @" + APEX, rpId: APEX });
    const auth = createPasskeyAuth({ passkeyStore: () => store, storeLabel: "test store" });
    // dl-t4bs as wrangler.toml binds it in production: GAME_DB, OWNER_HANDLES = "wmd".
    hubEnv = { OWNER_AUTH_SECRET: SECRET, OWNER_EMAILS: OWNER + ",other-owner@example.com", TEST_OWNER_EMAILS: READER, OWNER_HANDLES: "wmd", GAME_DB: d1.db };
    const site = {
      async fetch(request, env) {
        const url = new URL(request.url);
        if (url.pathname === "/owner/api/auth/login/options") return auth.authLoginOptions(C, url, env);
        if (url.pathname === "/owner/api/auth/login/verify") return auth.authLoginVerify(C, url, request, env, { ownerMount: "/owner" });
        return new Response("hub page", { status: 404 });
      },
    };
    hub = withOwnerSessionProbe(withGamePasskeys(site), { domain: APEX });
    // The game (Pages project t4bs) as its wrangler.toml binds it: DB, OWNER -> dl-t4bs.
    gameEnv = { DB: d1.db, ADMIN_HANDLES: "wmd", OWNER: { fetch: (i, init) => hub.fetch(new Request(i, init), hubEnv) } };
  }

  async function options(origin = ORIGIN) {
    const res = await hub.fetch(new Request(origin + "/owner/api/auth/login/options", { method: "POST", body: "{}" }), hubEnv);
    return res.json();
  }
  async function signIn(key, counter, rpId = APEX) {
    const opt = await options();
    assert.equal(opt.rpId, APEX);
    const body = await assertion(key, opt.challenge, counter, rpId);
    return hub.fetch(new Request(ORIGIN + "/owner/api/auth/login/verify", { method: "POST", body: JSON.stringify(body) }), hubEnv);
  }
  const game = (cookie, method = "GET") => currentUser(new Request(ORIGIN + "/", { method, headers: cookie ? { cookie } : {} }), gameEnv);

  beforeEach(() => setup());

  it("0008 tags the game passkey with t4bs.com and changes nothing else (no data loss)", () => {
    const rows = d1.raw.prepare("SELECT id, user_id, public_key, counter, transports, created_at, rp_id FROM credentials").all();
    assert.equal(rows.length, 1);
    const { rp_id, ...rest } = rows[0];
    assert.equal(rp_id, APEX);
    assert.deepEqual({ ...rest }, { ...before[0] });
  });

  it("both existing passkeys are offered on /owner/login", async () => {
    const opt = await options();
    const ids = opt.allowCredentials.map((c) => c.id);
    assert.ok(ids.includes(gameKey.id), "game key offered");
    assert.ok(ids.includes(leadsKey.id), "dl-leads key offered");
  });

  it("each existing passkey signs in and lands in the game as wmd (admin)", async () => {
    for (const [key, counter] of [[gameKey, 1], [leadsKey, 1]]) {
      const res = await signIn(key, counter);
      assert.equal(res.status, 200, await res.clone().text());
      const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
      assert.match(cookie, /^dl_owner_session=/);
      const me = await game(cookie);
      assert.deepEqual({ ...me }, { id: USER_ID, handle: "wmd", role: "admin" });
    }
    const row = d1.raw.prepare("SELECT counter, rp_id FROM credentials WHERE id = ?").get(gameKey.id);
    assert.deepEqual({ ...row }, { counter: 1, rp_id: APEX });
  });

  it("the shared verifier refuses an assertion made for another rpId", async () => {
    const res = await signIn(gameKey, 2, "private.t4bs.com");
    assert.equal(res.status, 401);
  });

  it("a tagged game key is not offered for another site's rpId", async () => {
    const res = await withGamePasskeys({
      fetch: (r, env) => createPasskeyAuth({ passkeyStore: () => memoryPasskeyStore() }).authLoginOptions({ domain: "pendingbusiness.com" }, new URL(r.url), env),
    }).fetch(new Request("https://private.pendingbusiness.com/owner/api/auth/login/options", { method: "POST" }), hubEnv);
    const opt = await res.json();
    assert.equal(opt.rpId, "pendingbusiness.com");
    assert.ok(!opt.allowCredentials.map((c) => c.id).includes(gameKey.id));
  });

  it("the read-only test owner is not a game user and causes no write", async () => {
    const { buildOwnerSessionCookie } = await import("../../../../libs/basenative/src/auth/webauthn.js");
    const cookie = buildOwnerSessionCookie(await signOwnerSession(READER, SECRET)).split(";")[0];
    d1.writes.length = 0;
    assert.equal(await game(cookie), null);
    assert.equal(await game(cookie, "POST"), null);
    assert.deepEqual(d1.writes, []);
  });

  it("a second owner is not a game user either, and causes no write", async () => {
    const { buildOwnerSessionCookie } = await import("../../../../libs/basenative/src/auth/webauthn.js");
    const cookie = buildOwnerSessionCookie(await signOwnerSession("other-owner@example.com", SECRET)).split(";")[0];
    assert.equal(await game(cookie), null);
    assert.deepEqual(d1.writes, []);
  });

  it("no cookie, a forged cookie, or no hub binding: signed out", async () => {
    assert.equal(await game(null), null);
    assert.equal(await game("dl_owner_session=forged.value"), null);
    const saved = gameEnv.OWNER;
    gameEnv.OWNER = undefined;
    const res = await signIn(gameKey, 3);
    const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
    assert.equal(await game(cookie), null);
    gameEnv.OWNER = saved;
    assert.ok(await game(cookie));
  });

  it("0008 backfills a blank rp_id too, so no game key is left offered to every RP", () => {
    d1.raw.exec("UPDATE credentials SET rp_id = '  '");
    const sql = readFileSync(here("../migrations/0008_credentials_rp_id.sql"), "utf8");
    const backfill = sql.split("\n").filter((l) => /^UPDATE credentials/.test(l));
    assert.equal(backfill.length, 1);
    d1.raw.exec(backfill[0]);
    assert.equal(d1.raw.prepare("SELECT rp_id FROM credentials").get().rp_id, APEX);
  });

  it("rollback: dropping rp_id leaves every key and counter in place", () => {
    d1.raw.exec("ALTER TABLE credentials DROP COLUMN rp_id");
    const rows = d1.raw.prepare("SELECT id, user_id, public_key, counter, transports, created_at FROM credentials").all();
    assert.deepEqual(rows.map((r) => ({ ...r })), before.map((r) => ({ ...r })));
  });

  it("hub before game: before 0008 has run, the game key still signs in (untagged) and its counter is kept", async () => {
    await setup({ upTo: 7 });
    const opt = await options();
    assert.ok(opt.allowCredentials.map((c) => c.id).includes(gameKey.id));
    const res = await signIn(gameKey, 5);
    assert.equal(res.status, 200);
    assert.equal(d1.raw.prepare("SELECT counter FROM credentials WHERE id = ?").get(gameKey.id).counter, 5);
  });
});
