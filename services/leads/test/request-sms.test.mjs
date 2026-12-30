import './_ts.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from './_d1.mjs';
import { ledger } from '../src/ledger.js';
import { appendConsentRecord, subjectIdFor } from '../src/consent-ledger.js';
import { addInternalDnc } from '../src/opt-out.js';
import { sendRequestSms, smsSenderReady } from '../src/request-sms.js';

const account = 'AC' + '1'.repeat(32);
const service = 'MG' + '2'.repeat(32);
const phone = '+12025550144';
const email = 'request@example.com';
const source = 'hipowerinc';
const host = 'private.hipowerinc.com';
const message = {
  account_sid: account, messaging_service_sid: service, to: phone,
  sid: 'SM' + '3'.repeat(32), status: 'queued',
};

function capability(changes = {}) {
  return JSON.stringify({
    source, purpose: 'request_receipt', accountSid: account, messagingServiceSid: service,
    registration: 'a2p-10dlc', verified: true, optOutReady: true, verifiedAt: new Date().toISOString(),
    ...changes,
  });
}

async function fixture(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  const env = {
    DB, HIPOWER_RECEIPTS_ENABLED: 'true', HIPOWER_SMS_SENDER: capability(),
    TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: '4'.repeat(32),
  };
  db.prepare(
    "INSERT INTO leads(id,email,phone,source,host,status,consent_version,sms_consent,sms_consent_version,sms_consent_at) " +
    "VALUES (1,?,?,?,?,'confirmed','v2',1,'sms-v1',datetime('now'))"
  ).run(email, phone, source, host);
  const submitId = await ledger(env, { id: 1, email, source, host }, 'submit', null,
    { consentVersion: 'v2', page: 'https://' + host + '/lead-form', checkbox: true, turnstile: 'pass' }, Date.now());
  const http = t.mock.method(globalThis, 'fetch', async () => Response.json(message, { status: 201 }));
  return { db, env, http, send: (changes = {}) => sendRequestSms(env, { id: 1, submitId, email, phone, ...changes }) };
}

test('credentials alone or stale, unverified and unrelated sender evidence never enable SMS', async t => {
  const { env, send, http } = await fixture(t);
  assert.ok(smsSenderReady(env));
  assert.ok(smsSenderReady({ ...env, HIPOWER_SMS_SENDER: capability({ registration: 'toll-free' }) }));
  for (const field of ['HIPOWER_RECEIPTS_ENABLED', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'HIPOWER_SMS_SENDER']) {
    const before = env[field];
    delete env[field];
    assert.equal(smsSenderReady(env), false);
    assert.equal(await send(), 'unavailable');
    env[field] = before;
  }
  for (const change of [
    { verified: false }, { optOutReady: 'true' }, { registration: 'pending' }, { revoked: true },
    { source: 'other' }, { purpose: 'marketing' }, { accountSid: 'AC' + '9'.repeat(32) },
    { messagingServiceSid: account }, { verifiedAt: 'unknown' },
    { verifiedAt: new Date(Date.now() - 86401000).toISOString() },
    { verifiedAt: new Date(Date.now() + 60000).toISOString() },
  ]) {
    env.HIPOWER_SMS_SENDER = capability(change);
    assert.equal(await send(), 'unavailable');
  }
  env.HIPOWER_SMS_SENDER = '{';
  assert.equal(await send(), 'unavailable');
  assert.equal(http.mock.callCount(), 0);
});

test('one private receipt uses the verified service and no identifying details in the body', async t => {
  const { send, db, http } = await fixture(t);
  const before = db.prepare('SELECT total_changes() AS n').get().n;
  assert.equal(await send(), 'accepted');
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n, before);
  assert.equal(http.mock.callCount(), 1);
  const [url, init] = http.mock.calls[0].arguments;
  assert.equal(url, 'https://api.twilio.com/2010-04-01/Accounts/' + account + '/Messages.json');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
  assert.deepEqual(Object.fromEntries(init.body), {
    To: phone, MessagingServiceSid: service,
    Body: 'HiPowerInc received your request via GreenPut. No appointment has been booked. Reply STOP to opt out or HELP for help.',
  });
});

test('another submit, changed contact, missing or withdrawn SMS choice blocks the handoff', async t => {
  const { db, send, http } = await fixture(t);
  for (const change of [{ submitId: 99 }, { id: 2 }, { phone: '+12025550149' }, { email: 'other@example.com' }]) {
    assert.equal(await send(change), 'suppressed');
  }
  for (const assignment of [
    'sms_consent=0', 'sms_consent_at=NULL', "sms_consent_version='other'",
    "host='hipowerinc.com'", "status='unsubscribed'", "status='spam'",
  ]) {
    db.exec('SAVEPOINT original');
    db.exec('UPDATE leads SET ' + assignment);
    assert.equal(await send(), 'suppressed');
    db.exec('ROLLBACK TO original; RELEASE original');
  }
  assert.equal(http.mock.callCount(), 0);
});

for (const contact of [phone, email]) {
  const kind = contact === phone ? 'phone' : 'email';
  test('a wildcard withdrawal by ' + kind + ' vetoes the original request permission', async t => {
    const { env, send, http } = await fixture(t);
    const event = await appendConsentRecord(env, {
      subjectId: await subjectIdFor(env, contact), channel: 'sms', purpose: '*',
      eventType: 'revoke', captureMethod: 'sms_inbound',
    });
    assert.equal(event.status, 201);
    assert.equal(await send(), 'suppressed');
    assert.equal(http.mock.callCount(), 0);
  });

  test('internal do-not-contact by ' + kind + ' vetoes SMS', async t => {
    const { env, send, http } = await fixture(t);
    await addInternalDnc(env, { [kind]: contact, channels: ['sms'] });
    assert.equal(await send(), 'suppressed');
    assert.equal(http.mock.callCount(), 0);
  });
}

test('a failed suppression read blocks SMS without emitting raw error data', async t => {
  const { env, send, http } = await fixture(t);
  const prepare = env.DB.prepare;
  env.DB.prepare = sql => {
    if (sql.includes('internal_dnc')) throw new Error(phone);
    return prepare(sql);
  };
  assert.equal(await send(), 'failed');
  assert.equal(http.mock.callCount(), 0);
});

test('no retries or raw logs for provider failures, opt-outs and uncertain outcomes', async t => {
  const { send, http } = await fixture(t);
  const logs = ['error', 'log', 'warn'].map(method => t.mock.method(console, method, () => {}));
  for (const [reply, expected] of [
    [() => Response.json({ code: 21610, message: phone }, { status: 400 }), 'suppressed'],
    [() => Response.json({ message: phone }, { status: 403 }), 'failed'],
    [() => Response.json({ message: phone }, { status: 503 }), 'unknown'],
    [() => Response.json({ ...message, sid: null }, { status: 201 }), 'unknown'],
    [() => Response.json({ ...message, status: 'failed' }, { status: 201 }), 'failed'],
    [() => Response.json({ ...message, to: '+12025550149' }, { status: 201 }), 'unknown'],
    [() => { throw new Error(email); }, 'unknown'],
  ]) {
    const before = http.mock.callCount();
    http.mock.mockImplementation(reply);
    assert.equal(await send(), expected);
    assert.equal(http.mock.callCount(), before + 1);
  }
  for (const log of logs) assert.equal(log.mock.callCount(), 0);
});
