/**
 * RFC 9562 monotonic UUIDv7 generator for idempotent outbox client IDs.
 *
 * Layout (128 bits):
 *   - 48 bits: Unix epoch milliseconds (big-endian)
 *   -  4 bits: version `0111` (7)
 *   - 12 bits: monotonic sub-millisecond counter / random (`rand_a`)
 *   -  2 bits: variant `10`
 *   - 62 bits: cryptographically random (`rand_b`)
 */

let lastTimestampMs = 0;
let lastSeq12 = 0;

const UUIDV7_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function hexByte(byte: number): string {
  return byte.toString(16).padStart(2, '0');
}

export function generateUuidV7(nowMs: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  let ts = Math.trunc(nowMs);
  let seq12: number;

  if (ts > lastTimestampMs) {
    lastTimestampMs = ts;
    // Seed 12-bit counter from random bytes (leave headroom for bursts)
    seq12 = (((bytes[6] ?? 0) & 0x07) << 8) | (bytes[7] ?? 0);
    lastSeq12 = seq12;
  } else {
    // Clock stayed same or moved backwards — stay strictly monotonic
    ts = lastTimestampMs;
    lastSeq12 += 1;
    if (lastSeq12 > 0x0fff) {
      ts += 1;
      lastTimestampMs = ts;
      lastSeq12 = 0;
    }
    seq12 = lastSeq12;
  }

  // 48-bit big-endian timestamp
  bytes[0] = Math.floor(ts / 0x10000000000) & 0xff;
  bytes[1] = Math.floor(ts / 0x100000000) & 0xff;
  bytes[2] = (ts >>> 24) & 0xff;
  bytes[3] = (ts >>> 16) & 0xff;
  bytes[4] = (ts >>> 8) & 0xff;
  bytes[5] = ts & 0xff;

  // Version 7 (0111) + 12-bit monotonic sequence
  bytes[6] = 0x70 | ((seq12 >>> 8) & 0x0f);
  bytes[7] = seq12 & 0xff;

  // RFC 4122/9562 variant (10xx)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  return (
    hexByte(bytes[0] ?? 0) +
    hexByte(bytes[1] ?? 0) +
    hexByte(bytes[2] ?? 0) +
    hexByte(bytes[3] ?? 0) +
    '-' +
    hexByte(bytes[4] ?? 0) +
    hexByte(bytes[5] ?? 0) +
    '-' +
    hexByte(bytes[6] ?? 0) +
    hexByte(bytes[7] ?? 0) +
    '-' +
    hexByte(bytes[8] ?? 0) +
    hexByte(bytes[9] ?? 0) +
    '-' +
    hexByte(bytes[10] ?? 0) +
    hexByte(bytes[11] ?? 0) +
    hexByte(bytes[12] ?? 0) +
    hexByte(bytes[13] ?? 0) +
    hexByte(bytes[14] ?? 0) +
    hexByte(bytes[15] ?? 0)
  );
}

export function isUuidV7(value: string): boolean {
  return UUIDV7_RE.test(value);
}
