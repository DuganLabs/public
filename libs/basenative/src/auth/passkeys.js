// Owner passkey login (WebAuthn ES256) for every BaseNative site: login and
// registration options/verify, owner-session cookies, and which passkeys a site
// offers. Storage is the host's: createPasskeyAuth takes a PasskeyStore factory
// (../auth-store.js contract) and never knows what backs it. Moved from
// libs/coming-soon/src/site.js in ADR 0008 P3; behavior unchanged.
import { coseToSpki, b64urlEncode as coseB64url } from './cose.js';
import { allowedOwners, readerOwners, requireOwner } from './access.js';
import {
  b64urlEncode,
  buildOwnerSessionCookie,
  randomChallenge,
  passkeySubject,
  signOwnerSession,
  timingSafeEqual,
  verifyWebAuthnAssertion,
  verifyWebAuthnRegistration,
} from './webauthn.js';
import { json } from '../headers.js';

export const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Where to send an owner right after sign-in: the proxied site on private.<domain>, the hub elsewhere. */
export const landingPath = (url, env = {}, options = {}) => {
  if (options.ownerMount) return String(options.ownerMount).replace(/\/+$/, '') || '/owner';
  return url.hostname.startsWith('private.') || url.hostname === env.PRIVATE_HOST || LOCAL_HOSTS.has(url.hostname) ? '/' : '/app/';
};

/** WebAuthn rpId is the site's registrable domain so apex, www, and app hosts share credentials. */
export function relyingPartyId(c, url) {
  const host = url.hostname;
  const domain = c?.domain;
  if (domain && (host === domain || host.endsWith('.' + domain))) return domain;
  return host;
}

/**
 * The passkey HTTP handlers bound to a host's storage. passkeyStore(env) returns
 * a PasskeyStore (or null when the deployment has none); storeLabel names it in
 * the "not configured" message (names only, never values).
 */
