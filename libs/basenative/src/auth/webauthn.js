/**
 * Zero-dependency Web Crypto WebAuthn (ES256 / P-256) + HMAC-SHA256 signed
 * owner session cookie helpers for DuganLabs self-hosted Passkey auth.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export const OWNER_SESSION_COOKIE = 'dl_owner_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function b64urlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(str) {
  const padded = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(pad));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomChallenge(byteLength = 32) {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return b64urlEncode(buf);
}

/** Constant-time string comparison via SHA-256 + byte XOR. */
export async function timingSafeEqual(a, b) {
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a ?? ''))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b ?? ''))),
  ]);
  const xa = new Uint8Array(da);
  const xb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < xa.length; i++) diff |= xa[i] ^ xb[i];
  return diff === 0;
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

// Scope a reviewed grant to one asserted key and exact HTTPS origin. Do not
// send the credential ID, identity email or cookie to a grant service.
export async function passkeySubject(origin, rpId, credentialId) {
  const input = JSON.stringify(['owner-passkey-v1', origin, rpId, credentialId]);
  return b64urlEncode(await crypto.subtle.digest('SHA-256', enc.encode(input)));
}

export async function signOwnerSession(email, secret, nowMs = Date.now(), assertion) {
  const payload = b64urlEncode(
    enc.encode(
      JSON.stringify({
        email: String(email).toLowerCase().trim(),
        ...(assertion ? { assertion } : {}),
        iat: Math.floor(nowMs / 1000),
        exp: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS,
      }),
    ),
  );
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return `${payload}.${b64urlEncode(new Uint8Array(sig))}`;
}

export async function verifyOwnerSession(token, secret, nowMs = Date.now()) {
  if (!token || !secret) return null;
  const parts = String(token).split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  try {
    const key = await importHmacKey(secret);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      b64urlDecode(sigB64),
      enc.encode(payloadB64),
    );
    if (!ok) return null;
    const claims = JSON.parse(dec.decode(b64urlDecode(payloadB64)));
    if (typeof claims?.email !== 'string' || typeof claims?.exp !== 'number') {
      return null;
    }
    if (claims.exp * 1000 < nowMs) return null;
    return claims;
  } catch {
    return null;
  }
}

