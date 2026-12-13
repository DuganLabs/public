import test from 'node:test';
import assert from 'node:assert/strict';
import { PASSKEY_STORE_METHODS, assertPasskeyStore, memoryPasskeyStore } from '../src/auth-store.js';

test('assertPasskeyStore names every missing method', () => {
  assert.throws(() => assertPasskeyStore({ listPasskeys() {} }), /savePasskey, updateCounter, createChallenge, consumeChallenge/);
  assert.throws(() => assertPasskeyStore(null), /missing/);
  const full = Object.fromEntries(PASSKEY_STORE_METHODS.map((m) => [m, () => {}]));
  assert.equal(assertPasskeyStore(full), full);
});

test('challenges are single-use, purpose-bound and expire', async () => {
  let t = 1000;
  const s = memoryPasskeyStore({ now: () => t, ttlMs: 100 });
  const c = await s.createChallenge('login');
  assert.match(c, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await s.consumeChallenge(c, 'login'), true);
  assert.equal(await s.consumeChallenge(c, 'login'), false);
  assert.equal(await s.consumeChallenge(await s.createChallenge('register'), 'login'), false);
  const late = await s.createChallenge('login');
  t += 101;
  assert.equal(await s.consumeChallenge(late, 'login'), false);
});

test('passkeys are scoped by rpId and sign counters only move forward', async () => {
  const s = memoryPasskeyStore();
  await s.savePasskey({ id: 'a', publicKey: 'pk', rpId: 'private.example.com' });
  await s.savePasskey({ id: 'b', publicKey: 'pk', rpId: 'other.example.com' });
  assert.deepEqual((await s.listPasskeys('private.example.com')).map((p) => p.id), ['a']);
  assert.equal((await s.listPasskeys()).length, 2);
  assert.equal(await s.updateCounter('a', 0), true);
  assert.equal(await s.updateCounter('a', 5), true);
  assert.equal(await s.updateCounter('a', 5), false);
  assert.equal(await s.updateCounter('a', 3), false);
  assert.equal(await s.updateCounter('missing', 9), false);
  await assert.rejects(() => s.savePasskey({ id: 'c' }), /publicKey/);
});
