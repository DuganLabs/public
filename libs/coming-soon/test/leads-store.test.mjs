// The LEADS passkey adapter must send dl-leads exactly the requests site.js sent
// before P2, and the moved modules must be the same objects through the shims.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leadsPasskeyStore } from '../src/leads-store.js';
import * as shimRender from '../src/render.js';
import * as shimWebauthn from '../src/webauthn.js';
import * as shimGate from '../src/gate.js';
import * as shimEscape from '../src/escape.js';
import shimMark from '../src/marks/hipowerinc.js';
import * as bnRender from '@duganlabs/basenative/render';
import * as bnWebauthn from '@duganlabs/basenative/auth/webauthn';
import * as bnGate from '@duganlabs/basenative/auth/gate';
import * as bnEscape from '@duganlabs/basenative/escape';
import bnMark from '@duganlabs/basenative/marks/hipowerinc';
import { CONSENT_VERSION } from '../src/content.js';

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

test('shims re-export the very same BaseNative modules', () => {
  assert.equal(shimRender.landing, bnRender.landing);
  assert.equal(shimRender.layout, bnRender.layout);
  assert.equal(shimWebauthn.verifyWebAuthnAssertion, bnWebauthn.verifyWebAuthnAssertion);
  assert.equal(shimGate.createPrivateGate, bnGate.createPrivateGate);
  assert.equal(shimEscape.Raw, bnEscape.Raw, 'one Raw class, so html() trusts markup across both paths');
  assert.equal(shimMark, bnMark);
  assert.equal(CONSENT_VERSION, bnRender.CONSENT_VERSION);
  assert.deepEqual(Object.keys(shimRender).sort(), Object.keys(bnRender).sort());
});
