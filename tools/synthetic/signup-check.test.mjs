// Unit tests for the signup synthetic payload. Run: node --test tools/synthetic/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sites, closedSites, syntheticPayload, sitekeyAllows, widgets } from './signup-check.mjs';
import { CONSENT_VERSION } from '../../libs/greenput/src/consent.js';

const entries = (fd) => Object.fromEntries([...fd.entries()]);

test('every site sends email, email consent and the shared consent version, plus a dummy token', () => {
  for (const s of sites()) {
    const p = entries(syntheticPayload(s));
    assert.equal(p.email, `synthetic+${s.source}@duganlabs.com`, s.domain);
    assert.equal(p.consent, 'yes', s.domain);
    assert.equal(p.consent_version, CONSENT_VERSION, s.domain);
    assert.equal(p['cf-turnstile-response'], 'synthetic-invalid-token', s.domain);
    assert.equal(p.sms_consent, undefined, `${s.domain}: SMS consent must never be sent`);
  }
});

const APEXES = ['basenative.com', 'boxsized.com', 'duganlabs.com', 'greenput.com', 'hipowerinc.com', 'pendingbusiness.com', 't4bs.com', 'theduganhouse.com', 'visitnorthwood.com', 'warrendugan.com', 'warrenmd.com'];

test('all 11 apexes are in the public form matrix with a sitekey whose widget allows the host', () => {
  assert.deepEqual(sites().map((s) => s.domain), APEXES);
  assert.deepEqual(closedSites(), []);
  for (const s of sites()) assert.ok(sitekeyAllows(s.sitekey, s.domain), `${s.domain}: ${s.sitekey} not allowed`);
  assert.ok(!sitekeyAllows(sites()[0].sitekey, 'example.com'));
  assert.ok(sitekeyAllows(Object.keys(widgets())[0], `www.${Object.values(widgets())[0][0]}`), 'a widget domain covers its subdomains');
});

test('hipowerinc.com: apex posts the plain email form; the pilot leadForm payload is for private.hipowerinc.com only', () => {
  const s = sites().find((x) => x.domain === 'hipowerinc.com');
  assert.ok(s.privateForm && !s.closed);
  assert.equal(s.leadForm, null);
  assert.deepEqual(Object.keys(entries(syntheticPayload(s))).sort(), ['cf-turnstile-response', 'consent', 'consent_version', 'email']);
  const p = entries(syntheticPayload(s, s.privateLeadForm));
  for (const f of s.privateLeadForm.fields) assert.ok(p[f], `missing ${f}`);
});

test('sites with leadForm fields send each required field from their own config', () => {
  const withForm = [...sites(), ...closedSites()].filter((s) => s.leadForm || s.privateLeadForm).map((s) => ({ ...s, leadForm: s.leadForm ?? s.privateLeadForm }));
  assert.ok(withForm.some((s) => s.domain === 'hipowerinc.com'), 'hipowerinc.com has a leadForm');
  for (const s of withForm) {
    const p = entries(syntheticPayload(s, s.leadForm));
    for (const f of s.leadForm.fields) {
      assert.ok(p[f], `${s.domain}: missing ${f}`);
      if (f === 'phone') assert.match(p.phone, /^[2-9]\d{9}$/);
      if (f === 'zip') assert.match(p.zip, /^\d{5}$/);
      if (f === 'service') assert.ok(s.leadForm.services.includes(p.service), `${s.domain}: service not in config`);
    }
  }
});

test('plain email-only sites send no extra lead-form fields', () => {
  for (const s of sites().filter((x) => !x.leadForm)) {
    const keys = Object.keys(entries(syntheticPayload(s))).sort();
    assert.deepEqual(keys, ['cf-turnstile-response', 'consent', 'consent_version', 'email'], s.domain);
  }
});
