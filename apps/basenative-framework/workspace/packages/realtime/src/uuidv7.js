/**
 * RFC 9562 UUIDv7 generator with sub-millisecond monotonic counter.
 * Used as client-generated idempotency keys for offline outbox items.
 */

let lastTimestampMs = 0;
let monotonicSeq = 0;

/**
 * Generate a time-ordered RFC 9562 UUIDv7 string.
 * @param {number} [nowMs]
 * @returns {string}
 */
export function generateUuidV7(nowMs = Date.now()) {
  if (nowMs === lastTimestampMs) {
    monotonicSeq = (monotonicSeq + 1) & 0x0fff;
    if (monotonicSeq === 0) {
      lastTimestampMs += 1;
    }
  } else if (nowMs > lastTimestampMs) {
    lastTimestampMs = nowMs;
    monotonicSeq = 0;
  } else {
    monotonicSeq = (monotonicSeq + 1) & 0x0fff;
  }

  const ts = BigInt(lastTimestampMs);
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  bytes[6] = 0x70 | ((monotonicSeq >> 8) & 0x0f);
  bytes[7] = monotonicSeq & 0xff;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Check whether a string is a syntactically valid RFC 9562 UUIDv7.
 * @param {string} value
 * @returns {boolean}
 */
export function isUuidV7(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
