import '../../leads/test/_ts.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import leads from '../../leads/src/index.js';
import { createDsarRequest, verifyDsarRequest } from '../../leads/src/dsar.js';
import { setupEnrollment, issuer } from './_enrollment.mjs';

export const api = issuer + '/api/account';
export const page = issuer + '/';
export async function account(t) {
  const context = await setupEnrollment(t, ['049-consumer-governance', '054-consumer-requests']);
  const { portal, env, get } = context;
  const member = portal.account('owner');
  env.GREENPUT_OWNER_ID = member.subject;
  const ledger = { DB: env.DB, DSAR_SIGNING_SECRET: crypto.randomUUID(),
    CONSENT_ENC_KEY: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))) };
  const reads = [];
  env.GREENPUT_DSAR_MODE = 'reviewed';
  env.LEADS = { fetch: (url, init) => {
    assert.equal(init.method, 'GET');
    assert.match(url, /^https:\/\/leads\.internal\/dsar\/requests\/dsar_[0-9a-f]+$/);
    reads.push(url);
    return leads.fetch(new Request(url, init), ledger);
  } };
  // Synthetic receipts only. No public intake, reviewer actions or delivery.
  async function open(type, person = member) {
    const result = await createDsarRequest(ledger, {
      requestType: type, contact: person.email, source: 'greenput', intakeChannel: 'web_form',
    });
    assert.equal(result.status, 201);
    assert.equal(result.body.verification.dispatched, false);
    const { requestUid, subjectId, clock } = result.body.request;
    const check = createHash('sha256').update(JSON.stringify([requestUid, subjectId, person.email])).digest('hex');
    portal.db.prepare('INSERT INTO consumer_data_requests SELECT ?,id,email_verified_at,?,?,?,? FROM consumer_accounts WHERE id=?')
      .run(requestUid, subjectId, check, type, clock.receivedAt, person.subject);
    return requestUid;
  }
  const verify = async uid => {
    const result = await verifyDsarRequest(ledger, uid, { code: 'fixture' }, Date.now(), {
      verifier: { checkCode: async ({ code }) => code === 'fixture' },
    });
    assert.equal(result.status, 200);
  };
  const event = (uid, action, at, expiry = null) => portal.db.prepare(
    'INSERT INTO consumer_data_request_events VALUES (?,?,?,?,?,?,?)'
  ).run(crypto.randomUUID(), uid, action, action === 'download' ? 'self' : 'operator',
    action === 'download' ? null : 'synthetic-review', at, expiry);
  const overview = async () => {
    const res = await get(api);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control'), /no-store/);
    return (await res.json()).data;
  };
  return { ...context, member, open, verify, event, reads, overview };
}
