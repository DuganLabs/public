// duganlabs/T13 (brief F11): per-page branded OG cards on all 11 coming-soon sites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { createTenant } from '../src/tenant.js';
import { buildSite, ogSvg, wrap, pagesFor } from '../../../tools/brand/lib.mjs';
import { withBrand } from '@duganlabs/basenative/brand';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';
import opentype from 'opentype.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fontDir = require.resolve('@fontsource/inter/package.json').replace(/package\.json$/, 'files/');
const font = (w) => { const b = readFileSync(fontDir + 'inter-latin-' + w + '-normal.woff'); return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const BOLD = font(700);
const SEMI = font(600);

const APPS = siteNames().filter((a) => JSON.parse(readFileSync(appDir(a) + '/content.json', 'utf8')).brand);
const load = (a) => JSON.parse(readFileSync(appDir(a) + '/content.json', 'utf8'));
const assetsOf = async (a) => (await import('../../../' + appDir(a) + '/brand/assets.generated.js')).default;
const CARDS = { home: '/og.png', privacy: '/og/privacy.png', terms: '/og/terms.png' };

const pngInfo = (buf) => {
  assert.equal(buf.subarray(1, 4).toString(), 'PNG', 'PNG signature');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), bytes: buf.length };
};
const meta = (html, prop) => (html.match(new RegExp('<meta property="' + prop + '" content="([^"]*)"')) || [])[1];
const noindex = (html) => /<meta name="robots" content="noindex/.test(html);

test('11 branded sites', () => assert.equal(APPS.length, 11));

test('every public page on all 11 sites has its own 1200x630 PNG og:image under 300 KB, served as image/png', async () => {
  for (const app of APPS) {
    const raw = load(app);
    const site = createTenant(raw, await assetsOf(app));
    const seen = new Map();
    for (const path of ['/', '/privacy', '/terms']) {
      const res = await site.fetch(new Request('https://' + raw.domain + path), {});
      if (path === '/terms' && res.status === 404) continue; // /terms exists only on sites with a legalName
      assert.equal(res.status, 200, app + path);
      const html = await res.text();
      const og = meta(html, 'og:image');
      assert.ok(og, app + path + ' og:image');
      const key = path === '/' ? 'home' : path.slice(1);
      assert.equal(og, 'https://' + raw.domain + CARDS[key], app + path + ' uses its own card');
      assert.equal(meta(html, 'og:image:width'), '1200', app + path);
      assert.equal(meta(html, 'og:image:height'), '630', app + path);
      assert.equal(meta(html, 'og:image:type'), 'image/png', app + path);
      const img = await site.fetch(new Request(og), {});
      assert.equal(img.status, 200, app + ' ' + og);
      assert.equal(img.headers.get('content-type'), 'image/png', app + ' ' + og);
      const info = pngInfo(Buffer.from(await img.arrayBuffer()));
      assert.deepEqual([info.w, info.h], [1200, 630], app + ' ' + og + ' dimensions');
      assert.ok(info.bytes < 300 * 1024, app + ' ' + og + ' under 300 KB: ' + info.bytes);
      seen.set(path, Buffer.from(await (await site.fetch(new Request(og), {})).arrayBuffer()).toString('base64'));
    }
    // Each page's card is distinct (its own title), not the home card reused.
    const vals = [...seen.values()];
    assert.equal(new Set(vals).size, vals.length, app + ' cards differ per page');
  }
});

test('the terms card is served on every site and unknown /og/* paths 404', async () => {
  for (const app of APPS) {
    const raw = load(app);
    const site = createTenant(raw, await assetsOf(app));
    const r = await site.fetch(new Request('https://' + raw.domain + '/og/terms.png'), {});
    assert.equal(r.status, 200, app);
    assert.equal((await site.fetch(new Request('https://' + raw.domain + '/og/nope.png'), {})).status, 404, app);
  }
});

test('login, owner and error pages stay noindex and keep the home brand card', async () => {
  for (const app of APPS) {
    const raw = load(app);
    const site = createTenant(raw, await assetsOf(app));
    for (const path of ['/login', '/owner-setup']) {
      const res = await site.fetch(new Request('https://private.' + raw.domain + path), {});
      if (res.status !== 200) continue;
      const html = await res.text();
      assert.ok(noindex(html), app + ' private' + path + ' noindex');
      assert.equal(meta(html, 'og:image'), 'https://' + raw.domain + '/og.png', app + path + ' keeps brand card');
    }
    const nf = await site.fetch(new Request('https://' + raw.domain + '/definitely-missing'), {});
    assert.equal(nf.status, 404, app);
    assert.ok(noindex(await nf.text()), app + ' 404 noindex');
  }
});

