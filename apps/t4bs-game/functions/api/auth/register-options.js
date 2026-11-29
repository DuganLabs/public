import { json, error, readJson } from "../../_shared/util.js";
import { adapter } from "../../_shared/webauthn.js";
import { authorizeRegistration } from "../../_shared/register-gate.js";

export const onRequestPost = async ({ request, env }) => {
  const body = await readJson(request);
  // Authorize before getRegistrationOptions: that helper creates a users
  // row for a new handle, so an anonymous probe must not reach it.
  const gate = await authorizeRegistration({
    request,
    env,
    handle: body.handle,
    email: body.email,
    setupToken: body.setupToken,
  });
  if (!gate.ok) return error(gate.error, gate.status ?? 403);

  const auth = adapter(env);
  const result = await auth.getRegistrationOptions(body.handle);

  if (result.error) return error(result.error, result.status ?? 400);
  return json(result.options);
};
