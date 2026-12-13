// Owner passkey storage contract (ADR 0008). The owner login moves to
// libs/basenative/src/auth/ in P2 (a protected path) and talks only to this
// interface; GreenPut supplies the adapter backed by the LEADS binding. This
// file stays outside auth/ so the P1 foundation is not a protected change.
export const PASSKEY_STORE_METHODS = Object.freeze(['listPasskeys', 'savePasskey', 'updateCounter', 'createChallenge', 'consumeChallenge']);

/** Throws a TypeError naming every missing method; returns the store otherwise. */
export function assertPasskeyStore(store) {
  const missing = PASSKEY_STORE_METHODS.filter((m) => typeof store?.[m] !== 'function');
  if (missing.length) throw new TypeError(`passkey store is missing: ${missing.join(', ')}`);
  return store;
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * In-memory store for tests and local dev. Challenges are single-use, bound to
 * a purpose, and expire; sign counters only move forward (WebAuthn clone check).
 */
export function memoryPasskeyStore({ now = () => Date.now(), ttlMs = 5 * 60_000 } = {}) {
  const passkeys = new Map();
  const challenges = new Map();
  return assertPasskeyStore({
    async listPasskeys(rpId) {
      return [...passkeys.values()].filter((p) => !rpId || p.rpId === rpId).map((p) => ({ ...p }));
    },
    async savePasskey(pk) {
      if (!pk?.id || !pk.publicKey) throw new TypeError('passkey needs id and publicKey');
      passkeys.set(pk.id, { counter: 0, ...pk });
    },
    async updateCounter(id, counter) {
      const p = passkeys.get(id);
      if (!p || !Number.isInteger(counter)) return false;
      if (!(counter > p.counter || (counter === 0 && p.counter === 0))) return false;
      p.counter = counter;
      return true;
    },
    async createChallenge(purpose) {
      const challenge = b64url(crypto.getRandomValues(new Uint8Array(32)));
      challenges.set(challenge, { purpose, exp: now() + ttlMs });
      return challenge;
    },
    async consumeChallenge(challenge, purpose) {
      const entry = challenges.get(challenge);
      challenges.delete(challenge);
      return !!entry && entry.purpose === purpose && entry.exp > now();
    },
  });
}
