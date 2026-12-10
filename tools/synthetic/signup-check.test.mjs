// Unit tests for the signup synthetic payload. Run: node --test tools/synthetic/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sites, syntheticPayload } from './signup-check.mjs';
import { CONSENT_VERSION } from '../../libs/coming-soon/src/content.js';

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

test('sites with leadForm fields send each required field from their own config', () => {
  const withForm = sites().filter((s) => s.leadForm);
  assert.ok(withForm.some((s) => s.domain === 'hipowerinc.com'), 'hipowerinc.com has a leadForm');
  for (const s of withForm) {
    const p = entries(syntheticPayload(s));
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
