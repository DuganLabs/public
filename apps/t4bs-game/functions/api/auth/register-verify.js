import { json, error, readJson, seedAdminRole } from "../../_shared/util.js";
import { adapter } from "../../_shared/webauthn.js";
import { d1Users } from "../../_shared/d1.js";
import { authorizeRegistration } from "../../_shared/register-gate.js";

export const onRequestPost = async ({ request, env }) => {
  const body = await readJson(request);
  // Re-check the gate so a leftover register challenge cannot be completed
  // anonymously. The handle is required here even though verifyRegistration
  // reads the user id off the challenge — without it, anyone holding a
  // challenge could finish enrollment.
  const gate = await authorizeRegistration({
    request,
    env,
    handle: body.handle,
    email: body.email,
    setupToken: body.setupToken,
  });
  if (!gate.ok) return error(gate.error, gate.status ?? 403);

  const auth = adapter(env);
  const result = await auth.verifyRegistration(body.attestation);

  if (result.error) return error(result.error, result.status ?? 400);

  // Seed admin role for handles in ADMIN_HANDLES on fresh registration too —
  // login-verify.js already does this on login, but a handle in
  // ADMIN_HANDLES that registers for the first time got stuck at role
  // 'user' (no MOD/ADM header, /moderate forbidden) until a subsequent
  // sign-out/sign-in round-trip.
  const u = await d1Users(env.DB).getById(result.userId);
  await seedAdminRole(env, u);

  return json({ ok: true }, 200, {
    "Set-Cookie": auth.cookie.set(result.token),
  });
};
