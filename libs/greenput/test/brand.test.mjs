// Brand rollout checks (Dec 5, 2026 brand sheet): every site, light and dark.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { createTenant as createSite } from '../src/tenant.js';
import { validateContent } from '../src/content.js';
import { withBrand, contrast, deriveTheme, faviconColors, themeColors, SURFACE_LIGHT, SURFACE_DARK, CARD_LIGHT, CARD_DARK, TAB_LIGHT, TAB_DARK } from '@duganlabs/basenative/brand';
import { faviconSvg, glyphSvg, tileSvg, hasSmallMark, SMALL_GRID, FAVICON_LIGHT, FAVICON_DARK,
  GREENPUT_FAVICON_PATH, GREENPUT_ICO_PATH, GREENPUT_ICON_LINKS } from '@duganlabs/basenative/logo';
import { marks, MARK_KEYS } from '@duganlabs/basenative/marks/index';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';

const SHEET = {
  duganlabs: ['DuganLabs', 'DuganLabs is the product studio behind GreenPut and BaseNative.'],
  greenput: ['GreenPut', 'GreenPut runs the workflow engines that turn small-business leads into revenue.'],
  basenative: ['BaseNative', 'BaseNative builds on the web platform, not around it: semantic HTML, native APIs, no lock-in.'],
  warrendugan: ['WarrenDugan', 'Warren Dugan builds GreenPut and BaseNative at DuganLabs.'],
  warrenmd: ['WarrenMD', 'WarrenMD, named for the sunken town of Warren, Maryland. Games, builds and side quests.'],
  hipowerinc: ['HiPowerInc', 'HiPowerInc, powered by GreenPut. Coming soon.'],
  t4bs: ['T4BS', 'T4BS. A game. Sign in and play.'],
  boxsized: ['BoxSized', 'BoxSized: dev notes from building DuganLabs, sized to fit.'],
  pendingbusiness: ['PendingBusiness', 'PendingBusiness. Private.'],
  theduganhouse: ['TheDuganHouse', 'TheDuganHouse: our home, run on BaseNative.'],
  visitnorthwood: ['VisitNorthwood', "VisitNorthwood: local businesses, events and what's happening in Northwood."],
};
const load = (a) => JSON.parse(readFileSync(`${appDir(a)}/content.json`, 'utf8'));

test('brand sheet: styled name and meta description for all 11 sites, byte for byte', async () => {
  for (const [app, [name, description]] of Object.entries(SHEET)) {
    const raw = load(app);
    assert.equal(raw.name, name, app);
    assert.equal(raw.brand.description, description, app);
    assert.equal(raw.brand.mark, app, app);
    assert.deepEqual(validateContent(raw), [], app);
    const assets = (await import(`../../../${appDir(app)}/brand/assets.generated.js`)).default;
    const html = await (await createSite(raw, assets).fetch(new Request(`https://${raw.domain}/`), {})).text();
    assert.ok(html.includes(`<meta name="description" content="${description.replace(/'/g, '&#39;')}">`), `${app} meta description`);
    assert.ok(html.includes(`<meta property="og:image" content="https://${raw.domain}/og.png">`), `${app} og:image`);
    assert.match(html, /<meta name="theme-color" media="\(prefers-color-scheme: light\)" content="#[0-9a-f]{6}">/, app);
    assert.match(html, /<meta name="theme-color" media="\(prefers-color-scheme: dark\)" content="#[0-9a-f]{6}">/, app);
    if (app === 'greenput') {
      assert.ok(html.includes(GREENPUT_ICON_LINKS));
    } else {
      assert.match(html, /<link rel="icon" href="\/favicon.svg" type="image\/svg\+xml">/, app);
      assert.match(html, /<link rel="icon" href="\/favicon-light.png" type="image\/png" media="\(prefers-color-scheme: light\)">/, app);
      assert.match(html, /<link rel="icon" href="\/favicon-dark.png" type="image\/png" media="\(prefers-color-scheme: dark\)">/, app);
    }
    assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon.png">/, app);
    assert.match(html, /<svg class="mk"/, `${app} renders the logo mark`);
  }
});

