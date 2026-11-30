/* Passkey relying-party config guard (regression for PR #62).

   PR #62 moved the game to https://private.t4bs.com and also changed
   RP_ID from "t4bs.com" to "private.t4bs.com". A passkey is bound to the
   rpId it was registered under, so that silently orphaned every existing
   t4bs.com passkey (the owner's included): login-options advertised
   rpId "private.t4bs.com" and the browser had no credential for it.

   Rules asserted here:
   - RP_ORIGIN is https and its host equals RP_ID or is a subdomain of it
     (WebAuthn's registrable-suffix rule; otherwise every ceremony fails).
   - RP_ID stays "t4bs.com" so passkeys created before the move keep working.
   - PUBLIC_ORIGIN matches RP_ORIGIN (share cards link to the real host). */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const toml = readFileSync(join(import.meta.dirname, "..", "wrangler.toml"), "utf8");
const vars = Object.fromEntries(
  [...toml.matchAll(/^\s*([A-Z_]+)\s*=\s*"([^"]*)"/gm)].map((m) => [m[1], m[2]]),
);

test("RP_ORIGIN host is RP_ID or a subdomain of it", () => {
  const origin = new URL(vars.RP_ORIGIN);
  assert.equal(origin.protocol, "https:");
  const host = origin.hostname;
  assert.ok(
    host === vars.RP_ID || host.endsWith(`.${vars.RP_ID}`),
    `RP_ORIGIN host ${host} is not within RP_ID ${vars.RP_ID}`,
  );
});

test("RP_ID stays the apex t4bs.com so existing passkeys keep working", () => {
  assert.equal(vars.RP_ID, "t4bs.com");
});

test("PUBLIC_ORIGIN matches RP_ORIGIN", () => {
  assert.equal(vars.PUBLIC_ORIGIN, vars.RP_ORIGIN);
});
