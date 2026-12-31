// Owner auth under src/auth (protected path): WebAuthn ES256 ceremony with a real
// P-256 key, owner sessions, COSE keys, owner checks and the private-host gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  b64urlEncode, b64urlDecode, randomChallenge, timingSafeEqual, passkeySubject, signOwnerSession, verifyOwnerSession,
  buildOwnerSessionCookie, derToP1363, verifyWebAuthnRegistration, verifyWebAuthnAssertion, OWNER_SESSION_COOKIE, SESSION_TTL_SECONDS,
} from '../src/auth/webauthn.js';
import { coseToSpki } from '../src/auth/cose.js';
import { allowedOwners, readerOwners, requireOwner } from '../src/auth/access.js';
import { createPrivateGate, isPrivateHost, PRIVATE_FORM_SITE_PATHS } from '../src/auth/gate.js';
import { memoryPasskeyStore } from '../src/auth-store.js';
import { createPasskeyAuth } from '../src/auth/passkeys.js';

const enc = new TextEncoder();
const ORIGIN = 'https://private.example.com';
const RP = 'private.example.com';
const SECRET = 'test-secret-not-real-0123456789';
const ENV = { OWNER_EMAILS: 'Owner@Example.com, second@example.com', OWNER_AUTH_SECRET: SECRET };

// Web Crypto signs ECDSA as raw r||s; authenticators send DER. Encode like an authenticator.
function p1363ToDer(sig) {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); return b[0] & 0x80 ? Uint8Array.of(0, ...b) : b; };
  const r = int(sig.slice(0, 32)); const s = int(sig.slice(32));
  return Uint8Array.of(0x30, r.length + s.length + 4, 0x02, r.length, ...r, 0x02, s.length, ...s);
}
async function authenticator() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const spki = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey)));
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  async function assertion(challenge, { counter = 1, rpId = RP, origin = ORIGIN, flags = 0x01 } = {}) {
    const clientData = enc.encode(JSON.stringify({ type: 'webauthn.get', challenge, origin }));
    const authData = new Uint8Array(37);
    authData.set(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(rpId))), 0);
    authData[32] = flags;
    new DataView(authData.buffer).setUint32(33, counter, false);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientData));
    const signed = new Uint8Array([...authData, ...hash]);
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, signed));
    return { clientDataJSON: b64urlEncode(clientData), authenticatorData: b64urlEncode(authData), signature: b64urlEncode(p1363ToDer(sig)) };
  }
  return { spki, x: raw.slice(1, 33), y: raw.slice(33), assertion };
}

test('base64url round-trips and challenges are 32 random bytes', async () => {
  const bytes = Uint8Array.from({ length: 40 }, (_, i) => i * 7);
  assert.deepEqual(b64urlDecode(b64urlEncode(bytes)), bytes);
  const a = randomChallenge(); const b = randomChallenge();
  assert.notEqual(a, b);
  assert.equal(b64urlDecode(a).length, 32);
  assert.equal(await timingSafeEqual('same-token', 'same-token'), true);
  assert.equal(await timingSafeEqual('same-token', 'other-token'), false);
});

test('owner sessions are HMAC-signed, normalized, tamper-proof and expire', async () => {
  const now = Date.UTC(2026, 11, 13);
  const token = await signOwnerSession(' Owner@Example.com ', SECRET, now);
  const claims = await verifyOwnerSession(token, SECRET, now + 1000);
  assert.equal(claims.email, 'owner@example.com');
  assert.equal(claims.exp - claims.iat, SESSION_TTL_SECONDS);
  assert.equal(await verifyOwnerSession(token, 'wrong-secret', now), null);
  assert.equal(await verifyOwnerSession(token.replace(/^./, (c) => (c === 'e' ? 'f' : 'e')), SECRET, now), null);
  assert.equal(await verifyOwnerSession(token, SECRET, now + (SESSION_TTL_SECONDS + 1) * 1000), null);
  assert.equal(await verifyOwnerSession('not-a-token', SECRET, now), null);
  assert.equal(buildOwnerSessionCookie('t', { secure: true }), `${OWNER_SESSION_COOKIE}=t; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}; Secure`);
  assert.doesNotMatch(buildOwnerSessionCookie('t', { secure: false }), /Secure/);
});

test('registration accepts an ES256 key for the right challenge and origin only', async () => {
  const { spki } = await authenticator();
  const challenge = randomChallenge();
  const clientDataJSON = b64urlEncode(enc.encode(JSON.stringify({ type: 'webauthn.create', challenge, origin: ORIGIN })));
  const ok = (o) => verifyWebAuthnRegistration({ clientDataJSON, publicKeySpki: spki, expectedChallenge: challenge, expectedOrigin: ORIGIN, ...o });
  assert.deepEqual(await ok({}), { ok: true });
  assert.equal((await ok({ alg: -257 })).reason, 'unsupported-alg');
  assert.equal((await ok({ expectedChallenge: 'other' })).reason, 'bad-challenge');
  assert.equal((await ok({ expectedOrigin: 'https://evil.example.com' })).reason, 'bad-origin');
  assert.equal((await ok({ publicKeySpki: b64urlEncode(Uint8Array.of(1, 2, 3)) })).reason, 'bad-public-key');
});