export function createPasskeyAuth({ passkeyStore = () => null, storeLabel = 'passkey store' } = {}) {
  // Names (never values) of the Worker config passkey auth needs but this deployment lacks.
  // Secrets come from Doppler duganlabs/repository via tools/deploy/deploy.sh.
  function missingAuthConfig(env, { needOwners = true } = {}) {
    const missing = [];
    if (!passkeyStore(env)) missing.push(storeLabel);
    if (!env.OWNER_AUTH_SECRET) missing.push('OWNER_AUTH_SECRET');
    if (needOwners && allowedOwners(env).length === 0) missing.push('OWNER_EMAILS');
    return missing;
  }

  function ownerHandles(env) {
    return String(env.OWNER_HANDLES ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  function sessionEmailFor(match, env) {
    const owners = allowedOwners(env);
    const email = String(match?.email ?? '').trim().toLowerCase();
    if (email && (owners.includes(email) || readerOwners(env).includes(email))) return email;
    const handle = String(match?.handle ?? '').trim().toLowerCase();
    if (handle && ownerHandles(env).includes(handle) && owners[0]) return owners[0];
    return '';
  }

  // Invited members (pendingbusiness/T659804): a site may opt in with
  // options.invitedMember(env, email) -> truthy when that email is an active invited
  // member. Only a passkey that carries its own email qualifies; the OWNER_HANDLES
  // fallback above is owner-only, so a member key can never sign in as the owner.
  // Without the option nothing changes. Any lookup error fails closed.
  async function invitedMemberEmail(match, env, options) {
    const lookup = options?.invitedMember ?? env?.invitedMember;
    if (typeof lookup !== 'function') return '';
    const email = String(match?.email ?? '').trim().toLowerCase();
    if (!email) return '';
    try {
      return (await lookup(env, email)) ? email : '';
    } catch {
      return '';
    }
  }

  function spkiOf(passkey) {
    const raw = passkey.public_key_spki || passkey.public_key;
    if (!raw) return '';
    try {
      return coseB64url(coseToSpki(raw));
    } catch {
      return '';
    }
  }

  async function fetchAppPasskeys(env) {
    if (!env.APP?.fetch) return [];
    try {
      const r = await env.APP.fetch('https://app.internal/internal/owner-passkeys');
      if (!r.ok) return [];
      const body = await r.json().catch(() => ({}));
      return (body.passkeys ?? []).flatMap((p) => {
        const public_key_spki = spkiOf(p);
        const credential_id = p.credential_id || p.id;
        if (!public_key_spki || !credential_id) return [];
        return [{
          credential_id,
          email: p.email ?? '',
          handle: p.handle ?? '',
          public_key_spki,
          alg: p.alg ?? -7,
          counter: Number(p.counter ?? 0),
          rp_id: String(p.rp_id ?? '').trim().toLowerCase(),
          source: 'app',
        }];
      });
    } catch {
      return [];
    }
  }

  async function listOwnerPasskeys(env) {
    const fromLeads = [];
    const store = passkeyStore(env);
    if (store) {
      try {
        for (const p of await store.listPasskeys()) {
          fromLeads.push({
            credential_id: p.credential_id,
            email: p.email ?? '',
            handle: p.handle ?? '',
            label: p.label ?? '',
            rp_id: p.rp_id ?? '',
            public_key_spki: p.public_key_spki,
            alg: p.alg ?? -7,
            counter: Number(p.counter ?? 0),
            source: 'leads',
          });
        }
      } catch { /* soft-fail; APP store may still have the key */ }
    }
    const fromApp = await fetchAppPasskeys(env);
    const seen = new Set(fromLeads.map((p) => p.credential_id));
    return fromLeads.concat(fromApp.filter((p) => !seen.has(p.credential_id)));
  }

  // owner_passkeys is shared by every site. rp_id is the WebAuthn rpId a passkey
  // was registered under or first succeeded on (lazy tag). Untagged rows (no rp_id)
  // are still offered at login so an existing key cannot lock the owner out.
  const passkeyRp = (p) => {
    const col = String(p.rp_id ?? '').trim().toLowerCase();
    if (col) return col;
    return /@([a-z0-9.-]+)$/i.exec(String(p.label ?? ''))?.[1]?.toLowerCase() ?? null;
  };
  // APP-store keys (an app's own credentials table, e.g. PendingBusiness migration 0007) follow the same rule.
  const passkeyFitsRp = (p, rpId) => {
    const rp = passkeyRp(p);
    return rp === null || rp === rpId;
  };

  /** Hide "Set up a passkey" only when a passkey is tagged for this rpId (or an APP-store key exists for this site). Untagged keys stay offered at login until one succeeds and is tagged. */
  async function hasEnrolledPasskey(c, url, env) {
    try {
      const rpId = relyingPartyId(c, url);
      const list = await listOwnerPasskeys(env);
      return list.some((p) => {
        if (p.source === 'app') return true;
        return String(p.rp_id ?? '').trim().toLowerCase() === rpId;
      });
    } catch {
      return false;
    }
  }

  async function bumpPasskeyCounter(env, match, counter, rpId) {
    if (match.source === 'app' && env.APP?.fetch) {
      try {
        await env.APP.fetch('https://app.internal/internal/owner-passkeys/counter', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ credentialId: match.credential_id, counter, rpId }),
        });
      } catch { /* verification already succeeded */ }
      return;
    }
    const store = passkeyStore(env);
    if (store) await store.updateCounter({ credentialId: match.credential_id, counter, rpId });
  }


  function notConfigured(missing) {
    return json(
      { ok: false, message: `Passkey auth is not configured on this deployment (missing: ${missing.join(', ')}).`, missing },
      503,
    );
  }

  async function authLoginOptions(c, url, env) {
    const missing = missingAuthConfig(env);
    if (missing.length) return notConfigured(missing);
    const rpId = relyingPartyId(c, url);
    const challenge = randomChallenge();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const stored = await passkeyStore(env).createChallenge({ challenge, purpose: 'login', rpId, expiresAt });
    if (!stored) return json({ ok: false, message: 'Auth service unavailable.' }, 502);
    const passkeys = await listOwnerPasskeys(env);
    return json({
      ok: true,
      challenge,
      rpId,
      allowCredentials: passkeys.filter((p) => passkeyFitsRp(p, rpId)).map((p) => ({ id: p.credential_id, type: 'public-key' })),
    });
  }

  async function authLoginVerify(c, url, request, env, options = {}) {
    const missing = missingAuthConfig(env);
    if (missing.length) return notConfigured(missing);
    const body = await request.json().catch(() => null);
    if (!body?.credentialId || !body?.challenge || !body?.clientDataJSON || !body?.authenticatorData || !body?.signature) {
      return json({ ok: false, message: 'Missing passkey assertion fields.' }, 400);
    }
    const rpId = relyingPartyId(c, url);
    const consumed = await passkeyStore(env).consumeChallenge({ challenge: body.challenge, purpose: 'login', rpId });
    if (!consumed) return json({ ok: false, message: 'Challenge expired or invalid.' }, 401);

    const passkeys = await listOwnerPasskeys(env);
    const match = passkeys.find((p) => p.credential_id === body.credentialId);
    let email = sessionEmailFor(match, env);
    let member = false;
    if (match && !email) {
      email = await invitedMemberEmail(match, env, options);
      member = Boolean(email);
    }
    if (!match || !email) {
      return json({ ok: false, message: "That passkey isn't registered for this site." }, 401);
    }

    const verified = await verifyWebAuthnAssertion({
      clientDataJSON: body.clientDataJSON,
      authenticatorData: body.authenticatorData,
      signature: body.signature,
      publicKeySpki: match.public_key_spki,
      expectedChallenge: body.challenge,
      expectedOrigin: url.origin,
      expectedRpId: rpId,
      previousCounter: Number(match.counter ?? 0),
    });
    if (!verified.ok) return json({ ok: false, message: 'Passkey signature verification failed.' }, 401);

    await bumpPasskeyCounter(env, match, verified.counter, rpId);

    // Only a verified login assertion can carry an origin-bound subject.
    // Registration, delegated app keys and legacy sessions retain hub access only.
    const assertion = !member && match.source !== 'app' && url.origin === 'https://private.' + rpId ? {
      origin: url.origin, rpId,
      subject: await passkeySubject(url.origin, rpId, match.credential_id),
    } : undefined;
    const token = await signOwnerSession(email, env.OWNER_AUTH_SECRET, Date.now(), assertion);
    // A member has no hub access (requireOwner refuses the session there), so without a
    // ?next= return path they land on the app root instead of the owner hub.
    const redirect = member && options.ownerMount ? '/' : landingPath(url, env, options);
    const res = json({ ok: true, email, redirect });
    const headers = new Headers(res.headers);
    headers.append('set-cookie', buildOwnerSessionCookie(token, { secure: url.protocol === 'https:' }));
    return new Response(res.body, { status: 200, headers });
  }

  async function authorizeRegistration(request, env, email, setupToken) {
    const owners = allowedOwners(env);
    const normalized = String(email ?? '').trim().toLowerCase();
    const isReader = !owners.includes(normalized) && readerOwners(env).includes(normalized);
    if (!normalized || (!owners.includes(normalized) && !isReader)) return { ok: false, message: "That email isn't authorized to set up a passkey on this site." };
    // A read-only test owner enrolls only through the setup token; an owner session never enrolls one.
    const existingOwner = isReader ? { deny: 'reader' } : await requireOwner(request, env);
    if (!existingOwner.deny) return { ok: true, email: normalized };
    if (env.OWNER_SETUP_TOKEN && setupToken && (await timingSafeEqual(setupToken, env.OWNER_SETUP_TOKEN))) {
      return { ok: true, email: normalized };
    }
    return { ok: false, message: "That setup token isn't valid." };
  }

  async function authRegisterOptions(c, url, request, env) {
    const missing = missingAuthConfig(env, { needOwners: false });
    if (missing.length) return notConfigured(missing);
    const body = await request.json().catch(() => null);
    const gate = await authorizeRegistration(request, env, body?.email, body?.setupToken);
    if (!gate.ok) return json({ ok: false, message: gate.message }, 403);

    const rpId = relyingPartyId(c, url);
    const challenge = randomChallenge();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const stored = await passkeyStore(env).createChallenge({ challenge, purpose: 'register', email: gate.email, rpId, expiresAt });
    if (!stored) return json({ ok: false, message: 'Auth service unavailable.' }, 502);
    return json({
      ok: true,
      challenge,
      rpId,
      rpName: c.name,
      userId: b64urlEncode(new TextEncoder().encode(gate.email)),
    });
  }

  async function authRegisterVerify(c, url, request, env, options = {}) {
    const missing = missingAuthConfig(env, { needOwners: false });
    if (missing.length) return notConfigured(missing);
    const body = await request.json().catch(() => null);
    const gate = await authorizeRegistration(request, env, body?.email, body?.setupToken);
    if (!gate.ok) return json({ ok: false, message: gate.message }, 403);
    if (!body?.credentialId || !body?.challenge || !body?.clientDataJSON || !body?.publicKeySpki) {
      return json({ ok: false, message: 'Missing passkey registration fields.' }, 400);
    }

    const rpId = relyingPartyId(c, url);
    const consumed = await passkeyStore(env).consumeChallenge({ challenge: body.challenge, purpose: 'register', rpId });
    if (!consumed) return json({ ok: false, message: 'Challenge expired or invalid.' }, 401);

    const verified = await verifyWebAuthnRegistration({
      clientDataJSON: body.clientDataJSON,
      publicKeySpki: body.publicKeySpki,
      alg: body.alg ?? -7,
      expectedChallenge: body.challenge,
      expectedOrigin: url.origin,
    });
    if (!verified.ok) return json({ ok: false, message: 'Passkey registration check failed.' }, 400);

    const saved = await passkeyStore(env).savePasskey({
        credentialId: body.credentialId,
        email: gate.email,
        publicKeySpki: body.publicKeySpki,
        alg: body.alg ?? -7,
        counter: 0,
        label: `${String(body.label ?? 'Owner passkey').slice(0, 60)} @${rpId}`,
        rpId,
    });
    if (!saved) return json({ ok: false, message: 'Could not save passkey.' }, 502);

    const token = await signOwnerSession(gate.email, env.OWNER_AUTH_SECRET);
    const res = json({ ok: true, email: gate.email, redirect: landingPath(url, env, options) }, 201);
    const headers = new Headers(res.headers);
    headers.append('set-cookie', buildOwnerSessionCookie(token, { secure: url.protocol === 'https:' }));
    return new Response(res.body, { status: 201, headers });
  }

  return { hasEnrolledPasskey, authLoginOptions, authLoginVerify, authRegisterOptions, authRegisterVerify };
}
