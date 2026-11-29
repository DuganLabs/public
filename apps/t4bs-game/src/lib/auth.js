/* Browser-side passkey helpers + a dev-mode fallback when WebAuthn isn't available. */

import {
  isPasskeySupported,
  loginPasskey as baseLoginPasskey,
  me,
} from "@basenative/auth-webauthn/client";
import { api } from "./api.js";

export { isPasskeySupported };

export async function registerPasskey(handle, { setupToken, email } = {}) {
  const paths = {
    registerOptions: "/api/auth/register-options",
    registerVerify: "/api/auth/register-verify",
    me: "/api/auth/me",
  };
  // The shared client only posts `{ handle }`. Registration is now
  // owner-gated, so this wrapper forwards the setup token and email
  // on both options and verify (same fields coming-soon uses).
  const { startRegistration } = await import("@simplewebauthn/browser");
  const options = await postAuthJson(paths.registerOptions, {
    handle,
    setupToken,
    email,
  });
  const attestation = await startRegistration({ optionsJSON: options });
  await postAuthJson(paths.registerVerify, {
    handle,
    setupToken,
    email,
    attestation,
  });
  return await me({ paths: { me: paths.me } });
}

async function postAuthJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const err = new Error(data?.error || `request-failed-${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function loginPasskey(handle) {
  return await baseLoginPasskey(handle, {
    paths: {
      loginOptions: "/api/auth/login-options",
      loginVerify: "/api/auth/login-verify",
      me: "/api/auth/me",
    },
  });
}

/* Dev-only: skip WebAuthn entirely and just set a session cookie. The mock
   API exposes /auth/dev-login; the production endpoint does not. */
export async function devLogin(handle) {
  await api.devLogin(handle);
  return await me({
    paths: { me: "/api/auth/me" },
  });
}
