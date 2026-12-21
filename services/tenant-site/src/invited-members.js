// Invited members on the shared /owner login (card pendingbusiness/T659804).
//
// PendingBusiness keeps its membership list in its own D1 (members table). The hub
// asks the app over the APP service binding whether an email is an active member:
// POST https://app.internal/internal/invited-member { email } -> { member }.
// Used only by this site, for the shared login (siteOptions.invitedMember) and the
// owner-session probe. No binding, a non-OK answer or an error means "not a member".
export async function invitedMember(env, email) {
  if (!env?.APP || typeof env.APP.fetch !== 'function') return false;
  const e = String(email ?? '').trim().toLowerCase();
  if (!e) return false;
  try {
    const r = await env.APP.fetch('https://app.internal/internal/invited-member', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: e }),
    });
    if (!r.ok) return false;
    const body = await r.json().catch(() => null);
    return body?.member === true;
  } catch {
    return false;
  }
}
