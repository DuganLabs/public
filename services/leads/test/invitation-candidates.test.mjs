import './_ts.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import leads from '../src/index.js';
import { ledger, recordConsentText } from '../src/ledger.js';
import { d1 } from './_d1.mjs';

test('only the internal, enabled waitlist returns masked and current confirmation evidence', async t => {
  const { DB, db } = d1();
  t.after(() => db.close());
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network access'));
  const env = { DB };
  const request = (source = 't4bs', host = 'leads.internal') => leads.fetch(new Request(
    'https://' + host + '/invitations/waitlist', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source }),
    }), env, { waitUntil: () => assert.fail('Unexpected background work') });
  const now = Date.UTC(2026, 0, 1);
  const text = await recordConsentText(env, 'v2', 'Fixture waitlist only', now);
  const row = { id: 1, email: 'reader@example.com', source: 't4bs', host: 't4bs.com', consent_version: 'v2', consent_text_hash: text };
  db.prepare("INSERT INTO leads(id,email,source,host,status,confirmed_at,consent_version,consent_text_hash) VALUES (?,?,?,?,'confirmed',?,'v2',?)")
    .run(row.id, row.email, row.source, row.host, new Date(now).toISOString(), text);
  const refEventId = await ledger(env, row, 'submit', null, { checkbox: true, turnstile: 'pass' }, now - 1000);
  assert.equal((await request()).status, 404);
  env.T4BS_WAITLIST_REVIEW_ENABLED = 'true';
  assert.equal((await request('basenative')).status, 404);
  assert.equal((await request('t4bs', 'example.com')).status, 404);
  assert.deepEqual((await (await request()).json()).entries, []);
  const confirmation = await ledger(env, row, 'confirm', crypto.randomUUID(), { refEventId, method: 'code' }, now);
  const result = await request();
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await result.json(), { before: null, entries: [
    { id: 1, confirmation, confirmedAt: new Date(now).toISOString(), masked: 'r•••@e•••' },
  ] });
  db.prepare("UPDATE leads SET status='unsubscribed' WHERE id=1").run();
  assert.deepEqual((await (await request()).json()).entries, []);
  assert.equal(network.mock.callCount(), 0);
});