test('card text is outlined Inter paths: no <text>, font-family or font dependency in any card SVG', () => {
  for (const app of APPS) {
    const { svg } = buildSite(load(app));
    for (const k of ['og-home', 'og-privacy', 'og-terms']) {
      assert.ok(svg[k], app + ' ' + k);
      assert.doesNotMatch(svg[k], /<text|font-family|@font-face|<image|href=/i, app + ' ' + k);
      assert.match(svg[k], /<path d="/, app + ' ' + k + ' outlined');
    }
  }
});

const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const cr = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const FILL = new Map([[0xf3f4f6, 'title'], [0xa3a7b0, 'description'], [0x9499a3, 'domain']]);
const TEXT_PATH = /<path d="[^"]*" fill="#(f3f4f6|a3a7b0|9499a3)"\/>/g;

test('title, description and domain text on every card has >= 4.5:1 contrast against the card surface behind it', () => {
  for (const app of APPS) {
    const { svg } = buildSite(load(app));
    for (const k of ['og-home', 'og-privacy', 'og-terms']) {
      // Background: the card with its text paths removed (surface, accent glow and stripe stay).
      const bgSvg = svg[k].replace(TEXT_PATH, '');
      assert.notEqual(bgSvg, svg[k], 'text paths removed for background sampling');
      let bgPx = new Resvg(bgSvg, { font: { loadSystemFonts: false } }).render().pixels;
      const bg = Buffer.from(bgPx); // copy, then drop the Resvg buffer before rendering the text layer
      bgPx = null;
      const img = new Resvg(svg[k], { font: { loadSystemFonts: false } }).render();
      const px = img.pixels;
      const worst = {};
      const found = {};
      // Integer math only: no per-pixel strings; exact glyph-interior fill colours identify each text role.
      for (let i = 0; i < px.length; i += 4) {
        const role = FILL.get((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
        if (!role) continue;
        found[role] = true;
        const c = cr(lum(px[i], px[i + 1], px[i + 2]), lum(bg[i], bg[i + 1], bg[i + 2]));
        worst[role] = Math.min(worst[role] ?? 99, c);
      }
      for (const role of ['title', 'description', 'domain']) {
        assert.ok(found[role], app + ' ' + k + ' ' + role + ' text found');
        assert.ok(worst[role] >= 4.5, app + ' ' + k + ' ' + role + ' contrast ' + worst[role]?.toFixed(2));
      }
    }
  }
});
test('truncation uses an ellipsis and never runs past the text column (long words and many words)', () => {
  const maxW = 1024;
  const width = (f, s, size) => { let w = 0; let prev = null; for (const ch of s) { const g = f.charToGlyph(ch); if (prev) w += f.getKerningValue(prev, g) * size / f.unitsPerEm; w += g.advanceWidth * size / f.unitsPerEm; prev = g; } return w; };
  const cases = [
    [BOLD, 'Supercalifragilisticexpialidocious'.repeat(4), 76, 2],
    [BOLD, 'Word '.repeat(80), 76, 2],
    [BOLD, 'Short title', 76, 2],
    [SEMI, 'x'.repeat(500), 30, 2],
    [SEMI, 'Some description words that go on '.repeat(20), 30, 2],
  ];
  for (const [f, text, size, maxLines] of cases) {
    const out = wrap(f, text, size, maxW, maxLines);
    assert.ok(out.length <= maxLines, 'line cap');
    for (const ln of out) assert.ok(width(f, ln, size) <= maxW, 'line fits: ' + ln.slice(0, 30));
    const joined = out.join(' ');
    if (text.length > 60) assert.ok(joined.endsWith('…'), 'truncated text ends with an ellipsis: ' + joined.slice(-10));
    else assert.equal(joined, text);
  }
});

test('long titles render inside the card: no text pixel reaches the right edge', () => {
  const c = withBrand(load('duganlabs'));
  for (const title of ['Supercalifragilisticexpialidocious'.repeat(4), 'Word '.repeat(80)]) {
    const svg = ogSvg(c, { title, description: 'z'.repeat(600) });
    const img = new Resvg(svg, { font: { loadSystemFonts: false } }).render();
    const px = img.pixels;
    let right = 0;
    for (let y = 200; y < 530; y++) for (let x = 1113; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      if (px[i] > 140 && px[i + 1] > 140 && px[i + 2] > 140) right = Math.max(right, x);
    }
    assert.equal(right, 0, 'text stays left of x=1113 (column ends at 1112)');
  }
});

test('pagesFor gives each page its own title', () => {
  const p = pagesFor(withBrand(load('greenput')));
  assert.equal(p.privacy.title, 'Privacy');
  assert.equal(p.terms.title, 'Terms');
  assert.notEqual(p.home.title, p.privacy.title);
});
