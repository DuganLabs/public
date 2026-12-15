import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  OWNER_HANDLE,
  allowedOwnerEmails,
  authorizeRegistration,
  isOwnerHandle,
  timingSafeEqual,
} from "./register-gate.js";

const env = {
  OWNER_SETUP_TOKEN: "test-setup-token-value",
  OWNER_EMAILS: "owner@example.com, warren@greenput.com",
};

describe("register-gate helpers", () => {
  it("treats only wmd as the owner handle (case-insensitive)", () => {
    assert.equal(OWNER_HANDLE, "wmd");
    assert.equal(isOwnerHandle("wmd"), true);
    assert.equal(isOwnerHandle("WMD"), true);
    assert.equal(isOwnerHandle("  wmd  "), true);
    assert.equal(isOwnerHandle("warren"), false);
    assert.equal(isOwnerHandle("zzprobe-noexist"), false);
    assert.equal(isOwnerHandle(""), false);
  });

  it("parses OWNER_EMAILS", () => {
    assert.deepEqual(allowedOwnerEmails(env), ["owner@example.com", "warren@greenput.com"]);
    assert.deepEqual(allowedOwnerEmails({}), []);
  });

  it("compares setup tokens in a length-independent digest", async () => {
    assert.equal(await timingSafeEqual("abc", "abc"), true);
    assert.equal(await timingSafeEqual("abc", "abd"), false);
    assert.equal(await timingSafeEqual("abc", "ab"), false);
  });
});

describe("authorizeRegistration", () => {
  it("refuses a random handle with no token and does not need a session", async () => {
    const r = await authorizeRegistration({
      env,
      handle: "zzprobe-noexist",
      sessionUser: null,
    });
    assert.deepEqual(r, { ok: false, error: "signup-forbidden", status: 403 });
  });

  it("refuses wmd with no token and no session", async () => {
    const r = await authorizeRegistration({
      env,
      handle: "wmd",
      sessionUser: null,
    });
    assert.equal(r.ok, false);
    assert.equal(r.error, "signup-forbidden");
  });

  it("refuses a valid token for a non-owner handle", async () => {
    const r = await authorizeRegistration({
      env,
      handle: "someone-else",
      email: "warren@greenput.com",
      setupToken: env.OWNER_SETUP_TOKEN,
      sessionUser: null,
    });
    assert.equal(r.ok, false);
  });

  it("refuses a wrong setup token for wmd", async () => {
    const r = await authorizeRegistration({
      env,
      handle: "wmd",
      email: "warren@greenput.com",
      setupToken: "nope",
      sessionUser: null,
    });
    assert.equal(r.ok, false);
  });

  it("allows wmd with a valid setup token and allowlisted email", async () => {
    const r = await authorizeRegistration({
      env,
      handle: "WMD",
      email: "warren@greenput.com",
      setupToken: env.OWNER_SETUP_TOKEN,
      sessionUser: null,
    });
    assert.deepEqual(r, { ok: true, handle: "wmd" });
  });

  it("refuses a valid token when OWNER_EMAILS is set but email is missing or unknown", async () => {
    const missing = await authorizeRegistration({
      env,
      handle: "wmd",
      setupToken: env.OWNER_SETUP_TOKEN,
      sessionUser: null,
    });
    const unknown = await authorizeRegistration({
      env,
      handle: "wmd",
      email: "stranger@example.com",
      setupToken: env.OWNER_SETUP_TOKEN,
      sessionUser: null,
    });
    assert.equal(missing.ok, false);
    assert.equal(unknown.ok, false);
  });

  it("allows wmd with a valid token when OWNER_EMAILS is not configured", async () => {
    const r = await authorizeRegistration({
      env: { OWNER_SETUP_TOKEN: "tok" },
      handle: "wmd",
      setupToken: "tok",
      sessionUser: null,
    });
    assert.equal(r.ok, true);
  });

  it("allows an existing wmd session to register another passkey without a token", async () => {
    const r = await authorizeRegistration({
      env,
      handle: "wmd",
      sessionUser: { id: "24195752-2324-4168-83ad-abfa4522aef7", handle: "wmd" },
    });
    assert.equal(r.ok, true);
  });

  it("does not treat a non-owner session as authorization", async () => {
    const r = await authorizeRegistration({
      env,
      handle: "wmd",
      sessionUser: { id: "other", handle: "alice" },
    });
    assert.equal(r.ok, false);
  });

  it("fails closed when OWNER_SETUP_TOKEN is unset and there is no session", async () => {
    const r = await authorizeRegistration({
      env: { OWNER_EMAILS: "warren@greenput.com" },
      handle: "wmd",
      email: "warren@greenput.com",
      setupToken: "anything",
      sessionUser: null,
    });
    assert.equal(r.ok, false);
  });
});
