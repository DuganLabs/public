/**
 * What is left of the app's own auth endpoints after brief F5: sign-in is the
 * shared /owner passkey login (../auth/owner-session.ts). The app's passkey
 * ceremony (register-options/verify, login-options/verify) is retired; those
 * paths now 404 like any other unknown /api route.
 *
 *   GET  /api/auth/me      who is signed in, onboarding state, profile
 *   POST /api/auth/logout  clears the retired cookie; the client then goes to /owner/logout
 */
import type { Env } from '../env.js';
import { sessionUser } from '../auth/session.js';
import { OWNER_LOGOUT_PATH, clearRetiredCookie } from '../auth/owner-session.js';

// /me tells the frontend who is signed in, whether to send them to /welcome
// (placeholder email), and the profile the dashboard header shows.
// enrolmentOpen stays in the shape for old clients and is always false:
// passkeys are added on the shared /owner/owner-setup page now.
export const getMe = async (request: Request, env: Env): Promise<Response> => {
  const user = await sessionUser(request, env);
  if (!user) {
    return Response.json({
      user: null,
      onboardingRequired: false,
      profile: null,
      enrolmentOpen: false,
    });
  }
  const row = await env.DB.prepare(
    'SELECT email, display_name, filing_status, state FROM users WHERE id = ?',
  )
    .bind(user.id)
    .first<{
      email: string | null;
      display_name: string | null;
      filing_status: string | null;
      state: string | null;
    }>();
  const onboardingRequired = !row || !row.email || row.email.endsWith('@placeholder.invalid');
  const profile = row
    ? { displayName: row.display_name, filingStatus: row.filing_status, state: row.state }
    : null;
  return Response.json({
    user: {
      id: String(user.id),
      handle: user.handle,
      role: user.role,
      isAdmin: user.role === 'admin',
    },
    onboardingRequired,
    profile,
    enrolmentOpen: false,
  });
};

export const postLogout = async (): Promise<Response> =>
  new Response(JSON.stringify({ ok: true, redirect: OWNER_LOGOUT_PATH }), {
    status: 200,
    headers: clearRetiredCookie(
      new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }),
    ),
  });
