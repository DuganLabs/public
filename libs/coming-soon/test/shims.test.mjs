// The coming-soon shims must hand out the very same BaseNative and GreenPut
// objects, so the 11 sites and libs/pm import one implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as shimRender from '../src/render.js';
import * as shimWebauthn from '../src/webauthn.js';
import * as shimGate from '../src/gate.js';
import * as shimEscape from '../src/escape.js';
import * as shimSite from '../src/site.js';
import * as shimContent from '../src/content.js';
import * as shimStore from '../src/leads-store.js';
import shimMark from '../src/marks/hipowerinc.js';
import * as bnRender from '@duganlabs/basenative/render';
import * as bnWebauthn from '@duganlabs/basenative/auth/webauthn';
import * as bnGate from '@duganlabs/basenative/auth/gate';
import * as bnEscape from '@duganlabs/basenative/escape';
import * as bnSite from '@duganlabs/basenative/site';
import bnMark from '@duganlabs/basenative/marks/hipowerinc';
import * as gpTenant from '@duganlabs/greenput/tenant';
import * as gpContent from '@duganlabs/greenput/content';
import * as gpStore from '@duganlabs/greenput/leads-store';
import * as gpConsent from '@duganlabs/greenput/consent';
import { CONSENT_VERSION } from '../src/content.js';

test('shims re-export the very same BaseNative and GreenPut modules', () => {
  assert.equal(shimRender.landing, bnRender.landing);
  assert.equal(shimRender.layout, bnRender.layout);
  assert.equal(shimWebauthn.verifyWebAuthnAssertion, bnWebauthn.verifyWebAuthnAssertion);
  assert.equal(shimGate.createPrivateGate, bnGate.createPrivateGate);
  assert.equal(shimEscape.Raw, bnEscape.Raw, 'one Raw class, so html() trusts markup across both paths');
  assert.equal(shimMark, bnMark);
  assert.equal(CONSENT_VERSION, gpConsent.CONSENT_VERSION);
  assert.equal(shimSite.createSite, gpTenant.createTenant);
  assert.equal(shimSite.withNoTransform, bnSite.withNoTransform);
  assert.equal(shimContent.validateContent, gpContent.validateContent);
  assert.equal(shimStore.leadsPasskeyStore, gpStore.leadsPasskeyStore);
  assert.deepEqual(Object.keys(shimRender).sort(), Object.keys(bnRender).sort());
});
