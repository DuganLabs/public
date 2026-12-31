// node --test libs/basenative/test/t278216-brand-ring.test.mjs
// basenative T278216 (final Option D polish card): optional per-brand brand.ring (#rrggbb) override for the light-mode
// 1px ring. Omitted, output is byte-identical; set, it replaces the computed light ring (dark stays transparent).
// validateBrand fails the build on a non-#rrggbb value, < 3:1 on the light page #fbfbfa or card #ffffff, OKLCH hue drift
// > +-5 deg from brand.primary, or a redundant override on a brand whose fill already passes 3:1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layout } from '../src/render.js';
import { withBrand, validateBrand, deriveTheme, contrast, hueDelta, HUE_GATE, SURFACE_LIGHT, CARD_LIGHT } from '../src/brand.js';
import { appDir } from '../../../tools/deploy/app-dir.mjs';
import { hueDelta as independentHueDelta } from '../../../tools/brand/color-metrics.mjs';

const load = (a) => JSON.parse(readFileSync(appDir(a) + '/content.json', 'utf8'));
const withYellow = (raw) => ({ ...raw, brand: { ...raw.brand, primary: '#f5c518', secondary: undefined } });
const yellow = withYellow(load('basenative'));
const withRing = (raw, ring) => ({ ...raw, brand: { ...raw.brand, ...(ring === undefined ? {} : { ring }) } });
const ringErrors = (brand) => validateBrand(brand).filter((e) => e.includes('brand.ring'));

