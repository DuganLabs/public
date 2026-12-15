// The dl-leads PasskeyStore adapter must send dl-leads exactly the requests
// site.js sent before P2 (moved here from the retired coming-soon kit in ADR 0008 P3).
import test from 'node:test';
import assert from 'node:assert/strict';
import { leadsPasskeyStore } from '../src/leads-store.js';

function fakeLeads(responses = {}) {
  const calls = [];
  return {
    calls,
    async fetch(url, init = {}) {
      calls.push({ url, method: init.method ?? 'GET', headers: init.headers, body: init.body });
      const r = responses[new URL(url).pathname] ?? { status: 200, body: {} };
      return new Response(JSON.stringify(r.body), { status: r.status });
    },
  };
}

test('adapter requests match the pre-P2 dl-leads calls byte for byte', async () => {
  const leads = fakeLeads({ '/auth/passkeys': { status: 200, body: { passkeys: [{ credential_id: 'c', public_key_spki: 'pk' }] } } });
  const s = leadsPasskeyStore(leads);
  assert.deepEqual(await s.listPasskeys(), [{ credential_id: 'c', public_key_spki: 'pk' }]);
  assert.equal(await s.createChallenge({ challenge: 'ch', purpose: 'register', email: 'o@example.com', rpId: 'private.example.com', expiresAt: '2026-12-13T00:05:00.000Z' }), true);
  assert.equal(await s.consumeChallenge({ challenge: 'ch', purpose: 'login', rpId: 'private.example.com' }), true);
  assert.equal(await s.savePasskey({ credentialId: 'c', email: 'o@example.com', publicKeySpki: 'pk', alg: -7, counter: 0, label: 'Owner passkey @private.example.com', rpId: 'private.example.com' }), true);
  await s.updateCounter({ credentialId: 'c', counter: 4, rpId: 'private.example.com' });
  const json = { 'content-type': 'application/json' };
  assert.deepEqual(leads.calls, [
    { url: 'https://leads.internal/auth/passkeys', method: 'GET', headers: undefined, body: undefined },
    { url: 'https://leads.internal/auth/challenge', method: 'POST', headers: json, body: '{"challenge":"ch","purpose":"register","email":"o@example.com","rpId":"private.example.com","expiresAt":"2026-12-13T00:05:00.000Z"}' },
    { url: 'https://leads.internal/auth/challenge/consume', method: 'POST', headers: json, body: '{"challenge":"ch","purpose":"login","rpId":"private.example.com"}' },
    { url: 'https://leads.internal/auth/passkeys', method: 'POST', headers: json, body: '{"credentialId":"c","email":"o@example.com","publicKeySpki":"pk","alg":-7,"counter":0,"label":"Owner passkey @private.example.com","rpId":"private.example.com"}' },
    { url: 'https://leads.internal/auth/passkeys/counter', method: 'POST', headers: json, body: '{"credentialId":"c","counter":4,"rpId":"private.example.com"}' },
  ]);
});

test('adapter reports dl-leads failures as false / empty', async () => {
  const down = { status: 503, body: {} };
  const s = leadsPasskeyStore(fakeLeads({ '/auth/passkeys': down, '/auth/challenge': down, '/auth/challenge/consume': { status: 401, body: {} } }));
  assert.deepEqual(await s.listPasskeys(), []);
  assert.equal(await s.createChallenge({ challenge: 'x', purpose: 'login', rpId: 'r', expiresAt: 'e' }), false);
  assert.equal(await s.consumeChallenge({ challenge: 'x', purpose: 'login', rpId: 'r' }), false);
  assert.equal(await s.savePasskey({}), false);
});
