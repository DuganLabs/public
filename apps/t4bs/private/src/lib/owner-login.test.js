import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ownerLoginHref, safeNext, signIn, signOut, OWNER_LOGOUT } from "./owner-login.js";

describe("owner-login (the game's one sign-in is /owner/login)", () => {
  it("links to the shared login with an encoded same-origin next", () => {
    assert.equal(ownerLoginHref("/moderate"), "/owner/login?next=%2Fmoderate");
    assert.equal(ownerLoginHref("https://evil.example/"), "/owner/login?next=%2F");
    assert.equal(safeNext("//evil.example"), "/");
  });
  it("signIn() goes there from where the player is; signOut() goes to the hub logout", () => {
    const assigned = [];
    globalThis.window = { location: { pathname: "/admin", search: "?tab=mods", assign: (u) => assigned.push(u) } };
    try {
      signIn();
      signIn("/submit");
      signOut();
    } finally {
      delete globalThis.window;
    }
    assert.deepEqual(assigned, ["/owner/login?next=%2Fadmin%3Ftab%3Dmods", "/owner/login?next=%2Fsubmit", OWNER_LOGOUT]);
    assert.equal(OWNER_LOGOUT, "/owner/logout");
  });
});
