// Synthetic pixels and in-memory private-object binding. No source files,
// uploads, credentials or historical material are used.
import { crc32, deflateSync } from 'node:zlib';

const width = 480;
const height = 300;
function uint32(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

function chunk(type, payload) {
  const bytes = Buffer.concat([Buffer.from(type), payload]);
  return Buffer.concat([uint32(payload.length), bytes, uint32(crc32(bytes))]);
}

function samplePng() {
  const stride = 1 + width * 3;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let rgb = 0xf8efdc;
      if (x >= 42 && x < 154 && y >= 94 && y < 206) rgb = 0x116565;
      if ((x - 240) ** 2 + (y - 150) ** 2 <= 58 ** 2) rgb = 0xda8918;
      if (y <= 206 && Math.abs(x - 382) * 2 <= y - 88) rgb = 0x264578;
      pixels.writeUIntBE(rgb, y * stride + 1 + x * 3, 3);
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([uint32(width), uint32(height), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
const sample = samplePng();

export async function archiveFixture(tenantId, overrides = {}) {
  const prefix = 'archives/warrenmd/' + tenantId + '/';
  const image = Uint8Array.from(sample);
  const sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', image)).toString('hex');
  const item = {
    slug: 'sample', source: 'https://example.org/sample', kind: 'photograph',
    title: 'Synthetic composition', credit: 'Example collection',
    alt: 'A teal square, a gold circle and a blue triangle on a cream background.',
    caption: 'A synthetic image used to test the archive layout.', rights: 'Created for local testing.',
    width, height, sha256, bytes: image.length, contentType: 'image/png',
    review: {
      id: 'review_0123456789abcdef', rightsReviewed: true, approvedAt: Date.UTC(2020, 0, 1),
      expiresAt: Date.UTC(2100, 0, 1), withdrawnAt: null,
    },
    ...overrides,
  };
  const catalog = { schemaVersion: 1, siteId: 'warrenmd', tenantId, items: [item] };
  const objects = new Map([[prefix + 'objects/' + sha256, image]]);
  const bucket = {
    version: 'fixture-upload-1',
    async get(key) {
      const bytes = objects.has(key) ? objects.get(key)
        : key === prefix + 'catalog.json' ? new TextEncoder().encode(JSON.stringify(catalog)) : null;
      return bytes ? { version: bucket.version, size: bytes.byteLength, body: new Response(bytes).body } : null;
    },
  };
  return { bucket, catalog, item, image, objects, prefix };
}
