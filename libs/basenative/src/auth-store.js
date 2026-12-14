// Owner passkey storage contract (ADR 0008). The owner login
// (libs/basenative/src/auth/) talks only to this interface; each host supplies an
// adapter (the DuganLabs sites use one backed by their LEADS binding). Shapes:
//
//   listPasskeys()                     -> [{ credential_id, email, handle, label, rp_id, public_key_spki, alg, counter }]
//   savePasskey({ credentialId, email, publicKeySpki, alg, counter, label, rpId })   -> boolean (saved)
//   updateCounter({ credentialId, counter, rpId })                                   -> void
//   createChallenge({ challenge, purpose, email?, rpId, expiresAt })                 -> boolean (stored)
//   consumeChallenge({ challenge, purpose, rpId })    -> boolean (true once, unexpired, same purpose and rpId)
//
// The caller mints the challenge (randomChallenge in auth/webauthn.js) and its ISO
// expiresAt. This file stays outside auth/ on purpose: adapters implement it
// without touching the protected login code.
export const PASSKEY_STORE_METHODS = Object.freeze(['listPasskeys', 'savePasskey', 'updateCounter', 'createChallenge', 'consumeChallenge']);

/** Throws a TypeError naming every missing method; returns the store otherwise. */
export function assertPasskeyStore(store) {
  const missing = PASSKEY_STORE_METHODS.filter((m) => typeof store?.[m] !== 'function');
  if (missing.length) throw new TypeError(`passkey store is missing: ${missing.join(', ')}`);
  return store;
}

/**
 * In-memory store for tests and local dev, with the same rules a real adapter
 * must keep: challenges are single-use, bound to purpose and rpId, and expire;
 * sign counters only move forward (WebAuthn clone check; 0 stays allowed for
 * authenticators that never count).
 */
export function memoryPasskeyStore({ now = () => Date.now() } = {}) {
  const passkeys = new Map();
  const challenges = new Map();
  return assertPasskeyStore({
    async listPasskeys() {
      return [...passkeys.values()].map((p) => ({ ...p }));
    },
    async savePasskey({ credentialId, email = '', publicKeySpki, alg = -7, counter = 0, label = '', rpId = '' } = {}) {
      if (!credentialId || !publicKeySpki) return false;
      passkeys.set(credentialId, { credential_id: credentialId, email, handle: '', label, rp_id: rpId, public_key_spki: publicKeySpki, alg, counter });
      return true;
    },
    async updateCounter({ credentialId, counter, rpId } = {}) {
      const p = passkeys.get(credentialId);
      if (!p || !Number.isInteger(counter)) return;
      if (counter > p.counter || (counter === 0 && p.counter === 0)) p.counter = counter;
      if (rpId && !p.rp_id) p.rp_id = rpId;
    },
    async createChallenge({ challenge, purpose, email = '', rpId, expiresAt } = {}) {
      if (!challenge || !purpose || !rpId || Number.isNaN(Date.parse(expiresAt))) return false;
      challenges.set(challenge, { purpose, email, rpId, exp: Date.parse(expiresAt) });
      return true;
    },
    async consumeChallenge({ challenge, purpose, rpId } = {}) {
      const entry = challenges.get(challenge);
      challenges.delete(challenge);
      return !!entry && entry.purpose === purpose && entry.rpId === rpId && entry.exp > now();
    },
  });
}
