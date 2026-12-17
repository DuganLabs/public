// T35 (greenput F30): the dl-mail-events queue consumer feeds Cloudflare Email Sending events to /mail-event.
import './_ts.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { hashEmail } from '../src/suppression.js';

const at = '2026-12-17T10:00:00.000Z';
const ev = (type, recipient, bounce) => ({ type, source: { type: 'email.sending', domain: 'notify.greenput.com' }, payload: { recipient, ...(bounce ? { bounce: { type: bounce } } : {}) }, metadata: { eventTimestamp: at } });

function batch(bodies) {
  const log = [];
  return {
    log,
    messages: bodies.map((body, i) => ({ id: String(i), body, ack: () => log.push([i, 'ack']), retry: () => log.push([i, 'retry']) })),
  };
}
const setup = (extra = {}) => {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 'doi-secret-for-tests', ...extra };
  x.reasons = async (email) => x.db.prepare('SELECT reason FROM suppressions WHERE email_hash = ?').all(await hashEmail(x.env, email)).map((r) => r.reason);
  return x;
};

test('provider hard bounce, complaint and third soft bounce each suppress the address; other events are dropped', async () => {
  const x = setup({ MAIL_EVENTS_SECRET: 'events-secret' });
  const b = batch([
    ev('cf.email.sending.message.bounced', 'hard@example.invalid', 'hard'),
    ev('cf.email.sending.message.complained', 'complaint@example.invalid'),
    ev('cf.email.sending.message.bounced', 'soft@example.invalid', 'soft'),
    ev('cf.email.sending.message.bounced', 'soft@example.invalid', 'soft'),
    ev('cf.email.sending.message.delivered', 'ok@example.invalid'),
    ev('cf.email.sending.message.deferred', 'later@example.invalid', 'soft'),
  ]);
  await worker.queue(b, x.env);
  assert.deepEqual(b.log, [[0, 'ack'], [1, 'ack'], [2, 'ack'], [3, 'ack'], [4, 'ack'], [5, 'ack']]);
  assert.deepEqual(await x.reasons('soft@example.invalid'), [], 'two soft bounces do not suppress yet');
  const third = batch([ev('cf.email.sending.message.bounced', 'soft@example.invalid', 'soft')]);
  await worker.queue(third, x.env);
  assert.deepEqual(third.log, [[0, 'ack']]);
  assert.deepEqual(await x.reasons('hard@example.invalid'), ['hard_bounce']);
  assert.deepEqual(await x.reasons('complaint@example.invalid'), ['complaint']);
  assert.deepEqual(await x.reasons('soft@example.invalid'), ['soft_bounce_limit']);
  assert.deepEqual(await x.reasons('ok@example.invalid'), []);
  assert.deepEqual(await x.reasons('later@example.invalid'), []);
});

test('events are retried, not dropped, while MAIL_EVENTS_SECRET is missing', async () => {
  const x = setup();
  const b = batch([ev('cf.email.sending.message.complained', 'c@example.invalid')]);
  await worker.queue(b, x.env);
  assert.deepEqual(b.log, [[0, 'retry']]);
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM suppressions').get().n, 0);
});

test('dl-leads consumes dl-mail-events in production only', () => {
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const [prod, staging = ''] = toml.split('[env.staging]');
  assert.match(prod, /\[\[queues\.consumers\]\]\s*\nqueue = "dl-mail-events"/);
  assert.doesNotMatch(staging, /queues/);
});