test('contrast, light and dark, for every site (WCAG AA text, 3:1 for marks on tab strips)', () => {
  for (const app of Object.keys(SHEET)) {
    const c = withBrand(load(app));
    const t = c.theme;
    assert.ok(contrast(t.accent, t.accentInk) >= 4.5, `${app} ink on fill (light)`);
    assert.ok(contrast(t.accentDark, t.accentInkDark) >= 4.5, `${app} ink on fill (dark)`);
    for (const bg of [SURFACE_LIGHT, CARD_LIGHT]) assert.ok(contrast(t.accentStrong, bg) >= 4.5, `${app} accent text on ${bg}`);
    for (const bg of [SURFACE_DARK, CARD_DARK]) assert.ok(contrast(t.accentStrongDark, bg) >= 4.5, `${app} accent text on ${bg}`);
    const f = faviconColors(t);
    assert.ok(contrast(f.light, TAB_LIGHT) >= 3, `${app} favicon on light tab`);
    assert.ok(contrast(f.dark, TAB_DARK) >= 3, `${app} favicon on dark tab`);
    const tc = themeColors(t);
    assert.match(tc.light, /^#[0-9a-f]{6}$/); assert.match(tc.dark, /^#[0-9a-f]{6}$/);
  }
});

test('light-primary brands (electric yellow, tan, sage) use dark ink and a darker text color on light', () => {
  for (const app of ['hipowerinc', 'boxsized', 'theduganhouse']) {
    const t = withBrand(load(app)).theme;
    assert.equal(t.accentInk, '#0c0c0e', `${app} ink`);
    assert.notEqual(t.accentStrong, t.accent, `${app} accentStrong must differ from the fill`);
    assert.ok(contrast(t.accent, SURFACE_LIGHT) < 4.5, `${app} fill alone would fail as text on light`);
  }
});

test('GreenPut and BaseNative use fixed branded tabs alongside legacy themed glyphs', () => {
  assert.equal(FAVICON_LIGHT, '#000000');
  assert.equal(FAVICON_DARK, '#ffffff');
  for (const app of Object.keys(SHEET)) {
    const c = withBrand(load(app));
    const svg = faviconSvg(c);
    assert.doesNotMatch(svg, /<text|<image|font-family/, app);
    assert.match(svg, /viewBox="0 0 64 64"/, app);
    if (app === 'greenput') {
      assert.doesNotMatch(svg, /prefers-color-scheme|@media/);
      assert.ok(svg.includes(marks.greenput.small));
      assert.match(svg, /fill="#6ee7b7" stroke="#0b6b45"/);
      assert.match(svg, /color="#0c0c0e"/);
      assert.equal(svg, readFileSync(appDir(app) + '/brand/favicon.svg', 'utf8'));
      continue;
    }
    if (app === 'basenative') {
      assert.doesNotMatch(svg, /prefers-color-scheme|@media/);
      assert.ok(svg.includes(marks.basenative.small));
      assert.match(svg, /fill="#f5c518" stroke="#0c0b09"/);
      assert.match(svg, /color="#0c0b09"/);
      assert.equal(svg, readFileSync(appDir(app) + '/brand/favicon.svg', 'utf8'));
      continue;
    }
    assert.match(svg, /@media\(prefers-color-scheme:dark\)/, app);
    assert.match(svg, /\.g\{color:#000000\}/, app);
    assert.match(svg, /prefers-color-scheme:dark\)\{\.g\{color:#ffffff\}\}/, app);
    assert.doesNotMatch(svg, /<rect[^>]*width="64"[^>]*height="64"/, `${app} must be transparent`);
    const brandHex = [c.theme.accent, c.theme.accentDark, c.theme.accentStrong, c.brand.primary, c.brand.secondary].filter(Boolean).map((h) => h.toLowerCase());
    for (const hex of brandHex) {
      assert.doesNotMatch(svg.toLowerCase(), new RegExp(hex.replace('#', '#?')), `${app} favicon must not use brand color ${hex}`);
    }
  }
});

test('every mark is custom paths: no text, no fonts, no external references, fits the 64 grid', () => {
  assert.deepEqual([...MARK_KEYS].sort(), Object.keys(SHEET).sort());
  for (const [k, m] of Object.entries(marks)) {
    assert.doesNotMatch(m.body, /<text|font|href|<image|<use|<script/i, k);
    assert.match(m.body, /<(path|rect|circle)/, k);
    for (const n of m.body.match(/-?\d+(\.\d+)?/g) ?? []) assert.ok(Math.abs(Number(n)) <= 64, `${k}: ${n} off the grid`);
  }
});

test('generated assets are current: committed hashes match the SVG sources, PNGs are 1200x630 / 180x180', async () => {
  const { buildSite, sha } = await import('../../../tools/brand/lib.mjs');
  for (const app of Object.keys(SHEET)) {
    const assets = (await import(`../../../${appDir(app)}/brand/assets.generated.js`)).default;
    const { svg } = buildSite(load(app));
    for (const [k, v] of Object.entries(svg)) assert.equal(assets.hashes[k], sha(v), `${app}: ${k} is stale, run pnpm brand:build`);
    const dims = (b64) => { const b = Buffer.from(b64, 'base64'); assert.equal(b.subarray(1, 4).toString(), 'PNG'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
    assert.deepEqual(dims(assets.og.home), [1200, 630], `${app} og home`);
    assert.deepEqual(dims(assets.og.privacy), [1200, 630], `${app} og privacy`);
    assert.deepEqual(dims(assets.appleTouchIcon), [180, 180], `${app} apple-touch`);
    assert.ok(Buffer.from(assets.og.home, 'base64').length < 300 * 1024, `${app} og under 300 KB`);
    for (const f of ['og-home.png', 'og-privacy.png', 'apple-touch-icon.png', 'favicon.ico', 'favicon.svg', 'favicon-light.png', 'favicon-dark.png', 'logo-light.svg', 'logo-dark.svg']) assert.ok(existsSync(`${appDir(app)}/brand/${f}`), `${app}/${f}`);
  }
});

function pngPixels(png, side, label) {
  assert.equal(png.subarray(1, 4).toString(), 'PNG', label);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [side, side], label);
  return new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">
    <image width="${side}" height="${side}" href="data:image/png;base64,${png.toString('base64')}"/>
  </svg>`, { font: { loadSystemFonts: false } }).render().pixels;
}

test('both shipped tab PNGs use the fixed brand tile or the small themed glyph', () => {
  for (const app of Object.keys(SHEET)) {
    const site = withBrand(load(app));
    for (const [scheme, color] of [['light', '#000000'], ['dark', '#ffffff']]) {
      const file = `${appDir(app)}/brand/favicon-${scheme}.png`;
      if (app === 'greenput' || app === 'basenative') {
        const expected = new Resvg(faviconSvg(site), { fitTo: { mode: 'width', value: 32 } }).render().asPng();
        assert.ok(readFileSync(file).equals(expected), file);
        continue;
      }
      const actual = pngPixels(readFileSync(file), 32, file);
      const glyph = glyphSvg(site, { color, size: 32, small: true });
      const expected = new Resvg(glyph, { font: { loadSystemFonts: false } }).render().pixels;
      assert.ok(actual.equals(expected), `${file} should show the ${color} tab glyph on transparency`);
    }
  }
});

test('contractor install artwork and phone and desktop tiles come from the GreenPut tenant', async () => {
  const platform = 'apps/greenput-platform/workspace/apps/platform';
  const raw = load('greenput');
  const src = readFileSync(platform + '/src/brand.generated.ts', 'utf8');
  const manifest = JSON.parse(readFileSync(platform + '/public/manifest.json', 'utf8'));
  assert.equal(manifest.name, raw.name);
  assert.equal(manifest.short_name, raw.name);
  assert.deepEqual(manifest.icons.filter(icon => icon.type === 'image/svg+xml'), [
    { src: GREENPUT_FAVICON_PATH, type: 'image/svg+xml', sizes: 'any', purpose: 'any' },
  ]);
  const worker = await import('../../../apps/greenput-platform/workspace/libs/shared/design/src/favicon.generated.ts');
  assert.equal(worker.faviconLinks, GREENPUT_ICON_LINKS);
  for (const [path, name, bytes] of [
    [worker.svgPath, 'favicon.svg', Buffer.from(worker.faviconSvgBase64, 'base64')],
    [worker.icoPath, 'favicon.ico', Buffer.from(worker.faviconIcoBase64, 'base64')],
  ]) {
    assert.equal(path, name === 'favicon.svg' ? GREENPUT_FAVICON_PATH : GREENPUT_ICO_PATH);
    assert.ok(bytes.equals(readFileSync(platform + '/public' + path)), path);
    assert.ok(bytes.equals(readFileSync(appDir('greenput') + '/brand/' + name)), name);
  }
  const expected = tileSvg(withBrand(raw), { fill: 'var(--color-tint)', ink: 'var(--color-text-on-tint)' });
  assert.ok(src.includes(expected));
  for (const name of ['favicon.svg', 'favicon.ico', 'favicon-light.png', 'favicon-dark.png', 'apple-touch-icon.png', 'og-image.png']) {
    const original = name === 'og-image.png' ? 'og-home.png' : name;
    assert.ok(readFileSync(platform + '/public/' + name).equals(
      readFileSync(appDir('greenput') + '/brand/' + original)), name);
  }
  for (const [name, side, purpose] of [['icon-192', 192, 'any'], ['icon-512', 512, 'any'], ['maskable', 512, 'maskable']]) {
    const src = '/' + name + '.png';
    const icon = manifest.icons.find(item => item.src === src && item.purpose === purpose);
    assert.equal(icon?.sizes, side + 'x' + side);
    const actualPixels = pngPixels(readFileSync(platform + '/public' + src), side, name);
    if (purpose === 'any') {
      const { theme } = withBrand(raw);
      const artwork = tileSvg(withBrand(raw), { fill: theme.accent, ink: theme.accentInk, size: side });
      const expectedPixels = new Resvg(artwork, { font: { loadSystemFonts: false } }).render().pixels;
      assert.ok(actualPixels.equals(expectedPixels), name + ' matches the canonical regular install tile');
    }
  }
});

test('the GreenPut maskable install icon keeps all ink inside the manifest safe zone', () => {
  // Decode the shipped PNG at native size. Testing the source SVG alone
  // would miss an older or unrelated image in the contractor public folder.
  const bytes = readFileSync('apps/greenput-platform/workspace/apps/platform/public/maskable.png');
  const side = 512;
  const pixels = pngPixels(bytes, side, 'maskable');
  const background = pixels.readUInt32BE(0);
  let ink = 0, clipped = 0;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const rgba = pixels.readUInt32BE((y * side + x) * 4);
    assert.equal(rgba & 255, 255, 'maskable background must be opaque');
    if (rgba === background) continue;
    ink++;
    if (Math.hypot(x + 0.5 - side / 2, y + 0.5 - side / 2) > side * 0.4) clipped++;
  }
  assert.ok(ink > 0, 'missing GreenPut mark');
  assert.equal(clipped, 0, `${clipped} foreground pixels outside the safe circle`);
});

test('Worker serves the brand assets with the right types', async () => {
  const raw = load('greenput');
  const assets = (await import('../../../services/tenant-site/tenants/greenput/brand/assets.generated.js')).default;
  const site = createSite(raw, assets);
  for (const [path, file] of [[GREENPUT_FAVICON_PATH, 'favicon.svg'], [GREENPUT_ICO_PATH, 'favicon.ico']]) {
    const res = await site.fetch(new Request('https://greenput.com' + path), {});
    assert.equal(res.status, 200, path);
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(readFileSync(appDir('greenput') + '/brand/' + file)), path);
  }
  for (const [path, type] of [['/og.png', 'image/png'], ['/og/privacy.png', 'image/png'], ['/apple-touch-icon.png', 'image/png'], ['/favicon.ico', 'image/x-icon'], ['/favicon-light.png', 'image/png'], ['/favicon-dark.png', 'image/png']]) {
    const r = await site.fetch(new Request(`https://greenput.com${path}`), {});
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get('content-type'), type, path);
    assert.ok((await r.arrayBuffer()).byteLength > 100, path);
  }
  const pngSize = (b64OrBuf) => { const b = Buffer.isBuffer(b64OrBuf) ? b64OrBuf : Buffer.from(b64OrBuf, 'base64'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  const pngDims = async (path) => pngSize(Buffer.from(await (await site.fetch(new Request(`https://greenput.com${path}`), {})).arrayBuffer()));
  assert.deepEqual(await pngDims('/favicon-light.png'), [32, 32]);
  assert.deepEqual(await pngDims('/favicon-dark.png'), [32, 32]);
  assert.deepEqual(pngSize(assets.faviconLight), [32, 32]);
  assert.deepEqual(pngSize(assets.faviconDark), [32, 32]);
  const og = new Uint8Array(await (await site.fetch(new Request('https://greenput.com/og.png'), {})).arrayBuffer());
  assert.deepEqual([...og.subarray(1, 4)], [80, 78, 71]);
});

test('deriveTheme keeps light-mode text readable for a yellow primary and dark-mode text for an indigo one', () => {
  const y = deriveTheme('#facc15');
  assert.ok(contrast(y.accentStrong, '#ffffff') >= 4.5);
  const i = deriveTheme('#3730a3');
  assert.ok(contrast(i.accentDark, SURFACE_DARK) >= 4.5);
});

test('footer credit: every site but greenput.com shows the "Built on BaseNative, Grown on GreenPut" badge (T25); none uses brand.attribution; HiPowerInc (a client brand, parentLabel "") drops the DuganLabs project line', async () => {
  for (const app of Object.keys(SHEET)) {
    const raw = load(app);
    const html = await (await createSite(raw).fetch(new Request(`https://${raw.domain}/`), {})).text();
    if (raw.domain === 'greenput.com') assert.match(html, /<small class="attrib"[^>]*>Built on <a href="https:\/\/basenative\.com">BaseNative<\/a>, Grown on/, app);
    else assert.match(html, /<small class="attrib gp-badge"[^>]*>.*Built on <a href="https:\/\/basenative\.com\/\?utm_source=[^>]+>BaseNative<\/a>, Grown on <a href="https:\/\/greenput\.com\/\?utm_source=/, app);
    assert.equal(html.match(/class="attrib/g).length, 1, app);
    assert.doesNotMatch(html, /hosted on/i, app);
    assert.equal(raw.brand.attribution, undefined, app);
    if (app === 'hipowerinc') assert.doesNotMatch(html, /A <a href="https:\/\/duganlabs\.com">DuganLabs<\/a> project/);
  }
  assert.ok(validateContent({ ...load('hipowerinc'), brand: { ...load('hipowerinc').brand, attribution: { text: 'Hosted on X', links: { Y: 'https://y.com' } } } }).some((e) => e.includes('attribution')));
  assert.ok(validateContent({ ...load('hipowerinc'), brand: { ...load('hipowerinc').brand, attribution: { text: 'Hosted on X', links: { X: 'javascript:1' } } } }).some((e) => e.includes('attribution')));
});

test('all site favicons use a 16-grid glyph with at most two paths', () => {
  assert.deepEqual(MARK_KEYS.filter((k) => marks[k].small).sort(), Object.keys(SHEET).sort());
  for (const app of Object.keys(SHEET)) {
    const c = withBrand(load(app));
    const fav = faviconSvg(c);
    assert.equal(hasSmallMark(c), true, app);
    assert.ok(fav.includes(`transform="scale(${64 / SMALL_GRID})"`), `${app} favicon uses the small glyph`);
    assert.equal(glyphSvg(c, { size: 64 }).includes('scale('), false, `${app} full glyph is unchanged`);
    assert.equal(tileSvg(c, { fill: '#000', ink: '#fff', size: 64 }).includes(`scale(${64 / SMALL_GRID})`), false, `${app} tile keeps the full mark`);
    const small = marks[app].small;
    assert.doesNotMatch(small, /<text|font|href|<image|<use|<script|opacity/i, app);
    assert.ok((small.match(/<path/g) ?? []).length <= 2, `${app}: at most 2 shapes`);
    for (const n of small.match(/-?\d+(\.\d+)?/g) ?? []) {
      assert.ok(Number(n) >= 0 && Number(n) <= SMALL_GRID, `${app}: ${n} off the 16 grid`);
      assert.equal(Number(n), Math.round(Number(n)), `${app}: ${n} is not pixel-snapped`);
    }
    if (app !== 'greenput' && app !== 'basenative') assert.match(fav, /\.g\{color:#000000\}@media\(prefers-color-scheme:dark\)\{\.g\{color:#ffffff\}\}/, app);
    assert.match(glyphSvg(c, { color: '#ffffff', size: 32, small: true }), /color="#ffffff"/, app);
  }
  // The browser can choose the tab-sized glyph directly from the ICO.
  for (const app of Object.keys(SHEET)) {
    const ico = readFileSync(`${appDir(app)}/brand/favicon.ico`);
    assert.equal(ico.readUInt16LE(4), 3, `${app} ICO entries`);
    assert.deepEqual([ico[6], ico[22], ico[38]], [16, 32, 48], `${app} ICO widths`);
  }
});

test('accent-strong text on its own soft tint (Private pill, status chips) is at least 4.5:1, light and dark, for every site (basenative T15, F11)', () => {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (v) => '#' + v.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
  const tint = (fg, bg, a) => hex(rgb(fg).map((v, i) => a * v + (1 - a) * rgb(bg)[i]));
  for (const app of Object.keys(SHEET)) {
    const t = withBrand(load(app)).theme;
    for (const bg of [SURFACE_LIGHT, CARD_LIGHT]) assert.ok(contrast(t.accentStrong, tint(t.accentStrong, bg, 0.1)) >= 4.5, app + ' accent-strong on accent-soft (light) over ' + bg + ': ' + contrast(t.accentStrong, tint(t.accentStrong, bg, 0.1)).toFixed(2));
    for (const bg of [SURFACE_DARK, CARD_DARK]) assert.ok(contrast(t.accentStrongDark, tint(t.accentStrongDark, bg, 0.16)) >= 4.5, app + ' accent-strong on accent-soft (dark) over ' + bg + ': ' + contrast(t.accentStrongDark, tint(t.accentStrongDark, bg, 0.16)).toFixed(2));
  }
});
