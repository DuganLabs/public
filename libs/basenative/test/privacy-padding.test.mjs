// Shared /privacy and /terms use <main class="wrap prose">. The .prose shorthand
// padding used to reset the inline padding that .wrap provides, so legal text
// touched the viewport edges on phones. Keep .prose on block padding only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { privacy, terms } from '../src/render.js';
import { CSS } from '../src/styles.js';
import { withBrand } from '../src/brand.js';

const site = withBrand({ name: 'Example', domain: 'example.com', source: 'example', brand: { primary: '#1d6b4f', mark: 'greenput' } });

test('privacy and terms share the wrap prose main', () => {
  for (const page of [privacy, terms]) {
    const doc = String(page(site, { nonce: 'abc' }));
    assert.match(doc, /<main id="main" tabindex="-1" class="wrap prose">/);
  }
});

test('.prose sets block padding only so .wrap keeps its inline padding', () => {
  const prose = CSS.match(/(?:^|[}\n])\.prose\{([^}]*)\}/);
  assert.ok(prose, '.prose rule exists');
  assert.match(prose[1], /padding-block:/);
  assert.doesNotMatch(prose[1], /(^|;)\s*padding(-inline)?\s*:/);
  assert.match(CSS, /\.wrap\{[^}]*padding-inline:/);
});