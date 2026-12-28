import test from 'node:test';
import assert from 'node:assert/strict';
import { requestAccountToken } from '../src/governance.js';

test('the account request form reads exactly one host nonce, separate from the permission stamp', () => {
  const read = cookie => requestAccountToken(new Request('https://account.example.test/requests', {
    headers: cookie ? { cookie } : {},
  }));
  const nonce = 'abcdef01'.repeat(4);
  const cookie = '__Host-account-form=' + nonce;
  assert.equal(read('other=1; ' + cookie + '; theme=light'), nonce);
  for (const invalid of [null, 'other=' + nonce, cookie + '; ' + cookie, cookie + '; __Host-account-form=',
    cookie.slice(0, -1), cookie + '0', cookie + nonce, '__Host-account-form=' + nonce.toUpperCase()]) {
    assert.equal(read(invalid), null);
  }
});
