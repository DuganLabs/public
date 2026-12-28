import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveWindowOpen, readArchiveCatalog, readArchiveImage } from '../src/archive-media.js';
import { archiveFixture } from './_archive-media.mjs';

const tenantId = 41;
const now = Date.UTC(2030, 0, 1);
const read = f => readArchiveCatalog(f.bucket, tenantId, now);
const image = async f => readArchiveImage(f.bucket, tenantId, (await read(f)).get(f.item.slug));
const rejected = /Archive media unavailable/;

test('scoped private reads produce only immutable public fields and the reviewed pixels', async t => {
  const f = await archiveFixture(tenantId);
  const get = t.mock.method(f.bucket, 'get');
  const external = t.mock.method(globalThis, 'fetch', () => assert.fail('no external calls'));
  const map = await read(f);
  assert.ok(map instanceof Map);
  const item = map.get('sample');
  const { review, ...fields } = f.item;
  assert.match(item.fingerprint, /^[a-f0-9]{64}$/);
  assert.deepEqual(item, { ...fields, transcript: '', fingerprint: item.fingerprint });
  assert.ok(!JSON.stringify(item).includes(review.id));
  assert.throws(() => { item.credit = 'Changed'; }, TypeError);
  const bytes = await readArchiveImage(f.bucket, tenantId, item);
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(bytes, f.image);
  assert.deepEqual(get.mock.calls.map(call => call.arguments), [
    ['archives/warrenmd/41/catalog.json'], ['archives/warrenmd/41/objects/' + item.sha256],
  ]);
  await assert.rejects(readArchiveImage(f.bucket, 42, item), rejected);
  await assert.rejects(readArchiveImage({ get }, tenantId, item), rejected);
  for (const copy of [f.item, { ...item }, null, { sha256: '../catalog.json' }]) {
    await assert.rejects(readArchiveImage(f.bucket, tenantId, copy), rejected);
  }
  for (const id of [0, -1, 1.5, '41', '../41', Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(readArchiveCatalog(f.bucket, id), rejected);
  }
  assert.equal(get.mock.callCount(), 2);
  assert.equal(external.mock.callCount(), 0);
});

test('the live rights window is checked after a slow catalog read', async t => {
  const f = await archiveFixture(tenantId);
  const end = f.item.review.expiresAt;
  t.mock.timers.enable({ apis: ['Date'], now: end - 1 });
  const original = f.bucket.get.bind(f.bucket);
  f.bucket.get = async key => {
    const result = await original(key);
    t.mock.timers.tick(1);
    return result;
  };
  assert.equal((await readArchiveCatalog(f.bucket, tenantId)).size, 0);
  assert.equal((await read(f)).size, 1);
});

test('an issued item cannot outlive its private review window during a slow image read', async t => {
  const f = await archiveFixture(tenantId);
  const { approvedAt, expiresAt } = f.item.review;
  const item = (await read(f)).get('sample');
  assert.equal(archiveWindowOpen({ ...item }), false);
  assert.equal(archiveWindowOpen(undefined), false);
  t.mock.timers.enable({ apis: ['Date'], now: approvedAt - 1 });
  const get = t.mock.method(f.bucket, 'get');
  await assert.rejects(readArchiveImage(f.bucket, tenantId, item), rejected);
  assert.equal(get.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.equal(archiveWindowOpen(item), true);
  t.mock.timers.tick(expiresAt - approvedAt - 1);
  assert.equal(archiveWindowOpen(item), true);
  const reading = readArchiveImage(f.bucket, tenantId, item);
  assert.equal(get.mock.callCount(), 1);
  t.mock.timers.tick(1);
  await assert.rejects(reading, rejected);
  assert.equal(archiveWindowOpen(item), false);
  await assert.rejects(readArchiveImage(f.bucket, tenantId, item), rejected);
  assert.equal(get.mock.callCount(), 1);
});

test('every public field, rights decision and tenant binds the approval independent of JSON key order', async () => {
  const f = await archiveFixture(tenantId, { transcript: 'Sample description.' });
  const fingerprint = async row => {
    f.catalog.items = [row];
    return (await read(f)).get(row.slug).fingerprint;
  };
  const expected = await fingerprint(f.item);
  const reverse = row => Object.fromEntries(Object.entries(row).reverse());
  assert.equal(await fingerprint(reverse({ ...f.item, review: reverse(f.item.review) })), expected);
  for (const [field, value] of Object.entries({
    slug: 'other', source: 'https://example.org/other', kind: 'map', title: 'New title', credit: 'New credit',
    alt: 'Revised description.', caption: 'New caption', rights: 'Terms changed', transcript: 'Updated text.',
    width: 481, height: 301, sha256: 'a'.repeat(64), bytes: 100, contentType: 'image/jpeg',
  })) {
    assert.notEqual(await fingerprint({ ...f.item, [field]: value }), expected, field);
  }
  for (const change of [{ id: 'review_' + 'f'.repeat(16) }, { approvedAt: now }, { expiresAt: now + 1 }]) {
    assert.notEqual(await fingerprint({ ...f.item, review: { ...f.item.review, ...change } }), expected);
  }
  const other = await archiveFixture(42, { transcript: f.item.transcript });
  assert.notEqual((await readArchiveCatalog(other.bucket, 42, now)).get('sample').fingerprint, expected);
});

test('a missing catalog upload identifier cannot authorize an item', async () => {
  const f = await archiveFixture(tenantId);
  for (const invalid of [undefined, 12, '', '  ', 'x'.repeat(257)]) {
    f.bucket.version = invalid;
    await assert.rejects(read(f), rejected);
  }
});

test('a release must be inside its review window and cannot resurrect a withdrawn entry', async () => {
  const f = await archiveFixture(tenantId);
  const { approvedAt, expiresAt } = f.item.review;
  for (const [instant, count] of [[approvedAt - 1, 0], [approvedAt, 1], [expiresAt - 1, 1], [expiresAt, 0]]) {
    assert.equal((await readArchiveCatalog(f.bucket, tenantId, instant)).size, count);
  }
  f.item.review.withdrawnAt = now;
  assert.equal((await read(f)).size, 0);
  f.catalog.items.push({ ...f.item, slug: 'other', review: { ...f.item.review, withdrawnAt: null } });
  assert.deepEqual([...(await read(f)).keys()], ['other']);
  for (const invalid of [NaN, null, '2030-01-01', Infinity, -1]) {
    await assert.rejects(readArchiveCatalog(f.bucket, tenantId, invalid), rejected);
  }
});

test('reject ambiguous scope, duplicate slugs even if withdrawn, and malformed review evidence', async () => {
  const f = await archiveFixture(tenantId);
  const { item, catalog } = f;
  const base = { ...catalog };
  const inactive = { ...item, review: { ...item.review, withdrawnAt: now } };
  for (const change of [
    { siteId: 'boxsized' }, { tenantId: 42 }, { schemaVersion: 2 }, { unknown: true },
    { items: null }, { items: [item, item] }, { items: [inactive, item] }, { items: [item, null] },
    { items: Array.from({ length: 51 }, (_, i) => ({ ...item, slug: 'sample-' + i })) },
  ]) {
    Object.assign(catalog, change);
    await assert.rejects(read(f), rejected);
    for (const name of Object.keys(change)) delete catalog[name];
    Object.assign(catalog, base);
  }
  for (const change of [
    { id: 'operator' }, { rightsReviewed: false }, { rightsReviewed: 'true' }, { reviewerEmail: 'test@example.com' },
    { approvedAt: '2024-01-01' }, { approvedAt: -1 }, { expiresAt: item.review.approvedAt }, { expiresAt: null },
    { expiresAt: Number.MAX_SAFE_INTEGER }, { withdrawnAt: undefined }, { withdrawnAt: 0 },
  ]) {
    catalog.items = [{ ...item, review: { ...item.review, ...change } }];
    await assert.rejects(read(f), rejected);
  }
  catalog.items = [];
  assert.equal((await read(f)).size, 0);
});

test('bounded, accessible plain text and exact HTTPS citations are required for all archive records', async () => {
  const f = await archiveFixture(tenantId);
  for (const change of [
    { slug: 'a/b' }, { slug: 'A' }, { slug: 's'.repeat(73) }, { kind: 'pdf' }, { title: '' },
    { credit: ' ' }, { alt: 'a'.repeat(321) }, { caption: 'a\nb' }, { rights: '<b>approved</b>' },
    { transcript: 'x'.repeat(6001) }, { width: 8193 }, { width: 8192, height: 2049 }, { height: 0 },
    { width: 1.5 }, { bytes: 0 }, { bytes: 4194305 }, { contentType: 'image/svg+xml' },
    { sha256: '../file' }, { sha256: 'A'.repeat(64) }, { review: undefined }, { href: 'https://example.org/' },
    ...['http://example.org/', 'https://u@example.org/', 'https://example.org/?', 'https://example.org/#x',
      'https://EXAMPLE.org/', 'https://example.org/a/../b', 'https://example.org/' + 'a'.repeat(500),
      'https://example.org', '//example.org/', 'data:image/png;base64,'].map(source => ({ source })),
  ]) {
    f.catalog.items = [{ ...f.item, ...change }];
    await assert.rejects(read(f), rejected);
  }
  for (const kind of ['document', 'map']) {
    for (const transcript of [undefined, '  ', '<img>', null]) {
      f.catalog.items = [{ ...f.item, kind, transcript }];
      await assert.rejects(read(f), rejected);
    }
    const transcript = 'A synthetic first line.\nA second line.';
    f.catalog.items = [{ ...f.item, kind, transcript }];
    assert.equal((await read(f)).get('sample').transcript, transcript);
  }
});

test('both streams enforce declared and actual sizes and cancel oversized reads', async () => {
  const f = await archiveFixture(tenantId);
  const key = f.prefix + 'catalog.json';
  for (const bytes of [null, new Uint8Array(), Uint8Array.of(255), new TextEncoder().encode('{'), new Uint8Array(262145)]) {
    f.objects.set(key, bytes);
    await assert.rejects(read(f), rejected);
  }
  f.objects.delete(key);
  const get = f.bucket.get.bind(f.bucket);
  for (const catalog of [true, false]) {
    const approved = await read(f);
    const bytes = catalog ? new TextEncoder().encode(JSON.stringify(f.catalog)) : f.image;
    const attempt = () => catalog ? read(f) : readArchiveImage(f.bucket, tenantId, approved.get('sample'));
    let cancelled = false;
    f.bucket.get = async () => ({
      size: bytes.length,
      body: new ReadableStream({
        start(stream) { stream.enqueue(bytes); stream.enqueue(Uint8Array.of(1)); },
        cancel() { cancelled = true; },
      }),
    });
    await assert.rejects(attempt(), rejected);
    assert.equal(cancelled, true);
    f.bucket.get = async () => ({ size: bytes.length, body: new Response(bytes.slice(1)).body });
    await assert.rejects(attempt(), rejected);
    f.bucket.get = async () => ({ version: f.bucket.version, size: bytes.length, body: new ReadableStream({
      start(stream) { stream.enqueue(bytes.slice(0, 5)); stream.enqueue(bytes.slice(5)); stream.close(); },
    }) });
    await attempt();
    f.bucket.get = get;
  }
});

// Minimal baseline JPEG. A single neutral gray 8×8 block is cropped to 3×2.
const jpeg = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xdb, 0, 67, 0, ...Array(64).fill(1),
  0xff, 0xc0, 0, 11, 8, 0, 2, 0, 3, 1, 1, 0x11, 0,
  0xff, 0xc4, 0, 38, 0, 1, ...Array(15).fill(0), 0, 0x10, 1, ...Array(15).fill(0), 0,
  0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0x3f, 0xff, 0xd9,
]);

