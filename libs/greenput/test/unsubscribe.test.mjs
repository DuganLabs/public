import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listUnsubscribeHeaders, isOneClickBody, guardMailer, normalizeMailEvent, fromProviderMailEvent, reportMailEvent, MAIL_EVENT_TYPES, UNSUB_TTL_DAYS_DEFAULT } from '../src/unsubscribe.js';
import { verificationCodeEmail, validateDoubleOptIn, resolveDoubleOptIn } from '../src/doi.js';

test('RFC 8058 headers: https only, no injection', () => {
  assert.deepEqual(listUnsubscribeHeaders('https://demo.com/unsubscribe/abc.def'), { 'List-Unsubscribe': '<https://demo.com/unsubscribe/abc.def>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
  for (const bad of ['http://demo.com/u', 'https://demo.com/u\r\nBcc: x@y.z', 'https://demo.com/u>', 'https://demo.com/ u', 'https://demo.com/u\u0000', 42, undefined]) {
    assert.throws(() => listUnsubscribeHeaders(bad), /must be https/, String(bad));
  }
});

test('isOneClickBody only accepts List-Unsubscribe=One-Click', () => {
  assert.equal(isOneClickBody('List-Unsubscribe=One-Click'), true);
  assert.equal(isOneClickBody('a=1&List-Unsubscribe=One-Click'), true);
  for (const no of ['', 'List-Unsubscribe=Other', 'x=1', null, undefined, 7]) assert.equal(isOneClickBody(no), false);
});

test('guardMailer never reaches the sender for a suppressed address, and fails closed', async () => {
  const sent = [];
  const inner = { send: async (m) => { sent.push(m); return { success: true, messageId: 'm1' }; } };
  const ok = guardMailer(inner, async () => false);
  assert.deepEqual(await ok.send({ to: 'a@x.io' }), { success: true, messageId: 'm1' });
  assert.equal(sent.length, 1);
  assert.deepEqual(await guardMailer(inner, async () => true).send({ to: 'a@x.io' }), { success: false, error: 'suppressed' });
  assert.deepEqual(await guardMailer(inner, async () => { throw new Error('down'); }).send({ to: 'a@x.io' }), { success: false, error: 'suppression-check-failed' });
  assert.deepEqual(await guardMailer(inner, async () => undefined).send({ to: 'a@x.io' }), { success: false, error: 'suppressed' }, 'only an explicit false lets mail out');
  assert.equal(sent.length, 1);
  assert.throws(() => guardMailer({}, () => false), TypeError);
  assert.throws(() => guardMailer(inner, null), TypeError);
});

test('normalizeMailEvent maps provider events and rejects the rest', () => {
  assert.deepEqual(MAIL_EVENT_TYPES, ['hard_bounce', 'soft_bounce', 'complaint']);
  const at = '2026-12-14T10:00:00.000Z';
  assert.deepEqual(normalizeMailEvent({ type: 'bounce', bounceType: 'permanent', email: ' A@X.io ', at }), { type: 'hard_bounce', email: 'a@x.io', at });
  assert.equal(normalizeMailEvent({ type: 'bounce', bounceType: 'transient', email: 'a@x.io' }).type, 'soft_bounce');
  assert.equal(normalizeMailEvent({ type: 'spam_complaint', email: 'a@x.io' }).type, 'complaint');
  assert.equal(normalizeMailEvent({ type: 'complaint', email: 'a@x.io' }).type, 'complaint');
  assert.match(normalizeMailEvent({ type: 'hard_bounce', email: 'a@x.io', at: 'garbage' }).at, /^\d{4}-\d\d-\d\dT/);
  for (const bad of [null, 'x', {}, { type: 'bounce', email: 'a@x.io' }, { type: 'bounce', bounceType: 'weird', email: 'a@x.io' }, { type: 'open', email: 'a@x.io' }, { type: 'complaint', email: 'nope' }, { type: 'complaint', email: 'a'.repeat(250) + '@x.io' }]) {
    assert.equal(normalizeMailEvent(bad), null);
  }
});

test('reportMailEvent posts the normalized event to dl-leads and reports every failure without throwing', async () => {
  const calls = [];
  const env = { LEADS: { fetch: async (url, init) => { calls.push({ url: String(url), init }); return new Response('{}', { status: 404 }); } } };
  assert.deepEqual(await reportMailEvent(env, { type: 'complaint', email: 'A@x.io', at: '2026-12-14T10:00:00.000Z' }), { ok: false, status: 404 });
  assert.equal(calls[0].url, 'https://leads.internal/mail-event');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { type: 'complaint', email: 'a@x.io', at: '2026-12-14T10:00:00.000Z' });
  assert.deepEqual(await reportMailEvent(env, { type: 'x' }), { ok: false, error: 'invalid-event' });
  assert.deepEqual(await reportMailEvent({}, { type: 'complaint', email: 'a@x.io' }), { ok: false, error: 'no-leads-binding' });
  assert.deepEqual(await reportMailEvent({ LEADS: { fetch: async () => { throw new Error('x'); } } }, { type: 'complaint', email: 'a@x.io' }), { ok: false, error: 'unreachable' });
});

test('reportMailEvent authenticates to dl-leads with MAIL_EVENTS_SECRET when the caller has it (T35)', async () => {
  const calls = [];
  const LEADS = { fetch: async (url, init) => { calls.push(init); return new Response('{}', { status: 200 }); } };
  await reportMailEvent({ LEADS, MAIL_EVENTS_SECRET: 'test-secret' }, { type: 'complaint', email: 'a@x.io' });
  assert.equal(calls[0].headers.authorization, 'Bearer test-secret');
  await reportMailEvent({ LEADS }, { type: 'complaint', email: 'a@x.io' });
  assert.equal(calls[1].headers.authorization, undefined);
});

test('fromProviderMailEvent maps Cloudflare Email Sending bounce and complaint events (T35)', () => {
  const at = '2026-12-17T10:00:00.000Z';
  const ev = (type, payload) => ({ type, source: { type: 'email.sending', domain: 'notify.greenput.com' }, payload, metadata: { eventTimestamp: at } });
  assert.deepEqual(fromProviderMailEvent(ev('cf.email.sending.message.bounced', { recipient: ' A@Example.invalid ', bounce: { type: 'hard' } })), { type: 'hard_bounce', email: 'a@example.invalid', at });
  assert.deepEqual(fromProviderMailEvent(ev('cf.email.sending.message.bounced', { recipient: 's@example.invalid', bounce: { type: 'soft' } })), { type: 'soft_bounce', email: 's@example.invalid', at });
  assert.deepEqual(fromProviderMailEvent(ev('cf.email.sending.message.complained', { recipient: 'c@example.invalid' })), { type: 'complaint', email: 'c@example.invalid', at });
  for (const other of ['cf.email.sending.message.delivered', 'cf.email.sending.message.deferred', 'cf.email.sending.message.failed', 'cf.email.sending.message.rejected']) {
    assert.equal(fromProviderMailEvent(ev(other, { recipient: 'd@example.invalid', bounce: { type: 'soft' } })), null, other);
  }
  assert.equal(fromProviderMailEvent(ev('cf.email.sending.message.bounced', { recipient: 'x@example.invalid' })), null, 'bounce without a type');
  assert.equal(fromProviderMailEvent(ev('cf.email.sending.message.complained', {})), null, 'no recipient');
  assert.deepEqual(fromProviderMailEvent({ type: 'complaint', email: 'n@example.invalid', at }), { type: 'complaint', email: 'n@example.invalid', at }, 'normalized events pass through');
  assert.equal(fromProviderMailEvent(null), null);
});

test('the code email carries the RFC 8058 unsubscribe headers (no body line); the tenant config validates the link lifetime', () => {
  const m = verificationCodeEmail({ siteName: 'Demo', domain: 'demo.com', code: '123456', ttlMinutes: 15, link: 'https://demo.com/confirm/t', unsubscribeUrl: 'https://demo.com/unsubscribe/u.v' });
  assert.equal(m.headers['List-Unsubscribe'], '<https://demo.com/unsubscribe/u.v>');
  assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.doesNotMatch(m.text + m.html, /Unsubscribe/);
  assert.equal(verificationCodeEmail({ siteName: 'Demo', domain: 'demo.com', code: '123456', ttlMinutes: 15 }).headers, undefined);
  assert.throws(() => verificationCodeEmail({ siteName: 'D', domain: 'd.com', code: '123456', ttlMinutes: 15, unsubscribeUrl: 'http://d.com/u' }), /https/);
  assert.equal(resolveDoubleOptIn({ doubleOptIn: { enabled: true } }).unsubscribeTtlDays, UNSUB_TTL_DAYS_DEFAULT);
  assert.deepEqual(validateDoubleOptIn({ doubleOptIn: { unsubscribeTtlDays: 29 } }), ['signup.doubleOptIn.unsubscribeTtlDays: must be integer 30..365']);
  assert.deepEqual(validateDoubleOptIn({ doubleOptIn: { unsubscribeTtlDays: 60 } }), []);
});
