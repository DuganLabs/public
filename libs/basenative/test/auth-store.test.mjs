import test from 'node:test';
import assert from 'node:assert/strict';
import { PASSKEY_STORE_METHODS, assertPasskeyStore, memoryPasskeyStore } from '../src/auth-store.js';

test('assertPasskeyStore names every missing method', () => {
  assert.throws(() => assertPasskeyStore({ listPasskeys() {} }), /savePasskey, updateCounter, createChallenge, consumeChallenge/);
  assert.throws(() => assertPasskeyStore(null), /missing/);
  const full = Object.fromEntries(PASSKEY_STORE_METHODS.map((m) => [m, () => {}]));
  assert.equal(assertPasskeyStore(full), full);
});

test('challenges are single-use and bound to purpose, rpId and expiry', async () => {
  // One injected clock for the store and for every expiry (never Date.now(): a slow runner
  // between the two reads made c4 outlive the 101ms step and consume() returned true).
  let t = Date.parse('2026-12-01T00:00:00.000Z');
  const soon = (ms) => new Date(t + ms).toISOString();
  const s = memoryPasskeyStore({ now: () => t });
  assert.equal(await s.createChallenge({ challenge: 'c1', purpose: 'login', rpId: 'private.example.com', expiresAt: soon(60_000) }), true);
  assert.equal(await s.consumeChallenge({ challenge: 'c1', purpose: 'login', rpId: 'private.example.com' }), true);
  assert.equal(await s.consumeChallenge({ challenge: 'c1', purpose: 'login', rpId: 'private.example.com' }), false);
  await s.createChallenge({ challenge: 'c2', purpose: 'register', email: 'o@example.com', rpId: 'private.example.com', expiresAt: soon(60_000) });
  assert.equal(await s.consumeChallenge({ challenge: 'c2', purpose: 'login', rpId: 'private.example.com' }), false);
  await s.createChallenge({ challenge: 'c3', purpose: 'login', rpId: 'private.example.com', expiresAt: soon(60_000) });
  assert.equal(await s.consumeChallenge({ challenge: 'c3', purpose: 'login', rpId: 'other.example.com' }), false);
  await s.createChallenge({ challenge: 'c4', purpose: 'login', rpId: 'private.example.com', expiresAt: soon(100) });
  t += 101;
  assert.equal(await s.consumeChallenge({ challenge: 'c4', purpose: 'login', rpId: 'private.example.com' }), false);
  assert.equal(await s.createChallenge({ challenge: 'c5', purpose: 'login', rpId: 'x', expiresAt: 'never' }), false);
});

test('passkeys use the stored row shape and sign counters only move forward', async () => {
  const s = memoryPasskeyStore();
  assert.equal(await s.savePasskey({ credentialId: 'a', email: 'o@example.com', publicKeySpki: 'pk', label: 'Mac @private.example.com', rpId: 'private.example.com' }), true);
  assert.equal(await s.savePasskey({ credentialId: 'b' }), false);
  const [row] = await s.listPasskeys();
  assert.deepEqual(row, { credential_id: 'a', email: 'o@example.com', handle: '', label: 'Mac @private.example.com', rp_id: 'private.example.com', public_key_spki: 'pk', alg: -7, counter: 0 });
  const counter = async () => (await s.listPasskeys())[0].counter;
  await s.updateCounter({ credentialId: 'a', counter: 5, rpId: 'private.example.com' });
  assert.equal(await counter(), 5);
  await s.updateCounter({ credentialId: 'a', counter: 3 });
  assert.equal(await counter(), 5);
  await s.updateCounter({ credentialId: 'missing', counter: 9 });
  assert.equal((await s.listPasskeys()).length, 1);
});
