import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATES,
  TRANSITIONS,
  canTransition,
  countsAsLead,
  DOI_DEFAULTS,
  validateDoubleOptIn,
  resolveDoubleOptIn,
  verificationCodeEmail,
  noopMailer,
  memoryMailer,
  assertMailer
} from '../src/doi.js';

test('STATES and TRANSITIONS', async (t) => {
  await t.test('STATES are frozen', () => {
    assert.deepEqual(STATES, ['submitted', 'pending', 'confirmed', 'unsubscribed', 'suppressed']);
    assert.throws(() => { STATES.push('new'); }, TypeError);
  });

  await t.test('Transitions logic', () => {
    assert.strictEqual(canTransition('submitted', 'pending'), true);
    assert.strictEqual(canTransition('pending', 'confirmed'), true);
    assert.strictEqual(canTransition('pending', 'pending'), true);
    assert.strictEqual(canTransition('confirmed', 'unsubscribed'), true);
    assert.strictEqual(canTransition('confirmed', 'suppressed'), true);
    assert.strictEqual(canTransition('unsubscribed', 'pending'), true);
    assert.strictEqual(canTransition('unsubscribed', 'suppressed'), true);

    // Terminal state
    assert.strictEqual(canTransition('suppressed', 'pending'), false);
    assert.strictEqual(canTransition('suppressed', 'submitted'), false);

    // Confirmed cannot go back to pending
    assert.strictEqual(canTransition('confirmed', 'pending'), false);
  });
});

test('countsAsLead', async (t) => {
  await t.test('only confirmed is true', () => {
    assert.strictEqual(countsAsLead('confirmed'), true);
    assert.strictEqual(countsAsLead('pending'), false);
    assert.strictEqual(countsAsLead('submitted'), false);
    assert.strictEqual(countsAsLead('unsubscribed'), false);
  });
});

test('validateDoubleOptIn', async (t) => {
  await t.test('valid cases', () => {
    assert.deepEqual(validateDoubleOptIn({}), []);
    assert.deepEqual(validateDoubleOptIn({ doubleOptIn: undefined }), []);
    assert.deepEqual(validateDoubleOptIn({ doubleOptIn: { enabled: true, ttlDays: 5 } }), []);
  });

  await t.test('invalid cases', () => {
    assert.deepEqual(validateDoubleOptIn({ doubleOptIn: 'not-an-object' }), ['signup.doubleOptIn: must be a plain object']);
    assert.ok(validateDoubleOptIn({ doubleOptIn: { unknown: 1 } }).some(e => e.includes('unknown key')));
    assert.ok(validateDoubleOptIn({ doubleOptIn: { enabled: 'yes' } }).some(e => e.includes('must be a boolean')));
    assert.ok(validateDoubleOptIn({ doubleOptIn: { ttlDays: 31 } }).some(e => e.includes('must be integer 1..30')));
    assert.ok(validateDoubleOptIn({ doubleOptIn: { resendMinSeconds: 10 } }).some(e => e.includes('must be integer 30..3600')));
    assert.ok(validateDoubleOptIn({ doubleOptIn: { maxSendsPerAddress: 11 } }).some(e => e.includes('must be integer 1..10')));
  });
});

test('resolveDoubleOptIn', async (t) => {
  await t.test('defaults and overlay', () => {
    const res = resolveDoubleOptIn({});
    assert.strictEqual(res.enabled, false);
    assert.strictEqual(res.ttlDays, DOI_DEFAULTS.ttlDays);

    const res2 = resolveDoubleOptIn({ doubleOptIn: { enabled: true, ttlDays: 10 } });
    assert.strictEqual(res2.enabled, true);
    assert.strictEqual(res2.ttlDays, 10);
    assert.strictEqual(res2.resendMinSeconds, DOI_DEFAULTS.resendMinSeconds);
  });
});

test('verificationCodeEmail', async (t) => {
  await t.test('plain code email, escaped, no consent or marketing lines', () => {
    const email = verificationCodeEmail({ siteName: '<script>alert(1)<\/script> My Site', domain: 'example.com', code: '042917', ttlMinutes: 15, link: 'https://example.com/confirm/t.s' });
    assert.strictEqual(email.subject, 'Your <script>alert(1)<\/script> My Site verification code');
    assert.ok(email.html.includes('&lt;script&gt;'));
    assert.ok(email.text.includes('042917'));
    assert.ok(email.text.includes('It expires in 15 minutes.'));
    assert.ok(email.text.includes('Or open this link: https://example.com/confirm/t.s'));
    assert.ok(email.text.endsWith("If this wasn't you, ignore this email."));
    assert.doesNotMatch(email.text + email.html, /marketing|consent|confirm your email/i);
    assert.strictEqual(email.headers, undefined);
  });

  await t.test('exactly six digits; a non-https link is left out', () => {
    assert.throws(() => verificationCodeEmail({ siteName: 'S', domain: 'D', code: '12345', ttlMinutes: 15 }), /6 digits/);
    assert.throws(() => verificationCodeEmail({ siteName: 'S', domain: 'D', code: 'abcdef', ttlMinutes: 15 }), /6 digits/);
    assert.doesNotMatch(verificationCodeEmail({ siteName: 'S', domain: 'D', code: '123456', ttlMinutes: 15, link: 'http://insecure.com' }).text, /insecure/);
  });
});

test('Mailers', async (t) => {
  await t.test('noopMailer fails closed', async () => {
    const res = await noopMailer.send({ to: 'a@b.com', subject: 's', text: 't', html: 'h' });
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'no-sender-configured');
  });

  await t.test('memoryMailer records', async () => {
    const m = memoryMailer();
    const res = await m.send({ to: 'a@b.com', subject: 's', text: 't', html: 'h' });
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.messageId, 'mem-1');
    assert.strictEqual(m.sent.length, 1);
    assert.strictEqual(m.sent[0].to, 'a@b.com');
  });

  await t.test('assertMailer validation', () => {
    assert.doesNotThrow(() => assertMailer({ send: async () => {} }));
    assert.throws(() => assertMailer(null), /mailer:/);
    assert.throws(() => assertMailer({}), /mailer:/);
    assert.throws(() => assertMailer({ send: 'not-a-function' }), /mailer:/);
  });
});
