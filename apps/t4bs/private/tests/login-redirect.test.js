/* t4bs/T7: the game's old sign-in path moves to the shared login for good. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { onRequest } from "../functions/_middleware.js";

const run = (path, method = "GET") => onRequest({
  request: new Request("https://private.t4bs.com" + path, { method }),
  next: async () => new Response("static"),
  env: {},
});

describe("/login (retired game sign-in)", () => {
  it("301s to /owner/login, keeping a same-origin next", async () => {
    for (const [path, loc] of [
      ["/login", "/owner/login?next=%2F"],
      ["/login/", "/owner/login?next=%2F"],
      ["/login?next=/moderate", "/owner/login?next=%2Fmoderate"],
      ["/login?next=https://evil.example/", "/owner/login?next=%2F"],
    ]) {
      const res = await run(path);
      assert.equal(res.status, 301, path);
      assert.equal(res.headers.get("location"), loc, path);
    }
    assert.equal((await run("/login", "HEAD")).status, 301);
  });
  it("the game's own passkey endpoints and modal are gone", () => {
    for (const f of ["api/auth/login-options.js", "api/auth/login-verify.js", "api/auth/register-options.js", "api/auth/register-verify.js", "api/auth/logout.js"]) {
      assert.equal(existsSync(new URL("../functions/" + f, import.meta.url)), false, f);
    }
    assert.equal(existsSync(new URL("../src/components/auth-modal.js", import.meta.url)), false);
  });
});
