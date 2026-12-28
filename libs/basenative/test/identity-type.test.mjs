import test from 'node:test';
import assert from 'node:assert/strict';
import { brandTypeTokens } from '../src/identity.js';
import { emitBrandCss } from '../src/brand.js';
import { MARK_KEYS } from '../src/marks/index.js';
import { CSS } from '../src/styles.js';

const keys = ['font-family-wordmark', 'font-wordmark-weight', 'font-wordmark-tracking', 'font-wordmark-style', 'font-family-hero', 'font-hero-weight', 'font-hero-tracking'];

test('known marks select eleven distinct closed domain type identities', () => {
  const seen = new Set();
  for (const mark of MARK_KEYS) {
    const declaration = brandTypeTokens(mark);
    const properties = declaration.split(';').filter(Boolean).map(s => s.split(':')[0]);
    assert.deepEqual(properties, keys.map(k => '--' + k));
    assert.ok(!seen.has(declaration), mark);
    assert.doesNotMatch(declaration, /[{}<>]|url\(/);
    seen.add(declaration);
    const css = emitBrandCss({ mark, primary: '#0b6b45', description: 'Synthetic brand typography test fixture.' }, mark);
    const fallback = emitBrandCss({ mark: 'unknown', primary: '#0b6b45', description: 'Synthetic brand typography test fixture.' }, mark);
    assert.equal(css.replace(/^  --font-[^\n]+\n/gm, ''), fallback, 'only identity tokens may differ');
    for (const key of keys) assert.match(css, new RegExp('^  --' + key + ': ', 'm'));
  }
  assert.equal(seen.size, 11);
  for (const unknown of ['unknown', '__proto__', 'constructor', 'x; font-family:bad', undefined, null, {}]) {
    assert.equal(brandTypeTokens(unknown), '');
  }
});

test('canonical shared wordmarks use domain typography without changing body typography', () => {
  assert.match(CSS, /\.brand\{[^}]+font-family:var\(--font-family-wordmark,var\(--font-family-display\)\)/);
  assert.match(CSS, /\.brand\{[^}]+font-weight:var\(--font-wordmark-weight,700\)/);
  assert.match(CSS, /\.brand\{[^}]+font-style:var\(--font-wordmark-style,normal\)/);
  assert.match(CSS, /\.nav \.brand\{max-inline-size:100%;overflow-wrap:anywhere\}/);
  assert.match(CSS, /body\{[^}]+font:var\(--font-body\)/);
});
