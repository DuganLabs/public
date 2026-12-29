// duganlabs T12 (F10): /favicon.ico is the fallback for browsers that pick the ICO (Chrome, light and
// dark) or ignore media on rel=icon. Use a neutral glyph or GreenPut's outlined mint tile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { registerHooks } from 'node:module';
import { contrast, TAB_LIGHT, TAB_DARK } from '@duganlabs/basenative/brand';
import { GREENPUT_FAVICON_PATH, GREENPUT_ICO_PATH } from '@duganlabs/basenative/logo';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const SITES = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const brandIco = (app) => appDir(app) + '/brand/favicon.ico';

/** Decode each ICO entry, retaining the original PNG bytes as well as RGBA pixels. */
function icoEntries(buf) {
  assert.equal(buf.readUInt16LE(2), 1, 'ICO type');
  const n = buf.readUInt16LE(4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = 6 + 16 * i;
    const size = buf[o] || 256;
    const start = buf.readUInt32LE(o + 12);
    const png = buf.subarray(start, start + buf.readUInt32LE(o + 8));
    assert.equal(png.subarray(1, 4).toString(), 'PNG', 'PNG entry');
    const w = png.readUInt32BE(16);
    const h = png.readUInt32BE(20);
    assert.equal(png[24], 8, 'bit depth 8');
    assert.equal(png[25], 6, 'RGBA');
    const idat = [];
    for (let p = 8; p < png.length;) {
      const len = png.readUInt32BE(p);
      if (png.toString('ascii', p + 4, p + 8) === 'IDAT') idat.push(png.subarray(p + 8, p + 8 + len));
      p += 12 + len;
    }
    const raw = inflateSync(Buffer.concat(idat));
    const bpp = 4;
    const stride = w * bpp;
    let prev = Buffer.alloc(stride);
    let q = 0;
    const pixels = [];
    for (let y = 0; y < h; y++) {
      const f = raw[q++];
      const line = Buffer.from(raw.subarray(q, q + stride));
      q += stride;
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? line[x - bpp] : 0;
        const b = prev[x];
        const c = x >= bpp ? prev[x - bpp] : 0;
        let v = line[x];
        if (f === 1) v += a;
        else if (f === 2) v += b;
        else if (f === 3) v += Math.floor((a + b) / 2);
        else if (f === 4) {
          const pp = a + b - c;
          const pa = Math.abs(pp - a);
          const pb = Math.abs(pp - b);
          const pc = Math.abs(pp - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        line[x] = v & 255;
      }
      for (let x = 0; x < stride; x += 4) pixels.push([line[x], line[x + 1], line[x + 2], line[x + 3]]);
      prev = line;
    }
    out.push({ size, pixels, png });
  }
  return out;
}
const hex = ([r, g, b]) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
const ICON_TAGS = [
  '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
  '<link rel="icon" href="/favicon-light.png" type="image/png" media="(prefers-color-scheme: light)">',
  '<link rel="icon" href="/favicon-dark.png" type="image/png" media="(prefers-color-scheme: dark)">',
  '<link rel="alternate icon" href="/favicon.ico" sizes="any">',
];
const iconTags = (html) => html.match(/<link rel="(?:alternate )?icon"[^>]*>/g) ?? [];

test('the site list matches the generated brand directories', () => {
  const withBrand = siteNames().filter((a) => { try { return !!JSON.parse(readFileSync(appDir(a) + '/content.json', 'utf8')).brand; } catch { return false; } });
  assert.deepEqual([...withBrand].sort(), [...SITES].sort());
});

test('ICO fallback is a legible GreenPut tile or mid-contrast neutral on both light and dark tabs', async () => {
  const { FAVICON_ICO_NEUTRAL, png } = await import('../../../tools/brand/lib.mjs');
  assert.match(FAVICON_ICO_NEUTRAL, /^#[0-9a-f]{6}$/);
  assert.ok(contrast(FAVICON_ICO_NEUTRAL, TAB_LIGHT) >= 3, 'neutral on light tab');
  assert.ok(contrast(FAVICON_ICO_NEUTRAL, TAB_DARK) >= 3, 'neutral on dark tab');
  // The old black ICO fails on the dark tab strip: proves the contrast check can fail.
  assert.ok(contrast('#000000', TAB_DARK) < 3);
  for (const app of SITES) {
    const entries = icoEntries(readFileSync(brandIco(app)));
    assert.ok(entries.length >= 2, app + ' ICO entries');
    for (const { size, pixels, png: bytes } of entries) {
      const solid = pixels.filter((p) => p[3] >= 250);
      assert.ok(solid.length > 20, app + ' ' + size + 'px has a visible mark');
      if (app === 'greenput') {
        assert.ok(bytes.equals(png(readFileSync(appDir(app) + '/brand/favicon.svg', 'utf8'), size)), size + 'px GP raster');
        const colors = solid.map(hex);
        const mint = '#6ee7b7', ink = '#0c0c0e', edge = '#0b6b45';
        // Check visible areas of all three colors even at 16 px.
        for (const color of [mint, ink, edge]) {
          assert.ok(colors.filter(c => c === color).length >= size * size * 0.1, size + 'px ' + color);
        }
        assert.ok(contrast(ink, mint) >= 4.5 && contrast(edge, mint) >= 3);
        assert.ok(contrast(edge, TAB_LIGHT) >= 3 && contrast(mint, TAB_DARK) >= 3);
        continue;
      }
      for (const p of pixels.filter((px) => px[3] > 0)) {
        assert.ok(p[0] === p[1] && p[1] === p[2], app + ' ' + size + 'px pixel ' + hex(p) + ' is not neutral (R = G = B)');
      }
      for (const p of solid) {
        assert.equal(hex(p), FAVICON_ICO_NEUTRAL, app + ' ' + size + 'px opaque pixel');
        assert.ok(contrast(hex(p), '#ffffff') >= 3, app + ' ' + size + 'px on #ffffff');
        assert.ok(contrast(hex(p), '#1f1f1f') >= 3, app + ' ' + size + 'px on #1f1f1f');
      }
    }
    const assets = (await import('../../../' + appDir(app) + '/brand/assets.generated.js')).default;
    assert.ok(Buffer.from(assets.faviconIco, 'base64').equals(readFileSync(brandIco(app))), app + ' assets.generated.js faviconIco matches favicon.ico');
  }
});

test('brand:build is byte-deterministic: two builds give identical favicon.ico and asset module bytes', async () => {
  const { buildSite, generatedModule } = await import('../../../tools/brand/lib.mjs');
  for (const app of SITES) {
    const raw = JSON.parse(readFileSync(appDir(app) + '/content.json', 'utf8'));
    const a = buildSite(raw);
    const b = buildSite(raw);
    assert.ok(a.files['favicon.ico'].equals(b.files['favicon.ico']), app + ' favicon.ico differs between builds');
    assert.equal(generatedModule(a.files, a.hashes), generatedModule(b.files, b.hashes), app + ' assets.generated.js differs between builds');
    assert.ok(a.files['favicon.ico'].equals(readFileSync(brandIco(app))), app + ' committed favicon.ico is stale, run pnpm brand:build');
  }
});

test('GreenPut puts its versioned SVG last, other domains keep the themed PNGs and alternate ICO', async () => {
  const { createTenant } = await import('../src/tenant.js');
  const greenputTags = [
    `<link rel="icon" href="${GREENPUT_ICO_PATH}" type="image/x-icon">`,
    `<link rel="icon" href="${GREENPUT_FAVICON_PATH}" type="image/svg+xml" sizes="any">`,
  ];
  const platform = readFileSync('apps/greenput-platform/workspace/apps/platform/index.html', 'utf8')
    .replace(/\s+/g, ' ').replaceAll(' />', '>');
  assert.deepEqual(iconTags(platform), greenputTags);
  for (const app of SITES) {
    const raw = JSON.parse(readFileSync(appDir(app) + '/content.json', 'utf8'));
    const assets = (await import('../../../' + appDir(app) + '/brand/assets.generated.js')).default;
    const html = await (await createTenant(raw, assets).fetch(new Request('https://' + raw.domain + '/'), {})).text();
    assert.deepEqual(iconTags(html), app === 'greenput' ? greenputTags : ICON_TAGS, app);
  }
});

test('apex and private.<d> serve the same favicon bytes and the same rel=icon tags (duganlabs Worker)', async () => {
  const { getPrivateHandler } = await import('../../../services/tenant-site/src/private-hosts.js');
  const worker = getPrivateHandler('duganlabs');
  const env = { LEADS: { fetch: async () => new Response('{}', { status: 404 }) } };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  for (const path of ['/favicon.ico', '/favicon.svg', '/favicon-light.png', '/favicon-dark.png']) {
    const a = await worker.fetch(new Request('https://duganlabs.com' + path), env, ctx);
    const p = await worker.fetch(new Request('https://private.duganlabs.com' + path), env, ctx);
    assert.equal(a.status, 200, 'apex ' + path);
    assert.equal(p.status, 200, 'private ' + path);
    assert.equal(a.headers.get('content-type'), p.headers.get('content-type'), path);
    const ab = Buffer.from(await a.arrayBuffer());
    assert.ok(ab.length > 100, path);
    assert.ok(ab.equals(Buffer.from(await p.arrayBuffer())), path + ' differs between apex and private');
    if (path === '/favicon.ico') assert.ok(ab.equals(readFileSync(brandIco('duganlabs'))), 'served ICO is the committed file');
  }
  const apex = await (await worker.fetch(new Request('https://duganlabs.com/'), env, ctx)).text();
  const priv = await (await worker.fetch(new Request('https://private.duganlabs.com/login'), env, ctx)).text();
  assert.deepEqual(iconTags(apex), ICON_TAGS);
  assert.deepEqual(iconTags(priv), iconTags(apex));
});
