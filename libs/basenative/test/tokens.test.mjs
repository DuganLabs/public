import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKENS, tokensCss, contrast } from '../src/tokens.js';

test('tokensCss emits --bn-* tokens, kit aliases and a dark scheme', () => {
  const css = tokensCss();
  assert.match(css, /^:root\{--bn-bg:#fbfbfa;/);
  assert.match(css, /--bn-accent-ink:#ffffff/);
  assert.match(css, /--control-border:var\(--bn-border\)/);
  assert.match(css, /--radius:var\(--bn-radius\)/);
  assert.match(css, /@media \(prefers-color-scheme:dark\)\{:root\{--bn-bg:#0b0c0e;/);
});

test('every default text color reaches WCAG AA on its background', () => {
  for (const s of [TOKENS.light, { ...TOKENS.light, ...TOKENS.dark }]) {
    for (const k of ['fg', 'muted', 'faint']) assert.ok(contrast(s[k], s.bg) >= 4.5, `${k} on bg`);
  }
  assert.ok(contrast(TOKENS.light.accentInk, TOKENS.light.accent) >= 4.5);
});

test('accent override is validated and contrast-checked', () => {
  assert.match(tokensCss({ accent: '#ffe600', accentInk: '#000000' }), /--bn-accent:#ffe600/);
  assert.throws(() => tokensCss({ accent: '#ffe600' }), /WCAG AA/);
  assert.throws(() => tokensCss({ accent: 'yellow' }), /#rrggbb/);
  assert.throws(() => tokensCss({ accentInk: '#fff' }), /#rrggbb/);
});

test('contrast matches the WCAG extremes', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});
