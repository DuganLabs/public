// Minimal COSE_Key (RFC 9052) → SPKI conversion for ES256 (P-256) keys.
// The PendingBusiness app store keeps WebAuthn public keys as COSE; the
// coming-soon owner login verifies with WebCrypto, which wants SPKI.
// Already-SPKI buffers (0x30…) are returned unchanged.

function b64urlToBytes(s) {
  const p = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const b = atob(p + '='.repeat((4 - (p.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

function readUint(bytes, i, ai) {
  if (ai < 24) return { value: ai, i };
  if (ai === 24) return { value: bytes[i], i: i + 1 };
  if (ai === 25) return { value: (bytes[i] << 8) | bytes[i + 1], i: i + 2 };
  if (ai === 26) {
    return {
      value: (bytes[i] * 2 ** 24) + (bytes[i + 1] << 16) + (bytes[i + 2] << 8) + bytes[i + 3],
      i: i + 4,
    };
  }
  throw new Error('cbor integer too large');
}

function decodeCbor(bytes, start = 0) {
  let i = start;
  const take = (n) => {
    const slice = bytes.subarray(i, i + n);
    if (slice.length !== n) throw new Error('cbor truncated');
    i += n;
    return slice;
  };
  const val = () => {
    if (i >= bytes.length) throw new Error('cbor truncated');
    const b = bytes[i++];
    const major = b >> 5;
    const ai = b & 0x1f;
    if (major === 0) {
      const r = readUint(bytes, i, ai);
      i = r.i;
      return r.value;
    }
    if (major === 1) {
      const r = readUint(bytes, i, ai);
      i = r.i;
      return -1 - r.value;
    }
    if (major === 2) {
      const r = readUint(bytes, i, ai);
      i = r.i;
      return take(r.value);
    }
    if (major === 5) {
      const r = readUint(bytes, i, ai);
      i = r.i;
      const map = new Map();
      for (let n = 0; n < r.value; n++) map.set(val(), val());
      return map;
    }
    throw new Error('unsupported cbor major type ' + major);
  };
  const value = val();
  return { value, i };
}

const P256_SPKI_PREFIX = Uint8Array.from([
  0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
  0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
]);

/** Convert a COSE_Key (bytes or base64url) or an already-SPKI buffer to SPKI. */
export function coseToSpki(input) {
  const bytes = typeof input === 'string' ? b64urlToBytes(input) : Uint8Array.from(input ?? []);
  if (bytes.length >= 2 && bytes[0] === 0x30) return bytes;
  const { value } = decodeCbor(bytes);
  if (!(value instanceof Map)) throw new Error('COSE key is not a map');
  const kty = value.get(1);
  const crv = value.get(-1);
  const x = value.get(-2);
  const y = value.get(-3);
  if (kty !== 2 || crv !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array)) {
    throw new Error('unsupported COSE key');
  }
  if (x.length !== 32 || y.length !== 32) throw new Error('unsupported COSE key length');
  const out = new Uint8Array(P256_SPKI_PREFIX.length + 64);
  out.set(P256_SPKI_PREFIX, 0);
  out.set(x, P256_SPKI_PREFIX.length);
  out.set(y, P256_SPKI_PREFIX.length + 32);
  return out;
}

export function b64urlEncode(bytes) {
  let b = '';
  for (let i = 0; i < bytes.length; i++) b += String.fromCharCode(bytes[i]);
  return btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
