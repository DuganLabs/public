import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { probeOwner, gameUserFor, safeNext, ownerLoginUrl, OWNER_PROBE_URL } from "./owner-session.js";

function hub(reply, seen = []) {
  return { fetch: async (url, init) => { seen.push({ url, headers: new Headers(init?.headers) }); return reply; } };
}
const host = "https://private.t4bs.com";
const req = (cookie, method = "GET") => new Request(host + "/moderate", { method, headers: cookie ? { cookie, origin: host } : {} });

function fakeDb(rows = []) {
  const writes = [];
  return {
    writes,
    prepare(sql) {
      const s = { args: [], bind(...a) { s.args = a; return s; },
        async first() { return rows.find((r) => r.handle === s.args[0]) ?? null; },
        async run() { writes.push(sql); if (/^INSERT/.test(sql)) rows.push({ id: s.args[0], handle: s.args[1], role: "user" }); return {}; } };
      return s;
    },
  };
}

describe("probeOwner()", () => {
  it("asks the hub over the OWNER binding with the cookie and the original method", async () => {
    const seen = [];
    const env = { OWNER: hub(Response.json({ ok: true, email: "Owner@Example.com", role: "owner", primary: true }), seen) };
    const who = await probeOwner(req("a=1; dl_owner_session=tok", "POST"), env);
    assert.deepEqual(who, { email: "owner@example.com", role: "owner", primary: true });
    assert.equal(seen[0].url, OWNER_PROBE_URL);
    assert.equal(seen[0].headers.get("x-owner-method"), "POST");
    assert.equal(seen[0].headers.get("cookie"), "dl_owner_session=tok");
  });
  it("never probes for another origin, ambiguous identity or untrusted writes", async () => {
    const seen = [];
    const env = { OWNER: hub(Response.json({ ok: true, email: "owner@example.com", role: "owner", primary: true }), seen) };
    const cookie = "dl_owner_session=tok";
    for (const origin of ["https://play.t4bs.com", "https://admin.t4bs.com", "https://preview.example.com",
      "http://private.t4bs.com", "http://localhost:8788", host + ":8443", host + "."]) {
      assert.equal(await probeOwner(new Request(origin + "/admin", { headers: { cookie } }), env), null);
    }
    for (const value of ["dl_owner_session=", cookie + "; " + cookie, cookie + "; dl_owner_session="]) {
      assert.equal(await probeOwner(req(value), env), null);
    }
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      for (const origin of [null, "null", "https://admin.t4bs.com", host + ":8443"]) {
        const headers = origin ? { cookie, origin } : { cookie };
        assert.equal(await probeOwner(new Request(host + "/api/admin/puzzles", { method, headers }), env), null);
      }
    }
    assert.equal(seen.length, 0);
  });
  it("never calls the hub without a dl_owner_session cookie", async () => {
    const seen = [];
    assert.equal(await probeOwner(req("t4bs_pid=x"), { OWNER: hub(Response.json({ ok: true }), seen) }), null);
    assert.equal(seen.length, 0);
  });
  it("fails closed: refused, not JSON, a throwing or missing binding", async () => {
    const c = "dl_owner_session=tok";
    assert.equal(await probeOwner(req(c), { OWNER: hub(Response.json({ ok: false, deny: "bad-token" }, { status: 401 })) }), null);
    assert.equal(await probeOwner(req(c), { OWNER: hub(new Response("<html>not deployed</html>", { status: 200 })) }), null);
    assert.equal(await probeOwner(req(c), { OWNER: { fetch: async () => { throw new Error("down"); } } }), null);
    assert.equal(await probeOwner(req(c), {}), null);
  });
  it("reads a reader as a reader", async () => {
    const who = await probeOwner(req("dl_owner_session=t"), { OWNER: hub(Response.json({ ok: true, email: "r@example.com", role: "reader", primary: false })) });
    assert.equal(who.role, "reader");
  });
});

describe("gameUserFor()", () => {
  const env = (db) => ({ DB: db, ADMIN_HANDLES: "wmd, other" });
  it("maps the primary owner to the wmd row without writing when it is already admin", async () => {
    const db = fakeDb([{ id: "u1", handle: "wmd", role: "admin" }]);
    assert.deepEqual(await gameUserFor({ email: "o@x", role: "owner", primary: true }, env(db)), { id: "u1", handle: "wmd", role: "admin" });
    assert.deepEqual(db.writes, []);
  });
  it("creates the owner row only when it is missing, and seeds admin", async () => {
    const db = fakeDb([]);
    const u = await gameUserFor({ email: "o@x", role: "owner", primary: true }, env(db));
    assert.equal(u.handle, "wmd");
    assert.equal(u.role, "admin");
    assert.equal(db.writes.length, 2);
  });
  it("readers, other owners and nobody are not game users and never write", async () => {
    const db = fakeDb([]);
    assert.equal(await gameUserFor({ email: "r@x", role: "reader", primary: true }, env(db)), null);
    assert.equal(await gameUserFor({ email: "o2@x", role: "owner", primary: false }, env(db)), null);
    assert.equal(await gameUserFor({ email: "o2@x", role: "owner", primary: "false" }, env(db)), null);
    assert.equal(await gameUserFor(null, env(db)), null);
    assert.deepEqual(db.writes, []);
  });
});

describe("safeNext() / ownerLoginUrl()", () => {
  it("keeps a same-origin path and drops anything else", () => {
    assert.equal(safeNext("/moderate?x=1"), "/moderate?x=1");
    for (const bad of ["", null, "https://evil.example", "//evil.example", "/\\evil", "/%2fevil", "/login", "/login?next=/x",
      "/\t/other.example", "/owner/login", "/login#target", "/game/../owner/login?next=/x"]) assert.equal(safeNext(bad), "/", String(bad));
  });
  it("builds the shared login URL with an encoded next", () => {
    assert.equal(ownerLoginUrl("/submit"), "/owner/login?next=%2Fsubmit");
    assert.equal(ownerLoginUrl(null), "/owner/login?next=%2F");
  });
});

describe("fail closed", () => {
  it("an unknown or missing role from the hub is signed out", async () => {
    const c = "dl_owner_session=t";
    assert.equal(await probeOwner(req(c), { OWNER: hub(Response.json({ ok: true, email: " ", role: "owner", primary: true })) }), null);
    for (const role of ["admin", "viewer", "", undefined, 1]) {
      const who = await probeOwner(req(c), { OWNER: hub(Response.json({ ok: true, email: "o@example.com", role, primary: true })) });
      assert.equal(who, null, String(role));
    }
    const owner = await probeOwner(req(c), { OWNER: hub(Response.json({ ok: true, email: "o@example.com", role: "owner", primary: true })) });
    assert.equal(owner.role, "owner");
  });
  it("a database error after the probe reads as signed out, not a 500", async () => {
    const { ownerUser } = await import("./owner-session.js");
    const env = {
      ADMIN_HANDLES: "wmd",
      OWNER: hub(Response.json({ ok: true, email: "o@example.com", role: "owner", primary: true })),
      DB: { prepare() { throw new Error("D1_ERROR: database unavailable"); } },
    };
    assert.equal(await ownerUser(req("dl_owner_session=t"), env), null);
  });
});