test('assertion verifies a real signature and rejects rp, presence, replay and forgery', async () => {
  const a = await authenticator();
  const challenge = randomChallenge();
  const verify = async (opts = {}, check = {}) => verifyWebAuthnAssertion({
    ...(await a.assertion(challenge, opts)), publicKeySpki: a.spki, expectedChallenge: challenge, expectedOrigin: ORIGIN, expectedRpId: RP, ...check,
  });
  assert.deepEqual(await verify({ counter: 7 }), { ok: true, counter: 7 });
  assert.equal((await verify({ rpId: 'evil.example.com' })).reason, 'rp-id-mismatch');
  assert.equal((await verify({ flags: 0 })).reason, 'user-not-present');
  assert.equal((await verify({ counter: 7 }, { previousCounter: 7 })).reason, 'counter-replay');
  assert.equal((await verify({ origin: 'https://evil.example.com' })).reason, 'bad-origin');
  const other = await authenticator();
  assert.equal((await verify({}, { publicKeySpki: other.spki })).reason, 'bad-signature');
  assert.equal(derToP1363(p1363ToDer(Uint8Array.from({ length: 64 }, (_, i) => i + 1))).length, 64);
});

test('a full owner login through the PasskeyStore contract', async () => {
  const store = memoryPasskeyStore();
  const a = await authenticator();
  await store.savePasskey({ credentialId: 'cred-1', email: 'owner@example.com', publicKeySpki: a.spki, rpId: RP });
  const challenge = randomChallenge();
  assert.equal(await store.createChallenge({ challenge, purpose: 'login', rpId: RP, expiresAt: new Date(Date.now() + 300_000).toISOString() }), true);
  assert.equal(await store.consumeChallenge({ challenge, purpose: 'login', rpId: RP }), true);
  const [match] = await store.listPasskeys();
  const res = await verifyWebAuthnAssertion({ ...(await a.assertion(challenge, { counter: 3 })), publicKeySpki: match.public_key_spki, expectedChallenge: challenge, expectedOrigin: ORIGIN, expectedRpId: RP, previousCounter: match.counter });
  assert.equal(res.ok, true);
  await store.updateCounter({ credentialId: 'cred-1', counter: res.counter, rpId: RP });
  assert.equal((await store.listPasskeys())[0].counter, 3);
  assert.equal(await store.consumeChallenge({ challenge, purpose: 'login', rpId: RP }), false, 'challenge replay refused');
});

test('verified owner login binds the subject to this HTTPS origin, relying party and enrolled key', async () => {
  const store = memoryPasskeyStore();
  const auth = createPasskeyAuth({ passkeyStore: () => store });
  const site = { domain: 'example.com' };
  const email = 'owner@example.com';
  const sibling = 'https://admin.example.com';
  const credentialId = 'synthetic-owner-key';
  const a = await authenticator();
  await store.savePasskey({ credentialId, email, publicKeySpki: a.spki, rpId: site.domain });
  const options = await auth.authLoginOptions(site, new URL(ORIGIN + '/api/auth/login/options'), ENV);
  const { rpId, challenge } = await options.json();
  assert.equal(rpId, site.domain);
  const url = new URL(ORIGIN + '/api/auth/login/verify');
  const request = new Request(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ credentialId, challenge, ...await a.assertion(challenge, { rpId }) }),
  });
  const response = await auth.authLoginVerify(site, url, request, ENV);
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  const claims = await verifyOwnerSession(cookie.slice(OWNER_SESSION_COOKIE.length + 1), SECRET);
  const subject = await passkeySubject(ORIGIN, rpId, credentialId);
  assert.match(subject, /^[\w-]{43}$/);
  assert.deepEqual(claims.assertion, { origin: ORIGIN, rpId, subject });
  assert.notEqual(subject, await passkeySubject(sibling, rpId, credentialId));
  assert.notEqual(subject, await passkeySubject(ORIGIN, RP, credentialId));
  assert.notEqual(subject, await passkeySubject(ORIGIN, rpId, 'another-synthetic-key'));
  const owner = origin => requireOwner(new Request(origin + '/', { headers: { cookie } }), ENV);
  assert.deepEqual(await owner(ORIGIN), {
    email, method: 'passkey', role: 'owner', assertion: claims.assertion, expiresAt: claims.exp * 1000,
  });
  assert.deepEqual(await owner(sibling), { deny: 'wrong-origin' });
  assert.deepEqual(await owner(ORIGIN + ':8443'), { deny: 'wrong-origin' });
});

