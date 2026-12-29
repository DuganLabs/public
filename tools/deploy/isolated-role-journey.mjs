const issuer = 'https://account.greenput.com';
const account = 'https://account.t4bs.com';
const play = 'https://play.t4bs.com';
const household = 'https://app.theduganhouse.com';
const treasury = 'https://app.pendingbusiness.com';
const memberships = '/membership';
const identity = '/api/auth/me';
const moderation = '/api/moderate/pending';
const admin = '/api/admin/catalogue';

function requireCheck(condition, step) {
  if (!condition) throw new Error('Synthetic role check failed: ' + step);
}

async function probe(service, origin, path, status, { cookie, body, from = origin } = {}) {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  if (body !== undefined) headers.set('origin', from);
  if (body !== undefined && !(body instanceof URLSearchParams)) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(body);
  }
  const response = await service.fetch(new Request(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    redirect: 'manual',
    headers,
    body,
  }));
  requireCheck(response.status === status, path + ' returned ' + response.status);
  return response;
}

function hostCookie(response, location) {
  requireCheck(response.headers.get('location') === location, 'relative claim redirect');
  const cookies = response.headers.getSetCookie();
  requireCheck(cookies.length === 1, 'one claim cookie');
  const [cookie, ...attributes] = cookies[0].split(/;\s*/);
  const scope = attributes.map(attribute => attribute.toLowerCase());
  requireCheck(/^__Host-gp-tenant=[\w.-]+$/.test(cookie) &&
    ['secure', 'httponly', 'path=/', 'samesite=lax'].every(attribute => scope.includes(attribute)) &&
    !scope.some(attribute => attribute.startsWith('domain=')), 'host-local claim cookie');
  return cookie;
}

function syntheticAccount(user) {
  return /^role-proof-[a-z0-9-]+@example\.com$/.test(user?.email)
    && /^gp_portal=[a-f0-9-]{36}$/.test(user?.cookie);
}

async function enroll(tenant, manager, member) {
  const prefix = '/api/registration/t4bs/';
  const review = await probe(tenant, issuer, prefix + 'review', 200, {
    cookie: manager.cookie, body: { emails: [member.email] },
  });
  const { result } = await review.json();
  const id = result?.[0]?.id;
  requireCheck(typeof id === 'string' && result.length === 1, 'one reviewed invitation');
  const approved = await probe(tenant, issuer, prefix + 'approve', 200, {
    cookie: manager.cookie, body: { id, email: member.email },
  });
  const token = (await approved.json()).result?.token;
  requireCheck(typeof token === 'string' && token.length > 0, 'synthetic invitation proof');
  await probe(tenant, issuer, prefix + 'accept', 200, { cookie: member.cookie, body: { token } });
  return id;
}

async function claim(tenant, service, member, origin, destination) {
  const response = await probe(tenant, issuer, '/api/session/authorize', 200, {
    cookie: member.cookie, body: { hostname: new URL(origin).hostname },
  });
  const { proof } = await response.json();
  requireCheck(typeof proof === 'string' && proof.length > 0, 'host claim proof');
  return hostCookie(await probe(service, origin, '/api/session/claim', 303, {
    body: new URLSearchParams({ proof }), from: issuer,
  }), destination);
}

// The fixture supplier uses existing shared identity primitives and a
// stage-only owner session. The journey sees only the two isolated service
// bindings and returns route outcomes without subject IDs or credentials.
export async function verifyIsolatedRoleJourney({ tenant, game, fixture }) {
  const { manager, first, peer, ownerCookie } = fixture;
  requireCheck([manager, first, peer].every(syntheticAccount)
    && new Set([manager, first, peer].map(user => user.email)).size === 3
    && new Set([manager, first, peer].map(user => user.cookie)).size === 3
    && /^dl_owner_session=[\w.-]+$/.test(ownerCookie), 'isolated fixture identities');

  await probe(tenant, account, memberships, 403);
  await probe(game, play, identity, 403);
  const invitation = await enroll(tenant, manager, first);
  await enroll(tenant, manager, peer);
  const firstAccount = await claim(tenant, tenant, first, account, memberships);
  const firstPlay = await claim(tenant, game, first, play, '/');
  const peerAccount = await claim(tenant, tenant, peer, account, memberships);
  const peerPlay = await claim(tenant, game, peer, play, '/');
  requireCheck(new Set([firstAccount, firstPlay, peerAccount, peerPlay]).size === 4, 'separate host sessions');

  const current = await probe(game, play, identity, 200, { cookie: firstPlay });
  const { user } = await current.json();
  requireCheck(user?.role === 'user' && user.isAdmin === false && user.isModerator === false, 'player policy');
  await probe(tenant, account, memberships, 200, { cookie: firstAccount });
  await probe(tenant, account, memberships, 403, { cookie: firstPlay });
  await probe(game, play, identity, 403, { cookie: firstAccount });
  for (const path of [moderation, admin]) {
    await probe(game, play, path, 403, { cookie: firstPlay });
    await probe(game, play, path, 200, { cookie: ownerCookie });
  }
  await probe(tenant, household, '/projects', 200, { cookie: ownerCookie });
  await probe(tenant, household, '/api/projects', 401, { cookie: firstAccount });
  const forwarded = await probe(tenant, treasury, '/api/health', 200, { cookie: ownerCookie });
  requireCheck((await forwarded.json()).isolatedTreasuryBinding === true, 'owner-only treasury binding');
  await probe(tenant, treasury, '/api/health', 401, { cookie: firstAccount });
  await probe(tenant, treasury, '/api/plaid/status', 403, { cookie: ownerCookie });

  const review = await probe(tenant, issuer, '/api/registration/t4bs/review-player', 200, {
    cookie: manager.cookie, body: { email: first.email },
  });
  const { result } = await review.json();
  requireCheck(result?.id === invitation && typeof result.confirmation === 'string', 'reviewed revocation scope');
  await probe(tenant, issuer, '/api/registration/t4bs/end-player', 200, {
    cookie: manager.cookie, body: { id: invitation, confirmation: result.confirmation },
  });
  await probe(tenant, account, memberships, 403, { cookie: firstAccount });
  await probe(game, play, identity, 403, { cookie: firstPlay });
  await probe(game, play, moderation, 403, { cookie: firstPlay });
  await probe(tenant, account, memberships, 200, { cookie: peerAccount });
  await probe(game, play, identity, 200, { cookie: peerPlay });

  return { shared: ['anonymous denial', 'host-local handoff', 'reviewed membership revocation'],
    t4bs: ['player scope', 'moderation and admin isolation', 'revocation on account and play', 'peer session continuity'],
    household: ['primary-owner projects', 'game player denied'],
    pendingBusiness: ['primary-owner synthetic handoff', 'game player denied', 'provider route denied'] };
}
