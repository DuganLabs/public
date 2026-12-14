import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { validateTenant, assertTenant, describeTenant, PRIVATE_FORM_PATH, CREDIT_TEXT } from '../src/index.js';

const SITES = ['basenative', 'boxsized', 'duganlabs/www', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const load = (s) => JSON.parse(readFileSync(new URL(`../../../apps/${s}/content.json`, import.meta.url), 'utf8'));
const pilot = () => structuredClone(load('hipowerinc'));

test('all 11 DuganLabs sites satisfy the tenant contract', () => {
  for (const s of SITES) {
    assert.ok(existsSync(new URL(`../../../apps/${s}/content.json`, import.meta.url)), s);
    assert.deepEqual(validateTenant(load(s)), [], s);
  }
});

test('hipowerinc is the reference tenant: public apex, private lead form, SMS consent', () => {
  const t = describeTenant({ ...pilot(), billing: 'greenput' });
  assert.equal(t.apex, 'hipowerinc.com');
  assert.equal(t.privateHost, 'private.hipowerinc.com');
  assert.equal(t.publicForm, false);
  assert.equal(t.leadFormPath, PRIVATE_FORM_PATH);
  assert.equal(PRIVATE_FORM_PATH, '/lead-form');
  assert.deepEqual([...t.leadFields], ['name', 'phone', 'service', 'zip']);
  assert.equal(t.smsConsentVersion, 'sms-v1');
  assert.equal(t.billing, 'greenput');
  assert.ok(Object.isFrozen(t));
});

test('every tenant carries the footer credit; billing defaults to duganlabs', () => {
  const t = describeTenant(load('boxsized'));
  assert.equal(t.billing, 'duganlabs');
  assert.equal(t.publicForm, true);
  assert.equal(t.leadFormPath, null);
  assert.equal(t.credit.replace(/<[^>]+>/g, ''), CREDIT_TEXT);
});

test('the contract rejects unsafe or inconsistent tenants', () => {
  const bad = (patch, re) => {
    const errs = validateTenant({ ...pilot(), ...patch });
    assert.ok(errs.some((e) => re.test(e)), `${JSON.stringify(patch)} -> ${errs.join('; ')}`);
  };
  bad({ domain: 'private.hipowerinc.com' }, /^domain/);
  bad({ domain: 'HiPower.com' }, /^domain/);
  bad({ source: 'Bad Source' }, /^source/);
  bad({ billing: 'stripe' }, /^billing/);
  bad({ form: true }, /^privateForm/);
  bad({ form: 'no' }, /^form/);
  bad({ leadForm: { fields: ['email'] } }, /leadForm\.fields/);
  bad({ leadForm: { fields: ['service'] } }, /leadForm\.services/);
  bad({ leadForm: { fields: ['phone'] } }, /smsConsent: required/);
  bad({ leadForm: { fields: ['phone'], smsConsent: { version: 'v 1', text: 'x' } } }, /smsConsent\.version/);
  bad({ leadForm: { fields: ['phone'], smsConsent: { version: 'v1', text: 'Texts.' } } }, /smsConsent\.text/);
  bad({ leadForm: { fields: ['zip'], smsConsent: { version: 'v1', text: 'Rates apply. STOP' } } }, /needs the phone field/);
  assert.deepEqual(validateTenant(null), ['tenant must be an object']);
  assert.throws(() => assertTenant({ domain: 'x' }), /tenant x is invalid/);
  assert.throws(() => describeTenant({ ...pilot(), privateForm: true, form: undefined }), /privateForm/);
});
