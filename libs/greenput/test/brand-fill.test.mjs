// Brand fill contrast (basenative F6; cards boxsized T5, hipowerinc T7, theduganhouse T5): a filled primary control is visible
// against the page in both schemes, on all 11 brands. Rendered through createTenant, measured with tools/brand/color-metrics.mjs
// (independent math: it does not import brand.js, so a bug in deriveTheme cannot hide from these checks).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTenant as createSite } from '../src/tenant.js';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';
import { SURFACE, wcag, deltaE2000, hueDelta } from '../../../tools/brand/color-metrics.mjs';

const load = (a) => JSON.parse(readFileSync(appDir(a) + '/content.json', 'utf8'));
// Brands whose Dec 5 sheet fill cannot reach 3:1 within DeltaE2000 10 of the sheet colour keep the fill and take a 1px ring
// at 3:1 (F6 design AC 1). The PR names them; adding or dropping one here is a deliberate, reviewed change.
const RING_FALLBACK = ['basenative', 'hipowerinc'];
// Brands whose fill moves (OKLCH lightness only) to reach 3:1 inside the fidelity gate.
const FILL_MOVED = ['boxsized', 'theduganhouse'];

const vars = (block) => Object.fromEntries([...block.matchAll(/(--[a-z-]+):([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));
async function rendered(app) {
  const raw = load(app);
  const assets = (await import('../../../' + appDir(app) + '/brand/assets.generated.js')).default;
  const html = await (await createSite(raw, assets).fetch(new Request('https://' + raw.domain + '/'), {})).text();
  const light = html.match(/:root\{(--accent:[^}]*)\}/)?.[1];
  const dark = html.match(/prefers-color-scheme:dark\)\{:root\{(--accent:[^}]*)\}/)?.[1];
  assert.ok(light && dark, app + ': theme variables missing from the page');
  return { raw, html, light: vars(light), dark: vars(dark) };
}
const fillOf = (v) => v['--accent-fill'] ?? v['--accent'];
const ringOf = (v) => (v['--accent-ring'] && v['--accent-ring'] !== 'transparent' ? v['--accent-ring'] : null);

test('every filled primary reaches 3:1 against the page, or carries a 3:1 ring (WCAG 1.4.11), light and dark, all 11 brands', async () => {
  const apps = siteNames();
  assert.equal(apps.length, 11);
  for (const app of apps) {
    const { light, dark } = await rendered(app);
    for (const [scheme, v] of [['light', light], ['dark', dark]]) {
      const fill = fillOf(v);
      const ring = ringOf(v);
      const surfaces = SURFACE[scheme];
      const fillOk = surfaces.every((bg) => wcag(fill, bg) >= 3);
      const ringOk = ring !== null && surfaces.every((bg) => wcag(ring, bg) >= 3);
      assert.ok(fillOk || ringOk, app + ' ' + scheme + ': fill ' + fill + ' is ' + Math.min(...surfaces.map((bg) => wcag(fill, bg))).toFixed(2) + ':1 on the page and has no 3:1 ring');
    }
  }
});

test('label ink on the fill stays at 4.5:1, and the mark tile ink still reads on the sheet colour', async () => {
  for (const app of siteNames()) {
    const { light, dark } = await rendered(app);
    for (const [scheme, v] of [['light', light], ['dark', dark]]) {
      assert.ok(wcag(v['--accent-ink'], fillOf(v)) >= 4.5, app + ' ' + scheme + ' ink on fill');
      assert.ok(wcag(v['--accent-ink'], v['--accent']) >= 4.5, app + ' ' + scheme + ' ink on the mark tile (--accent)');
    }
  }
});

test('brand fidelity (design AC 3): moved fill within DeltaE2000 10 and hue 5 deg of the Dec 5 sheet colour; a ring is used only when no such fill exists', async () => {
  for (const app of siteNames()) {
    const { raw, light, dark } = await rendered(app);
    const sheet = raw.brand.primary.toLowerCase();
    const fill = fillOf(light);
    const ring = ringOf(light);
    assert.ok(hueDelta(sheet, fill) <= 5, app + ' fill hue drift ' + hueDelta(sheet, fill).toFixed(2));
    assert.ok(deltaE2000(sheet, fill) <= 10, app + ' fill DeltaE2000 ' + deltaE2000(sheet, fill).toFixed(1));
    if (ring) {
      assert.equal(fill, sheet, app + ': a ringed brand keeps the sheet fill');
      assert.ok(hueDelta(sheet, ring) <= 5, app + ' ring hue drift ' + hueDelta(sheet, ring).toFixed(2));
      assert.ok(deltaE2000(sheet, ring) > 10, app + ': the ring is only for brands whose 3:1 fill would leave DeltaE2000 10 (got ' + deltaE2000(sheet, ring).toFixed(1) + ')');
    }
    assert.equal(ringOf(dark), null, app + ': dark needs no ring (accentDark is already >= 4.5:1)');
    assert.deepEqual(RING_FALLBACK.includes(app), ring !== null, app + ': ring fallback list');
    assert.deepEqual(FILL_MOVED.includes(app), fill !== sheet, app + ': moved-fill list');
  }
});

test('the button paints the fill and the ring: .btn uses --accent-fill and --accent-ring, hover never lightens the fill', async () => {
  const { html } = await rendered('hipowerinc');
  assert.match(html, /\.btn\{[^}]*background:var\(--accent-fill,var\(--color-tint\)\);color:var\(--color-text-on-tint\)/);
  assert.match(html, /\.btn\{[^}]*border:1px solid var\(--accent-ring,var\(--color-tint-ring,transparent\)\)/);
  assert.match(html, /\.btn:hover:not\(\[disabled\]\)\{filter:brightness\(\.92\)\}/);
  assert.doesNotMatch(html, /\.btn:hover:not\(\[disabled\]\)\{filter:brightness\(1\.0\d\)\}/);
});