test('coseToSpki turns an EC2 P-256 COSE key into the same SPKI Web Crypto exports', async () => {
  const a = await authenticator();
  const cose = Uint8Array.of(0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20, ...a.x, 0x22, 0x58, 0x20, ...a.y);
  assert.equal(b64urlEncode(coseToSpki(cose)), a.spki);
  assert.equal(b64urlEncode(coseToSpki(b64urlEncode(cose))), a.spki);
  assert.deepEqual(coseToSpki(b64urlDecode(a.spki)), b64urlDecode(a.spki), 'SPKI passes through');
  assert.throws(() => coseToSpki(Uint8Array.of(0xa1, 0x01, 0x01)), /unsupported COSE key/);
});

test('requireOwner accepts only a valid session for a listed owner', async () => {
  assert.deepEqual(allowedOwners(ENV), ['owner@example.com', 'second@example.com']);
  const req = (cookie) => new Request(ORIGIN + '/', { headers: cookie ? { cookie } : {} });
  const good = await signOwnerSession('owner@example.com', SECRET);
  assert.deepEqual(await requireOwner(req(`${OWNER_SESSION_COOKIE}=${good}`), ENV),
    { email: 'owner@example.com', method: 'passkey', role: 'owner' },
    'legacy sessions still identify the owner in the hub without a scoped assertion');
  const stranger = await signOwnerSession('stranger@example.com', SECRET);
  assert.deepEqual(await requireOwner(req(`${OWNER_SESSION_COOKIE}=${stranger}`), ENV), { deny: 'bad-token' });
  assert.deepEqual(await requireOwner(req(), ENV), { deny: 'no-token' });
  assert.deepEqual(await requireOwner(req(), {}), { deny: 'not-configured' });
  assert.deepEqual(await requireOwner(new Request('https://localhost/'), { DEV_ACCESS_EMAIL: 'dev@example.com' }), { email: 'dev@example.com', dev: true, method: 'dev' });
  assert.deepEqual(await requireOwner(new Request('https://private.example.com/'), { DEV_ACCESS_EMAIL: 'dev@example.com' }), { deny: 'not-configured' }, 'dev bypass never on a real host');
});

test('the private-host gate: public host untouched, private host owner-only', async () => {
  assert.equal(isPrivateHost('private.example.com', 'example.com'), true);
  assert.equal(isPrivateHost('example.com', 'example.com'), false);
  assert.equal(isPrivateHost('preview.workers.dev', 'example.com', { PRIVATE_HOST: 'preview.workers.dev' }), true);
  const site = { fetch: async (r) => new Response('site ' + new URL(r.url).pathname) };
  const upstream = async (r, env, who) => new Response('upstream ' + new URL(r.url).pathname + ' ' + who.email);
  const gate = createPrivateGate(site, { domain: 'example.com', upstream, sitePaths: PRIVATE_FORM_SITE_PATHS });
  const get = (url, cookie, method = 'GET') => gate.fetch(new Request(url, { method, headers: cookie ? { cookie } : {} }), ENV, {});
  assert.equal(await (await get('https://example.com/')).text(), 'site /');
  const anon = await get('https://private.example.com/docs');
  assert.equal(anon.status, 302);
  assert.equal(anon.headers.get('location'), '/login');
  assert.equal((await get('https://private.example.com/docs', null, 'POST')).status, 403);
  assert.equal(await (await get('https://private.example.com/lead-form')).text(), 'site /lead-form', 'site paths stay on the site handler');
  const cookie = `${OWNER_SESSION_COOKIE}=${await signOwnerSession('owner@example.com', SECRET)}`;
  assert.equal(await (await get('https://private.example.com/docs', cookie)).text(), 'upstream /docs owner@example.com');
  assert.equal(await (await get('https://private.example.com/site', cookie)).text(), 'upstream / owner@example.com', 'home maps to upstream root');
  assert.throws(() => createPrivateGate(site, { domain: 'example.com' }), /needs/);
});

test('read-only test owner: GET/HEAD only, never alone, revoked by removing TEST_OWNER_EMAILS', async () => {
  const env = { ...ENV, TEST_OWNER_EMAILS: 'svc-test-owner@example.invalid' };
  assert.deepEqual(readerOwners(env), ['svc-test-owner@example.invalid']);
  const tok = await signOwnerSession('svc-test-owner@example.invalid', SECRET);
  const req = (method) => new Request(ORIGIN + '/pm', { method, headers: { cookie: `${OWNER_SESSION_COOKIE}=${tok}` } });
  assert.deepEqual(await requireOwner(req('GET'), env), { email: 'svc-test-owner@example.invalid', method: 'passkey', role: 'reader' });
  assert.equal((await requireOwner(req('HEAD'), env)).role, 'reader');
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.deepEqual(await requireOwner(req(m), env), { deny: 'read-only' });
  assert.deepEqual(await requireOwner(req('GET'), ENV), { deny: 'bad-token' }, 'revoked when the list is gone');
  assert.deepEqual(await requireOwner(req('GET'), { OWNER_AUTH_SECRET: SECRET, TEST_OWNER_EMAILS: 'svc-test-owner@example.invalid' }), { deny: 'not-configured' }, 'readers never enable auth alone');
});
