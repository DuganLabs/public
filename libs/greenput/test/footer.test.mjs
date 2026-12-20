import test from 'node:test';
import assert from 'node:assert/strict';
import { Raw } from '@duganlabs/basenative';
import { CREDIT_TEXT, CREDIT_LINKS, footerCredit } from '../src/footer.js';

test('the footer credit is exactly "Built on BaseNative, Grown on GreenPut"', () => {
  assert.equal(CREDIT_TEXT, 'Built on BaseNative, Grown on GreenPut');
  assert.deepEqual({ ...CREDIT_LINKS }, { BaseNative: 'https://basenative.com', GreenPut: 'https://greenput.com' });
});

test('footerCredit renders through the BaseNative creditLine primitive (greenput -> basenative)', () => {
  const out = footerCredit();
  assert.ok(out instanceof Raw, 'returns a BaseNative Raw');
  assert.equal(out.toString(), '<small class="attrib" data-bn="badge" data-variant="attrib">Built on <a href="https://basenative.com">BaseNative</a>, Grown on <a href="https://greenput.com">GreenPut</a></small>');
  assert.equal(out.toString().replace(/<[^>]+>/g, ''), CREDIT_TEXT);
});
