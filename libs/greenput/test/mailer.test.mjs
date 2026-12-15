// T22: the send_email-binding mailer is inert unless fully configured, never logs or leaks a body, and rejects unsafe input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindingMailer, envMailer, mailerReady } from '../src/mailer.js';
import { noopMailer } from '../src/doi.js';
import { createTenant } from '../src/tenant.js';

const msg = { to: 'a@example.com', subject: 'Demo: Confirm your email', text: 'hi', html: '<p>hi</p>', headers: { 'List-Unsubscribe': '<https://demo.com/unsubscribe/x>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
const binding = (impl) => ({ calls: [], async send(m) { this.calls.push(m); return impl ? impl(m) : { messageId: 'cf-1' }; } });
const ready = (b) => ({ EMAIL: b, EMAIL_FROM: 'hello@notify.greenput.com', MAIL_SENDING: 'on' });

test('inert unless the binding, a valid EMAIL_FROM and MAIL_SENDING=on all exist', async () => {
  const b = binding();
  for (const env of [undefined, {}, { EMAIL: b }, { EMAIL: b, EMAIL_FROM: 'hello@notify.greenput.com' }, { ...ready(b), MAIL_SENDING: 'yes' }, { ...ready(b), EMAIL_FROM: 'not an address' }, { ...ready(b), EMAIL: {} }]) {
    assert.equal(mailerReady(env), false);
    assert.equal(envMailer(env, 'Demo'), noopMailer);
  }
  assert.equal(b.calls.length, 0);
  assert.equal((await envMailer({}, 'Demo').send(msg)).success, false);
  assert.equal(mailerReady(ready(b)), true);
});

test('sends through the binding with From name, both parts and the one-click headers; returns the message id', async () => {
  const b = binding();
  const r = await envMailer(ready(b), 'T4BS "Game"\r\n').send(msg);
  assert.deepEqual(r, { success: true, messageId: 'cf-1' });
  assert.equal(b.calls.length, 1);
  const c = b.calls[0];
  assert.deepEqual(c.from, { email: 'hello@notify.greenput.com', name: 'T4BS Game' });
  assert.equal(c.to, 'a@example.com');
  assert.equal(c.subject, msg.subject);
  assert.equal(c.text, 'hi');
  assert.equal(c.html, '<p>hi</p>');
  assert.equal(c.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
});

test('rejects bad recipient, subject, missing part and header injection before touching the binding', async () => {
  const b = binding();
  const m = bindingMailer(b, { from: 'hello@notify.greenput.com', fromName: 'Demo' });
  for (const bad of [{ to: 'x' }, { to: 'a@b.com\r\nBcc: z@z.com' }, { subject: 'a\r\nBcc: x' }, { subject: '' }, { text: '' }, { html: undefined }, { headers: { 'X\r\nY': 'v' } }, { headers: { 'X-A': 'v\nw' } }]) {
    const r = await m.send({ ...msg, ...bad });
    assert.equal(r.success, false, JSON.stringify(Object.keys(bad)));
  }
  assert.equal(b.calls.length, 0);
  assert.throws(() => bindingMailer({}, { from: 'a@b.com' }), /binding/);
  assert.throws(() => bindingMailer(b, { from: 'nope' }), /from/);
});

test('a binding error becomes a failure with its code only: no body, address or message text', async () => {
  const b = binding(() => { const e = new Error('secret body <p>hi</p> a@example.com'); e.code = 'E_RATE_LIMIT_EXCEEDED'; throw e; });
  const r = await bindingMailer(b, { from: 'hello@notify.greenput.com', fromName: 'Demo' }).send(msg);
  assert.deepEqual(r, { success: false, error: 'mailer: E_RATE_LIMIT_EXCEEDED' });
  const r2 = await bindingMailer(binding(() => { throw new Error('boom a@example.com'); }), { from: 'hello@notify.greenput.com' }).send(msg);
  assert.deepEqual(r2, { success: false, error: 'mailer: send failed' });
  const r3 = await bindingMailer(binding(() => { const e = new Error('x'); e.code = 'a@example.com <p>'; throw e; }), { from: 'hello@notify.greenput.com' }).send(msg);
  assert.deepEqual(r3, { success: false, error: 'mailer: send failed' });
  assert.deepEqual(await bindingMailer(binding(), { from: 'hello@notify.greenput.com' }).send({ ...msg, headers: { 'X-Bad\r\nY': 'v' } }), { success: false, error: 'mailer: invalid header' });
});

test('createTenant uses the env mailer when none is injected: unconfigured fails closed, configured sends once', async () => {
  const b = binding();
  const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
  const site = createTenant({ ...base, signup: { enabled: true, doubleOptIn: { enabled: true } } });
  const leads = { calls: [], async fetch(u, init) { this.calls.push(String(u)); if (String(u).endsWith('/suppression/check')) return new Response(JSON.stringify({ suppressed: false })); return new Response(JSON.stringify({ ok: true, doi: { token: 'abcdefghijklmnop.sig', unsub: 'unsubtokenabcdefgh.sig', email: 'a@example.com', code: '123456', codeTtlMinutes: 15 } })); } };
  const fd = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', consent: 'yes', consent_version: 'v1', 'cf-turnstile-response': 'tok' })) fd.set(k, v);
  const post = (extra) => site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd, headers: { accept: 'application/json' } }), { LEADS: leads, TURNSTILE_SITE_KEY: 'k', ...extra });
  assert.equal((await post({})).status >= 400, true, 'not configured: fails closed, never says check your inbox');
  assert.equal(b.calls.length, 0);
  const fd2 = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', consent: 'yes', consent_version: 'v1', 'cf-turnstile-response': 'tok' })) fd2.set(k, v);
  const res = await site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd2, headers: { accept: 'application/json' } }), { LEADS: leads, TURNSTILE_SITE_KEY: 'k', ...ready(b) });
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(b.calls.length, 1);
  assert.equal(b.calls[0].from.name, 'Demo');
});