export function buildOwnerSessionCookie(token, { secure = true, maxAge = SESSION_TTL_SECONDS } = {}) {
  const parts = [
    `${OWNER_SESSION_COOKIE}=${token}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Convert an ASN.1 DER-encoded ECDSA signature (as returned by WebAuthn) into
 * raw IEEE P1363 (r || s, 64 bytes for P-256) required by Web Crypto `verify`.
 */
export function derToP1363(derBytes, coordLen = 32) {
  const bytes = derBytes instanceof Uint8Array ? derBytes : new Uint8Array(derBytes);
  // Already raw P1363?
  if (bytes.length === coordLen * 2 && bytes[0] !== 0x30) return bytes;
  let offset = 0;
  if (bytes[offset++] !== 0x30) throw new Error('Invalid DER sequence');
  let seqLen = bytes[offset++];
  if (seqLen & 0x80) {
    const lenBytes = seqLen & 0x7f;
    seqLen = 0;
    for (let i = 0; i < lenBytes; i++) seqLen = (seqLen << 8) | bytes[offset++];
  }
  const readInt = () => {
    if (bytes[offset++] !== 0x02) throw new Error('Invalid DER integer');
    let len = bytes[offset++];
    if (len & 0x80) {
      const lb = len & 0x7f;
      len = 0;
      for (let i = 0; i < lb; i++) len = (len << 8) | bytes[offset++];
    }
    let slice = bytes.subarray(offset, offset + len);
    offset += len;
    while (slice.length > coordLen && slice[0] === 0x00) slice = slice.subarray(1);
    if (slice.length > coordLen) throw new Error('DER integer too large');
    const out = new Uint8Array(coordLen);
    out.set(slice, coordLen - slice.length);
    return out;
  };
  const r = readInt();
  const s = readInt();
  const raw = new Uint8Array(coordLen * 2);
  raw.set(r, 0);
  raw.set(s, coordLen);
  return raw;
}

/**
 * Validate a WebAuthn registration response carrying an ES256 SPKI public key
 * (`response.getPublicKey()`).
 */
export async function verifyWebAuthnRegistration({
  clientDataJSON,
  publicKeySpki,
  alg = -7,
  expectedChallenge,
  expectedOrigin,
}) {
  if (Number(alg) !== -7) return { ok: false, reason: 'unsupported-alg' };
  let clientData;
  try {
    clientData = JSON.parse(dec.decode(b64urlDecode(clientDataJSON)));
  } catch {
    return { ok: false, reason: 'bad-client-data' };
  }
  if (clientData.type !== 'webauthn.create') return { ok: false, reason: 'bad-type' };
  if (clientData.challenge !== expectedChallenge) return { ok: false, reason: 'bad-challenge' };
  if (clientData.origin !== expectedOrigin) return { ok: false, reason: 'bad-origin' };

  try {
    await crypto.subtle.importKey(
      'spki',
      b64urlDecode(publicKeySpki),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
  } catch {
    return { ok: false, reason: 'bad-public-key' };
  }
  return { ok: true };
}

/**
 * Cryptographically verify a WebAuthn authentication assertion (`webauthn.get`)
 * against a stored ES256 SPKI public key using Web Crypto.
 */
export async function verifyWebAuthnAssertion({
  clientDataJSON,
  authenticatorData,
  signature,
  publicKeySpki,
  expectedChallenge,
  expectedOrigin,
  expectedRpId,
  previousCounter = 0,
}) {
  let clientData;
  const clientDataBytes = b64urlDecode(clientDataJSON);
  try {
    clientData = JSON.parse(dec.decode(clientDataBytes));
  } catch {
    return { ok: false, reason: 'bad-client-data' };
  }
  if (clientData.type !== 'webauthn.get') return { ok: false, reason: 'bad-type' };
  if (clientData.challenge !== expectedChallenge) return { ok: false, reason: 'bad-challenge' };
  if (clientData.origin !== expectedOrigin) return { ok: false, reason: 'bad-origin' };

  const authData = b64urlDecode(authenticatorData);
  if (authData.length < 37) return { ok: false, reason: 'short-auth-data' };

  // Verify RP ID hash
  const expectedRpHash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', enc.encode(expectedRpId)),
  );
  let rpDiff = 0;
  for (let i = 0; i < 32; i++) rpDiff |= authData[i] ^ expectedRpHash[i];
  if (rpDiff !== 0) return { ok: false, reason: 'rp-id-mismatch' };

  // User Present flag (bit 0) must be set
  const flags = authData[32];
  if ((flags & 0x01) === 0) return { ok: false, reason: 'user-not-present' };

  // Monotonic counter check (when authenticator reports non-zero counters)
  const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength);
  const newCounter = view.getUint32(33, false);
  if (previousCounter > 0 && newCounter > 0 && newCounter <= previousCounter) {
    return { ok: false, reason: 'counter-replay' };
  }

  // Signed payload = authenticatorData || SHA-256(clientDataJSON)
  const clientHash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', clientDataBytes),
  );
  const signedBytes = new Uint8Array(authData.length + clientHash.length);
  signedBytes.set(authData, 0);
  signedBytes.set(clientHash, authData.length);

  try {
    const key = await crypto.subtle.importKey(
      'spki',
      b64urlDecode(publicKeySpki),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const sigRaw = derToP1363(b64urlDecode(signature), 32);
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sigRaw,
      signedBytes,
    );
    if (!valid) return { ok: false, reason: 'bad-signature' };
    return { ok: true, counter: newCounter };
  } catch {
    return { ok: false, reason: 'verify-error' };
  }
}
