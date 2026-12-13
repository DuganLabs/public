import test from 'node:test';
import assert from 'node:assert/strict';
import { esc, raw, html, Raw } from '../src/escape.js';

test('esc escapes the five HTML specials and nullish values', () => {
  assert.equal(esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(0), '0');
});

test('html escapes interpolations, keeps Raw, joins arrays and drops false/null', () => {
  const out = html`<p>${'<b>'}${raw('<i>ok</i>')}${['<', raw('<br>')]}${false}${null}</p>`;
  assert.ok(out instanceof Raw);
  assert.equal(out.toString(), '<p>&lt;b&gt;<i>ok</i>&lt;<br></p>');
});

test('raw is idempotent', () => {
  const r = raw('<x>');
  assert.equal(raw(r), r);
});
