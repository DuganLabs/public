import test from 'node:test';
import assert from 'node:assert/strict';
import { pageShell, creditLine } from '../src/shell.js';
import { html } from '../src/escape.js';

test('pageShell renders an accessible document with escaped title and footer slot', () => {
  const doc = pageShell({ title: 'A & B', description: 'd"x', css: 'body{margin:0}', main: html`<h1>Hi</h1>`, footer: html`<p>f</p>`, noindex: true });
  assert.ok(doc.startsWith('<!doctype html>'));
  assert.match(doc, /<html lang="en">/);
  assert.match(doc, /<title>A &amp; B<\/title>/);
  assert.match(doc, /content="d&quot;x"/);
  assert.match(doc, /<meta name="robots" content="noindex">/);
  assert.match(doc, /<style>body\{margin:0\}<\/style>/);
  assert.match(doc, /<a class="skip" href="#main">Skip to content<\/a><main id="main" tabindex="-1"><h1>Hi<\/h1><\/main>/);
  assert.match(doc, /<footer class="foot" data-bn="site-footer" data-variant="default"><p>f<\/p><\/footer>/);
});

test('pageShell escapes plain-string slots, omits empty footer, rejects bad input', () => {
  const doc = pageShell({ title: 't', main: '<script>x</script>' });
  assert.match(doc, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.doesNotMatch(doc, /<footer/);
  assert.doesNotMatch(doc, /robots/);
  assert.throws(() => pageShell({ title: ' ' }), /title/);
  assert.throws(() => pageShell({ title: 't', css: 'a{}</style><script>' }), /<\/style/);
});

test('creditLine links each label in order and validates input', () => {
  const out = creditLine({ text: 'Built on X, Grown on Y', links: { Y: 'https://y.example.com', X: 'https://x.example.com' } }).toString();
  assert.equal(out, '<small class="attrib" data-bn="badge" data-variant="attrib">Built on <a href="https://x.example.com">X</a>, Grown on <a href="https://y.example.com">Y</a></small>');
  assert.equal(creditLine({ text: 'a<b' }).toString(), '<small class="attrib" data-bn="badge" data-variant="attrib">a&lt;b</small>');
  assert.throws(() => creditLine({ text: 'Built on X', links: { Z: 'https://z.example.com' } }), /must appear/);
  assert.throws(() => creditLine({ text: 'Built on X', links: { X: 'javascript:alert(1)' } }), /https/);
  assert.throws(() => creditLine({ text: '' }), /1-80/);
});
