// T22 (F20): commercial mail fails closed without a postal address; a pure transactional message may send without one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindingMailer, envMailer } from '../src/mailer.js';

const binding = () => ({ calls: [], async send(m) { this.calls.push(m); return { messageId: 'cf-1' }; } });
const msg = { to: 'a@example.com', subject: 'Hi', text: 'hello', html: '<p>hello</p>' };
const FROM = { from: 'hello@notify.greenput.com', fromName: 'GreenPut' };

test('commercial mail is refused, and the binding never called, while the postal address is empty or unusable', async () => {
  for (const postalAddress of [undefined, '', '   ', null, 'x'.repeat(201), 'Line\u0000break']) {
    const b = binding();
    const r = await bindingMailer(b, { ...FROM, postalAddress }).send({ ...msg, kind: 'commercial' });
    assert.deepEqual(r, { success: false, error: 'mailer: postal-address-missing' }, String(postalAddress));
    assert.equal(b.calls.length, 0);
  }
});

test('commercial mail with a postal address carries it, escaped, in both parts; kind is not passed to the binding', async () => {
  const b = binding();
  const r = await bindingMailer(b, { ...FROM, postalAddress: '1 Example St <Suite 2>,  Springfield' }).send({ ...msg, kind: 'commercial' });
  assert.equal(r.success, true);
  const c = b.calls[0];
  assert.ok(c.text.endsWith('\n\n--\n1 Example St <Suite 2>, Springfield'));
  assert.ok(c.html.includes('1 Example St &lt;Suite 2&gt;, Springfield'));
  assert.ok(!('kind' in c));
});

test('transactional mail (the default) sends without a postal address and is left untouched', async () => {
  for (const kind of [undefined, 'transactional']) {
    const b = binding();
    const r = await bindingMailer(b, FROM).send({ ...msg, ...(kind ? { kind } : {}) });
    assert.equal(r.success, true);
    assert.equal(b.calls[0].text, 'hello');
    assert.equal(b.calls[0].html, '<p>hello</p>');
  }
});

test('an unknown kind is refused', async () => {
  const b = binding();
  for (const kind of ['marketing', 'COMMERCIAL', '', null, 5]) assert.equal((await bindingMailer(b, FROM).send({ ...msg, kind })).error, 'mailer: invalid kind', String(kind));
  assert.equal(b.calls.length, 0);
});

test('envMailer reads MAIL_POSTAL_ADDRESS from the environment', async () => {
  const b = binding();
  const env = { EMAIL: b, EMAIL_FROM: 'hello@notify.greenput.com', MAIL_SENDING: 'on' };
  assert.equal((await envMailer(env, 'GreenPut').send({ ...msg, kind: 'commercial' })).error, 'mailer: postal-address-missing');
  assert.equal((await envMailer({ ...env, MAIL_POSTAL_ADDRESS: '1 Example St, Springfield' }, 'GreenPut').send({ ...msg, kind: 'commercial' })).success, true);
});

test('a postal address that starts with PLACEHOLDER (trimmed, case-sensitive) counts as missing, so commercial mail is refused', async () => {
  for (const postalAddress of ['PLACEHOLDER-REPLACE-BEFORE-FIRST-CUSTOMER-MAIL', 'PLACEHOLDER', '  PLACEHOLDER later  ']) {
    const b = binding();
    const r = await bindingMailer(b, { ...FROM, postalAddress }).send({ ...msg, kind: 'commercial' });
    assert.deepEqual(r, { success: false, error: 'mailer: postal-address-missing' }, postalAddress);
    assert.equal(b.calls.length, 0);
  }
  const env = { EMAIL: binding(), EMAIL_FROM: 'hello@notify.greenput.com', MAIL_SENDING: 'on', MAIL_POSTAL_ADDRESS: 'PLACEHOLDER-REPLACE-BEFORE-FIRST-CUSTOMER-MAIL' };
  assert.equal((await envMailer(env, 'GreenPut').send({ ...msg, kind: 'commercial' })).error, 'mailer: postal-address-missing');
  // The prefix is case-sensitive, and PLACEHOLDER only counts at the start.
  for (const postalAddress of ['placeholder, 1 Example St', '1 Example St, PLACEHOLDER']) {
    const b = binding();
    assert.equal((await bindingMailer(b, { ...FROM, postalAddress }).send({ ...msg, kind: 'commercial' })).success, true, postalAddress);
  }
});
