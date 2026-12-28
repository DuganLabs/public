// Only an operator supplies this private binding. The caller must re-read the
// catalog and verify the active article and owner decision for every request.
const siteId = 'warrenmd';
const catalogLimit = 256 * 1024;
const imageLimit = 4 * 1024 * 1024;
const issued = new WeakMap();

function check(ok) {
  if (!ok) throw new TypeError('Archive media unavailable');
}

const positive = value => Number.isSafeInteger(value) && value > 0;
const instant = value => Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
const hex = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  n => n.toString(16).padStart(2, '0')).join('');

function prefix(tenantId) {
  check(positive(tenantId));
  return 'archives/' + siteId + '/' + tenantId + '/';
}

// A size hint alone is insufficient. Cap allocation before reading, cancel
// on overflow and insist that the actual byte count matches the metadata.
async function readObject(bucket, key, limit, expected) {
  let reader;
  try {
    const object = await bucket.get(key);
    reader = object?.body?.getReader();
    const size = object?.size;
    check(reader && positive(size) && size <= limit && (expected === undefined || size === expected));
    const bytes = new Uint8Array(size);
    let used = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      check(value instanceof Uint8Array && value.length > 0 && value.length <= size - used);
      bytes.set(value, used);
      used += value.length;
    }
    check(used === size);
    return { bytes, version: object.version };
  } catch {
    try { await reader?.cancel(); } catch { /* Do not disclose storage errors or object names. */ }
    throw new TypeError('Archive media unavailable');
  } finally {
    reader?.releaseLock();
  }
}

function fields(value, names) {
  check(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => names.includes(key)));
}

function text(value, length, multiline = false) {
  check(typeof value === 'string' && value.length <= length && value.trim() && value === value.trim()
    && !/[<>\x00-\x09\x0b-\x1f\x7f\uD800-\uDFFF\uFFFE\uFFFF]/u.test(value)
    && (multiline || !value.includes('\n')));
  return value;
}