const vars = (block) => Object.fromEntries([...block.matchAll(/(--[a-z-]+):([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));
function rendered(raw) {
  const html = String(layout(withBrand(raw), { title: 'T', description: 'd', nonce: 'abc', body: '' }));
  const light = html.match(/:root\{(--accent:[^}]*)\}/)?.[1];
  const dark = html.match(/prefers-color-scheme:dark\)\{:root\{(--accent:[^}]*)\}/)?.[1];
  assert.ok(light && dark, 'theme variables missing from the page');
  return { html, light: vars(light), dark: vars(dark) };
}

test('hue gate is the existing +-5 deg OKLCH gate and brand.js hueDelta matches color-metrics.mjs', () => {
  assert.equal(HUE_GATE, 5);
  for (const [a, b] of [['#f5c518', '#b28d00'], ['#f5c518', '#3b6fb5'], ['#ffe600', '#a39300'], ['#c8102e', '#f25770']]) {
    assert.ok(Math.abs(hueDelta(a, b) - independentHueDelta(a, b)) < 1e-9, a + ' ' + b);
  }
});

test('omitted: computed rings stay byte-identical (BaseNative and the yellow fixture #b28d00, HiPowerInc #a39300, none for contrasting fills)', () => {
  assert.equal(deriveTheme('#f5c518').accentRing, '#b28d00');
  assert.equal(deriveTheme('#ffe600').accentRing, '#a39300');
  assert.equal('accentRing' in deriveTheme('#0b6b45'), false);
  for (const [app, raw, ring] of [
    ['yellow fixture', yellow, '#b28d00'], ['hipowerinc', load('hipowerinc'), '#a39300'],
    ['basenative', load('basenative'), '#b28d00'], ['greenput', load('greenput'), 'transparent'],
  ]) {
    assert.equal(raw.brand.ring, undefined, app + ': no existing content.json sets brand.ring');
    assert.deepEqual(validateBrand(raw.brand), [], app);
    assert.equal(JSON.stringify(deriveTheme(raw.brand.primary, raw.brand.secondary, undefined)), JSON.stringify(deriveTheme(raw.brand.primary, raw.brand.secondary)), app);
    assert.equal(JSON.stringify(withBrand(raw)), JSON.stringify(withBrand(withRing(raw))), app);
    const r = rendered(raw);
    assert.equal(r.light['--accent-ring'], ring, app + ' light');
    assert.equal(r.dark['--accent-ring'], 'transparent', app + ' dark');
  }
});

test('valid override: uppercase is normalised to lowercase and replaces the light --accent-ring; dark stays transparent', () => {
  for (const [app, source, upper, lower] of [['yellow fixture', yellow, '#AD8900', '#ad8900'], ['hipowerinc', load('hipowerinc'), '#A08F00', '#a08f00']]) {
    const raw = withRing(source, upper);
    assert.deepEqual(validateBrand(raw.brand), [], app);
    const base = deriveTheme(raw.brand.primary, raw.brand.secondary);
    const t = withBrand(raw).theme;
    assert.equal(t.accentRing, lower, app);
    assert.deepEqual({ ...t, accentRing: undefined }, { ...base, accentRing: undefined }, app + ': only the ring changes');
    const r = rendered(raw);
    assert.equal(r.light['--accent-ring'], lower, app + ' light');
    assert.equal(r.dark['--accent-ring'], 'transparent', app + ' dark');
    assert.ok(contrast(lower, SURFACE_LIGHT) >= 3 && contrast(lower, CARD_LIGHT) >= 3);
  }
});

test('bad hex: non-hex, missing #, 3-digit, 8-digit, invalid chars and non-strings are hard errors naming brand.ring', () => {
  const { brand } = yellow;
  for (const bad of ['gold', 'ad8900', '#abc', '#ad8900ff', '#ad890g', '#ad890', '', 123, null, true, ['#ad8900'], { hex: '#ad8900' }]) {
    const errs = ringErrors({ ...brand, ring: bad });
    assert.equal(errs.length, 1, JSON.stringify(bad) + ': ' + JSON.stringify(errs));
    assert.match(errs[0], /^brand\.ring: #rrggbb/);
    // An invalid value is never painted: the computed ring stays.
    assert.equal(deriveTheme(brand.primary, brand.secondary, bad).accentRing, '#b28d00', JSON.stringify(bad));
  }
});

test('< 3:1: an override below 3:1 on the light page or card is a hard error', () => {
  const { brand } = yellow;
  for (const weak of ['#c9a200', '#d4af37', '#f5c518']) {
    assert.ok(contrast(weak, SURFACE_LIGHT) < 3 && contrast(weak, CARD_LIGHT) < 3, weak);
    const errs = ringErrors({ ...brand, ring: weak });
    assert.ok(errs.some((e) => e.includes('brand.ring (' + weak + ')') && e.includes(SURFACE_LIGHT) && e.includes(CARD_LIGHT) && e.includes('>= 3:1')), weak + ': ' + JSON.stringify(errs));
  }
});

test('OKLCH hue gate: an override more than +-5 deg from brand.primary is a hard error', () => {
  const { brand } = yellow;
  const off = '#3b6fb5';
  assert.ok(hueDelta(brand.primary, off) > HUE_GATE);
  assert.ok(contrast(off, SURFACE_LIGHT) >= 3);
  const errs = ringErrors({ ...brand, ring: off });
  assert.ok(errs.some((e) => e.includes('brand.ring (' + off + ')') && e.includes('OKLCH hue') && e.includes('+-5 deg')), JSON.stringify(errs));
  // Inside the gate passes.
  assert.deepEqual(ringErrors({ ...brand, ring: '#ad8900' }), []);
});

test('redundant: an override on a brand whose fill already passes 3:1 is a hard error', () => {
  for (const app of ['t4bs', 'greenput', 'duganlabs', 'boxsized']) {
    const raw = load(app);
    assert.ok(contrast(deriveTheme(raw.brand.primary, raw.brand.secondary).accentFill, SURFACE_LIGHT) >= 3, app);
    const errs = ringErrors({ ...raw.brand, ring: raw.brand.primary });
    assert.ok(errs.some((e) => e.startsWith('brand.ring: redundant override')), app + ': ' + JSON.stringify(errs));
  }
  assert.deepEqual(ringErrors({ ...yellow.brand, ring: '#ad8900' }), []);
  assert.deepEqual(ringErrors({ ...load('hipowerinc').brand, ring: '#a08f00' }), []);
});
