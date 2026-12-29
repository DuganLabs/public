import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { validateTenant, assertTenant, describeTenant, PRIVATE_FORM_PATH, CREDIT_TEXT, TURNSTILE_WIDGETS, sitekeyAllows } from '../src/index.js';
import { appDir } from '../../../tools/deploy/app-dir.mjs';
import { resolveTurnstileSiteKey } from '../../../services/tenant-site/src/index.js';

const SITES = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const load = (s) => JSON.parse(readFileSync(new URL(`../../../${appDir(s)}/content.json`, import.meta.url), 'utf8'));
const pilot = () => structuredClone(load('hipowerinc'));

test('all 11 DuganLabs sites satisfy the tenant contract', () => {
  for (const s of SITES) {
    assert.ok(existsSync(new URL(`../../../${appDir(s)}/content.json`, import.meta.url)), s);
    assert.deepEqual(validateTenant(load(s)), [], s);
  }
});

test('hipowerinc is the reference tenant: apex email signup, private pilot lead form, SMS consent', () => {
  const t = describeTenant({ ...pilot(), billing: 'greenput' });
  assert.equal(t.apex, 'hipowerinc.com');
  assert.equal(t.privateHost, 'private.hipowerinc.com');
  assert.equal(t.publicForm, true);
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

// Onboarding vertical #1 (Dec 14, 2026): every tenant apex runs the email signup.
test('signup vertical: all 11 tenants turn it on with a sitekey whose widget allows the domain', () => {
  for (const s of SITES) {
    const c = load(s);
    assert.equal(c.signup?.enabled, true, s);
    assert.ok(sitekeyAllows(c.signup.turnstileSitekey, c.domain), s);
    const wUrl = new URL(`../../../${appDir(s)}/wrangler.toml`, import.meta.url);
    const isDedicated = existsSync(wUrl);
    const wranglerUrl = isDedicated ? wUrl : new URL('../../../services/tenant-site/wrangler.toml', import.meta.url);
    const top = readFileSync(wranglerUrl, 'utf8').split(/^\[env\./m)[0];
    const wranglerKey = top.match(/^TURNSTILE_SITE_KEY\s*=\s*"([^"]+)"/m)?.[1];
    const effectiveKey = isDedicated ? wranglerKey : resolveTurnstileSiteKey(c.domain, { TURNSTILE_SITE_KEY: wranglerKey });
    assert.equal(effectiveKey, c.signup.turnstileSitekey, `${s}: production TURNSTILE_SITE_KEY matches the contract`);
    const d = describeTenant(c);
    assert.equal(d.publicForm, true, s);
    const { doubleOptIn, ...signup } = d.signup;
    assert.deepEqual(signup, { enabled: true, turnstileSitekey: c.signup.turnstileSitekey, path: '/api/lead', formId: 'lead' }, s);
    assert.equal(doubleOptIn?.enabled, true, s + ': double opt-in sends the verification email');
  }
});

test('signup vertical: the validator fails a tenant whose apex lacks a working signup', () => {
  const t = load('theduganhouse');
  const other = Object.keys(TURNSTILE_WIDGETS).find((k) => !sitekeyAllows(k, t.domain));
  const cases = [
    [{ signup: undefined }, /^signup\.enabled/],
    [{ signup: { enabled: false, turnstileSitekey: t.signup.turnstileSitekey } }, /^signup\.enabled/],
    [{ signup: { enabled: true } }, /^signup\.turnstileSitekey: the public/],
    [{ signup: { enabled: true, turnstileSitekey: 'TODO-phase3' } }, /^signup\.turnstileSitekey: the public/],
    [{ signup: { enabled: true, turnstileSitekey: other } }, /does not allow theduganhouse\.com/],
    [{ form: false }, /^form: false/],
  ];
  for (const [patch, re] of cases) {
    const errs = validateTenant({ ...t, ...patch });
    assert.ok(errs.some((e) => re.test(e)), `${JSON.stringify(patch)} -> ${errs.join('; ')}`);
  }
  assert.deepEqual(validateTenant({ ...t, domain: 'newsite.com' }, { widgets: { [t.signup.turnstileSitekey]: ['newsite.com'] } }), [], 'a new micro site = tenant entry + domain + Turnstile hostname');
  assert.ok(sitekeyAllows(t.signup.turnstileSitekey, 'www.theduganhouse.com'), 'a widget domain covers its subdomains');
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
  bad({ leadForm: undefined }, /^privateForm/);
  bad({ form: 'no' }, /^form/);
  bad({ leadForm: { fields: ['email'] } }, /leadForm\.fields/);
  bad({ leadForm: { fields: ['service'] } }, /leadForm\.services/);
  bad({ leadForm: { fields: ['phone'] } }, /smsConsent: required/);
  bad({ leadForm: { fields: ['phone'], smsConsent: { ...pilot().leadForm.smsConsent, requireChoice: 'yes' } } }, /smsConsent\.requireChoice/);
  bad({ leadForm: { fields: ['phone'], smsConsent: { version: 'v 1', text: 'x' } } }, /smsConsent\.version/);
  bad({ leadForm: { fields: ['phone'], smsConsent: { version: 'v1', text: 'Texts.' } } }, /smsConsent\.text/);
  bad({ leadForm: { fields: ['zip'], smsConsent: { version: 'v1', text: 'Rates apply. STOP' } } }, /needs the phone field/);
  assert.deepEqual(validateTenant(null), ['tenant must be an object']);
  assert.throws(() => assertTenant({ domain: 'x' }), /tenant x is invalid/);
  assert.throws(() => describeTenant({ ...pilot(), privateForm: true, leadForm: undefined }), /privateForm/);
  assert.throws(() => describeTenant({ ...pilot(), form: false }), /form: false turns the apex signup off/);
});