// Match the canonical, credential-free HTTPS citation stored by articleFrom.
// This URL is compared to the article source and is never fetched.
function citation(value) {
  text(value, 512);
  check(value.startsWith('https://') && !/[?#]/.test(value));
  let url;
  try { url = new URL(value); } catch { throw new TypeError('Archive media unavailable'); }
  check(url.href === value && !url.username && !url.password);
  return value;
}

function normalize(item) {
  fields(item, ['slug', 'source', 'kind', 'title', 'credit', 'alt', 'caption', 'rights', 'transcript',
    'width', 'height', 'sha256', 'bytes', 'contentType', 'review']);
  const { slug, kind, width, height, sha256, bytes, contentType, review } = item;
  check(typeof slug === 'string' && slug.length <= 72 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug));
  check(['photograph', 'document', 'map'].includes(kind));
  check(positive(width) && positive(height) && width <= 8192 && height <= 8192 && width * height <= 16777216);
  check(positive(bytes) && bytes <= imageLimit && ['image/png', 'image/jpeg'].includes(contentType));
  check(typeof sha256 === 'string' && /^[0-9a-f]{64}$/.test(sha256));
  fields(review, ['id', 'rightsReviewed', 'approvedAt', 'expiresAt', 'withdrawnAt']);
  check(typeof review.id === 'string' && /^review_[0-9a-f]{16,64}$/.test(review.id) && review.rightsReviewed === true);
  check(instant(review.approvedAt) && instant(review.expiresAt) && review.approvedAt < review.expiresAt);
  check(review.withdrawnAt === null || (instant(review.withdrawnAt) && review.withdrawnAt >= review.approvedAt));
  return {
    slug, source: citation(item.source), kind, title: text(item.title, 120), credit: text(item.credit, 200),
    alt: text(item.alt, 320), caption: text(item.caption, 512), rights: text(item.rights, 240),
    transcript: kind === 'photograph' && item.transcript === undefined ? '' : text(item.transcript, 6000, true),
    width, height, sha256, bytes, contentType,
  };
}

export async function readArchiveCatalog(bucket, tenantId, now) {
  if (now !== undefined) check(instant(now));
  const { bytes, version } = await readObject(bucket, prefix(tenantId) + 'catalog.json', catalogLimit);
  // Bind every approval to this particular catalog upload. Restoring older
  // JSON after withdrawal must not restore its public approvals.
  check(typeof version === 'string' && version.length <= 256 && version.trim());
  // A slow object read must not extend the rights window.
  if (now === undefined) now = Date.now();
  let catalog;
  try { catalog = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new TypeError('Archive media unavailable'); }
  fields(catalog, ['schemaVersion', 'siteId', 'tenantId', 'items']);
  check(catalog.schemaVersion === 1 && catalog.siteId === siteId && catalog.tenantId === tenantId
    && Array.isArray(catalog.items) && catalog.items.length <= 50);
  const seen = new Set();
  const current = new Map();
  for (const row of catalog.items) {
    const data = normalize(row);
    check(!seen.has(data.slug));
    seen.add(data.slug);
    const { id, rightsReviewed, approvedAt, expiresAt, withdrawnAt } = row.review;
    if (withdrawnAt !== null || approvedAt > now || expiresAt <= now) continue;
    // Use a fixed field order. Reordering a JSON object is harmless, but a
    // decision must never survive a change to text, pixels, scope or terms.
    const scope = [catalog.schemaVersion, version, siteId, tenantId, data, id, rightsReviewed, approvedAt, expiresAt, withdrawnAt];
    const fingerprint = await hex(new TextEncoder().encode(JSON.stringify(scope)));
    const item = Object.freeze({ ...data, fingerprint });
    issued.set(item, { bucket, tenantId, approvedAt, expiresAt });
    current.set(data.slug, item);
  }
  return current;
}

// Keep the review window off the public item. A catalog snapshot can expire
// during later storage or publication checks, even within a single request.
export function archiveWindowOpen(item) {
  const receipt = issued.get(item);
  const now = Date.now();
  return !!receipt && receipt.approvedAt <= now && now < receipt.expiresAt;
}

// Inspect only bounded image headers and framing. Decoding, stripping private
// metadata and verifying the contents are part of the operator's review.
function checkPng(view, item) {
  check(view.byteLength >= 45 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a);
  check(view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452 // IHDR
    && view.getUint32(16) === item.width && view.getUint32(20) === item.height);
  let data = false;
  for (let at = 33; at + 12 <= view.byteLength;) {
    const size = view.getUint32(at);
    const type = view.getUint32(at + 4);
    at += size + 12;
    check(at <= view.byteLength && type !== 0x49484452 && type !== 0x6163544c); // No second header or animation.
    if (type === 0x49444154 && size) data = true; // IDAT
    if (type === 0x49454e44) return check(data && !size && at === view.byteLength); // IEND
  }
  throw new TypeError('Archive media unavailable');
}

function checkJpeg(view, item) {
  const end = view.byteLength - 2;
  check(end >= 4 && view.getUint16(0) === 0xffd8 && view.getUint16(end) === 0xffd9);
  let frame = false;
  for (let at = 2; at < end;) {
    check(view.getUint8(at++) === 0xff);
    while (at < end && view.getUint8(at) === 0xff) at++;
    check(at + 3 <= end);
    const marker = view.getUint8(at++);
    const size = view.getUint16(at);
    check(size >= 2 && at + size <= end);
    if (marker === 0xc0 || marker === 0xc2) { // Baseline or progressive frame.
      check(!frame && size >= 11 && size === 8 + 3 * view.getUint8(at + 7) && view.getUint8(at + 2) === 8
        && view.getUint16(at + 3) === item.height && view.getUint16(at + 5) === item.width);
      frame = true;
    } else if (marker === 0xda) { // First scan must follow the reviewed frame.
      return check(frame && size >= 8 && size === 6 + 2 * view.getUint8(at + 2) && at + size < end);
    } else {
      check([0xc4, 0xdb, 0xdd, 0xfe].includes(marker) || (marker >= 0xe0 && marker <= 0xef));
    }
    at += size;
  }
  throw new TypeError('Archive media unavailable');
}

export async function readArchiveImage(bucket, tenantId, item) {
  const receipt = issued.get(item);
  check(receipt && receipt.tenantId === tenantId && receipt.bucket === bucket && archiveWindowOpen(item));
  const { bytes } = await readObject(bucket, prefix(tenantId) + 'objects/' + item.sha256, imageLimit, item.bytes);
  const view = new DataView(bytes.buffer);
  if (item.contentType === 'image/png') checkPng(view, item);
  else checkJpeg(view, item);
  check(await hex(bytes) === item.sha256 && archiveWindowOpen(item));
  return bytes;
}