test('content-addressed reads check real PNG and JPEG dimensions, framing, length and hash', async () => {
  const f = await archiveFixture(tenantId);
  const objectKey = () => f.prefix + 'objects/' + f.item.sha256;
  const replace = async bytes => {
    f.item.sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
    f.item.bytes = bytes.length;
    f.objects.set(objectKey(), bytes);
  };
  f.objects.delete(objectKey());
  await assert.rejects(image(f), rejected);
  f.objects.set(objectKey(), f.image.slice(0, -1));
  await assert.rejects(image(f), rejected);
  const tampered = f.image.slice();
  tampered[64] ^= 1;
  f.objects.set(objectKey(), tampered);
  await assert.rejects(image(f), rejected);
  for (const [bytes, width, height, contentType] of [[f.image, 480, 300, 'image/png'], [jpeg, 3, 2, 'image/jpeg']]) {
    Object.assign(f.item, { width, height, contentType });
    await replace(bytes);
    assert.deepEqual(await image(f), bytes);
    for (const change of [{ width: width + 1 }, { height: height + 1 }, { bytes: bytes.length + 1 },
      { contentType: contentType === 'image/png' ? 'image/jpeg' : 'image/png' }]) {
      Object.assign(f.item, change);
      await assert.rejects(image(f), rejected);
      Object.assign(f.item, { width, height, contentType, bytes: bytes.length });
    }
    for (const malformed of [bytes.slice(1), bytes.slice(0, -1), bytes.slice(0, 8),
      Uint8Array.from([...bytes, 0]), Uint8Array.from(bytes, (n, i) => i === (width === 480 ? 33 : 4) ? 0xff : n)]) {
      await replace(malformed);
      await assert.rejects(image(f), rejected);
    }
  }
});
