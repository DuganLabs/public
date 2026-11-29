import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "./register-options.js";

function post(body) {
  return new Request("https://private.t4bs.com/api/auth/register-options", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/auth/register-options", () => {
  it("refuses an anonymous register-options call and never touches D1", async () => {
    let dbHits = 0;
    const env = {
      OWNER_SETUP_TOKEN: "test-setup-token-value",
      OWNER_EMAILS: "warren@greenput.com",
      RP_NAME: "TABS",
      RP_ID: "t4bs.com",
      RP_ORIGIN: "https://private.t4bs.com",
      DB: {
        prepare() {
          dbHits += 1;
          throw new Error("D1 must not be queried before authorization");
        },
      },
    };
    const res = await onRequestPost({
      request: post({ handle: "zzprobe-noexist" }),
      env,
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.error, "signup-forbidden");
    assert.equal(dbHits, 0);
  });

  it("refuses handle wmd without a setup token or session and never touches D1", async () => {
    let dbHits = 0;
    const env = {
      OWNER_SETUP_TOKEN: "test-setup-token-value",
      OWNER_EMAILS: "warren@greenput.com",
      RP_ID: "t4bs.com",
      RP_ORIGIN: "https://private.t4bs.com",
      DB: {
        prepare() {
          dbHits += 1;
          throw new Error("D1 must not be queried before authorization");
        },
      },
    };
    const res = await onRequestPost({
      request: post({ handle: "wmd" }),
      env,
    });
    assert.equal(res.status, 403);
    assert.equal(dbHits, 0);
  });
});
