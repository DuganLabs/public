// Generic UI and runtime moved from libs/coming-soon in P2 (byte parity for all
// 11 sites is proven by libs/coming-soon/test/parity.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { layout, monogram, ERRORS, CONSENT_VERSION, OWNER_PATHS, mountPaths } from '../src/render.js';
import { CSS } from '../src/styles.js';
import { withBrand, validateBrand, deriveTheme, contrast, inkFor } from '../src/brand.js';
import { marks, MARK_KEYS } from '../src/marks/index.js';
import { hasMark, inlineMark, faviconSvg } from '../src/logo.js';
import { icons, icon } from '../src/icons.js';
import { baseSecurityHeaders, htmlHeaders, withNoTransform } from '../src/headers.js';
import * as root from '../src/index.js';

const site = withBrand({ name: 'Example <Co>', domain: 'example.com', source: 'example', brand: { primary: '#1d6b4f', mark: 'greenput' } });

test('layout renders an escaped, nonce-bound document with the shared stylesheet', () => {
  const doc = String(layout(site, { title: 'Hi & bye', description: 'd', nonce: 'abc', body: '' }));
  assert.match(doc, /^<!doctype html>/i);
  assert.match(doc, /<title>Hi &amp; bye<\/title>/);
  assert.match(doc, /<style nonce="abc">/);
  assert.ok(doc.includes(CSS.slice(0, 200)) || /\*,\*::before/.test(doc), 'inlines the kit CSS');
  assert.equal(monogram({ name: '9 Lives' }), '9');
  assert.equal(CONSENT_VERSION, 'v1');
  assert.ok(ERRORS && typeof ERRORS === 'object' && Object.keys(ERRORS).length > 0);
  assert.equal(mountPaths('/owner').hub.startsWith('/owner'), true);
  assert.equal(OWNER_PATHS.login, '/login');
});

test('brand: themes derive with readable ink and validation catches bad input', () => {
  const theme = deriveTheme('#ffe600');
  assert.ok(contrast(theme.accent, theme.accentInk ?? inkFor(theme.accent)) >= 4.5);
  assert.deepEqual(validateBrand({ primary: '#1d6b4f', mark: 'greenput', description: 'A valid brand description for tests.' }), []);
  assert.ok(validateBrand({ primary: 'green' }).length > 0);
  assert.ok(validateBrand({ primary: '#1d6b4f', mark: 'greenput', description: 'A valid brand description for tests.', attribution: { text: 'Built on X', links: { Y: 'https://y.example.com' } } }).length > 0);
});

test('marks, logo and icons render for every site mark', () => {
  assert.equal(MARK_KEYS.length, 11);
  for (const k of MARK_KEYS) assert.ok(marks[k], k);
  assert.equal(hasMark(site), true);
  assert.match(String(inlineMark(site)), /<svg/);
  assert.match(faviconSvg(site), /^<svg/);
  assert.match(icon('spark', 16), /<svg/);
  assert.equal(icon('no-such-icon', 16), icons.spark(16), 'unknown icons fall back to spark');
});

test('security headers: strict CSP with nonces, no script by default', () => {
  assert.equal(baseSecurityHeaders()['x-content-type-options'], 'nosniff');
  const h = htmlHeaders('N');
  assert.match(h['content-security-policy'], /script-src 'none'/);
  assert.match(h['content-security-policy'], /style-src 'nonce-N'/);
  assert.match(h['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(htmlHeaders('N', { allowTurnstile: true })['content-security-policy'], /script-src 'nonce-N' https:\/\/challenges\.cloudflare\.com/);
  assert.match(htmlHeaders('N', { analytics: true })['content-security-policy'], /connect-src 'self' https:\/\/cloudflareinsights\.com/);
  assert.equal(withNoTransform('public, max-age=60'), 'public, max-age=60, no-transform');
  assert.equal(withNoTransform('no-transform'), 'no-transform');
  assert.equal(withNoTransform(undefined), 'no-transform');
});

test('the package root exposes the shared surface', () => {
  for (const name of ['html', 'esc', 'pageShell', 'creditLine', 'tokensCss', 'memoryPasskeyStore', 'htmlHeaders', 'layout', 'CSS', 'withBrand', 'requireOwner', 'createPrivateGate', 'verifyWebAuthnAssertion', 'signOwnerSession']) {
    assert.equal(typeof root[name] === 'function' || typeof root[name] === 'string', true, name);
  }
});
