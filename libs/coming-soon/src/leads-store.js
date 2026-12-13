// LEADS-backed owner passkey store: the BaseNative PasskeyStore contract
// (@duganlabs/basenative/auth-store) over the dl-leads service binding. It keeps
// the exact dl-leads requests site.js made before P2. Moves to libs/greenput in
// P3 (ADR 0008); BaseNative itself never knows about dl-leads.
import { assertPasskeyStore } from '@duganlabs/basenative/auth-store';

const post = (leads, path, body) => leads.fetch(`https://leads.internal${path}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export function leadsPasskeyStore(leads) {
  return assertPasskeyStore({
    async listPasskeys() {
      const res = await leads.fetch('https://leads.internal/auth/passkeys');
      if (!res.ok) return [];
      const { passkeys = [] } = await res.json();
      return passkeys;
    },
    async savePasskey(passkey) { return (await post(leads, '/auth/passkeys', passkey)).ok; },
    async updateCounter(update) { await post(leads, '/auth/passkeys/counter', update); },
    async createChallenge(challenge) { return (await post(leads, '/auth/challenge', challenge)).ok; },
    async consumeChallenge(challenge) { return (await post(leads, '/auth/challenge/consume', challenge)).ok; },
  });
}
