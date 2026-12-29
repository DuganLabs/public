import '../../services/leads/test/_ts.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { d1, acceptCurrentTerms } from '../../services/leads/test/_d1.mjs';
import worker from '../../services/leads/src/index.js';
import { CONSENT_VERSION, renderedConsent } from '../../libs/greenput/src/consent.js';
import site from '../../services/tenant-site/tenants/hipowerinc/content.json' with { type: 'json' };
import { checkPilotLead } from './pilot-lead.mjs';
import { checkPrivateRequest } from './verify-private-request.mjs';

// Actual Leads Worker and schema, in memory. All external calls terminate here.
async function fixture(t, { fields = {}, receipts = true, routed = false } = {}) {
  const { db, DB } = d1();
  t.after(() => db.close());
  const host = 'private.hipowerinc.com';
  const payload = {
    email: 'request@example.com', source: site.source, host, page: 'https://' + host + '/lead-form',
    name: 'Fixture', phone: '+12025550144', service: site.leadForm.services[0], zip: '90001',
    token: 'fixture', consentChecked: true, consentVersion: CONSENT_VERSION, consentText: renderedConsent(site, 'lead'),
  };
  if (routed) {
    db.exec("UPDATE contractors SET active=1, notify_email='operator@example.com'");
    acceptCurrentTerms(db);
  }
  const env = {
    DB, TURNSTILE_SECRET_KEY: 'fixture', BOOKING_LINK_SECRET: 'fixture',
    HIPOWER_RECEIPTS_ENABLED: String(receipts), EMAIL_FROM: 'sender@example.com',
    EMAIL: { send: async () => ({ messageId: 'fixture' }) },
  };
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    return Response.json({ success: true, hostname: host, action: 'lead' });
  });
  const submit = async patch => {
    const pending = [];
    const response = await worker.fetch(new Request('https://leads.internal/lead', {
      method: 'POST', body: JSON.stringify({ ...payload, ...patch }),
    }), env, { waitUntil: p => pending.push(p) });
    await Promise.all(pending);
    assert.equal(response.status, 200);
  };
  await submit(fields);
  const { id, created_at: at } = db.prepare('SELECT id,created_at FROM leads WHERE id=1').get();
  const args = ['--lead-id=' + id, '--created-at=' + at];
  const query = (sql, params) => {
    assert.match(sql, /^SELECT /);
    assert.match(sql, /WHERE l.id=\? AND l.created_at=\?/);
    const rows = db.prepare(sql).all(...params);
    for (const row of rows) assert.deepEqual(Object.keys(row), ['outcome']);
    return { rows };
  };
  const check = async (input = args) => {
    const before = fetch.mock.callCount();
    db.exec('PRAGMA query_only=ON');
    try {
      const result = await checkPrivateRequest(input, query);
      assert.equal(fetch.mock.callCount(), before);
      for (const value of [payload.email, payload.phone, payload.zip, payload.name, at, '@']) {
        assert.ok(!JSON.stringify(result).includes(value));
      }
      return result;
    } finally {
      db.exec('PRAGMA query_only=OFF');
    }
  };
  return { db, args, submit, check };
}

test('private request checks only the original submission and cannot pass the public F23 predicate', async t => {
  const { db, args, check, submit } = await fixture(t);
  await submit({ consentChecked: false });
  const result = await check();
  assert.equal(result.status, 'PASS');
  assert.match(result.detail, /unrouted.*Provider accepted.*Delivery remains unverified/);
  assert.equal((await checkPilotLead(args, (sql, judge, params) => judge(db.prepare(sql).all(...params)))).status, 'FAIL');
  assert.equal((await check(['--lead-id=2', args[1]])).status, 'FAIL');
  assert.equal((await check([args[0], '--created-at=2025-01-01T00:00:00.000Z'])).status, 'FAIL');
});

test('a routed operator email cannot substitute for a private acknowledgement', async t => {
  const { db, check } = await fixture(t, { routed: true, receipts: false });
  assert.equal(db.prepare("SELECT count(*) AS n FROM lead_events WHERE type='notified'").get().n, 1);
  const result = await check();
  assert.equal(result.status, 'SKIPPED');
  assert.match(result.detail, /routed.*No acknowledgement/);
});

test('a later checkbox or different page, purpose or version cannot repair the first submit', async t => {
  for (const fields of [
    { consentChecked: false }, { page: 'https://private.hipowerinc.com/' },
    { consentText: renderedConsent(site, 'signup') }, { consentVersion: 'other' },
  ]) await t.test(Object.keys(fields)[0], async child => {
    const { db, check, submit } = await fixture(child, { fields });
    await submit({});
    assert.equal(db.prepare("SELECT count(*) AS n FROM consent_events WHERE event='submit'").get().n, 2);
    assert.equal((await check()).status, 'FAIL');
  });
});

test('rejects incomplete requests, conflicting decisions and misbound receipt events', async t => {
  const { db, check } = await fixture(t);
  for (const change of [
    "UPDATE leads SET host='hipowerinc.com'", "UPDATE leads SET source='other'",
    "UPDATE leads SET name=' '", "UPDATE leads SET phone=NULL", "UPDATE leads SET zip='bad'",
    "UPDATE leads SET service='unlisted'", "UPDATE leads SET status='spam'", 'UPDATE leads SET tenant_id=NULL',
    'UPDATE leads SET duplicate_of=2', "UPDATE leads SET turnstile='fail'", 'UPDATE leads SET turnstile_verified_at=NULL',
    'UPDATE leads SET consent_at=NULL', "UPDATE leads SET consent_text_hash='wrong'",
    "UPDATE lead_events SET tenant_id=2 WHERE type='receipt_accepted'",
    "UPDATE lead_events SET meta='invalid' WHERE type='receipt_claimed'",
    "UPDATE lead_events SET meta=json_set(meta,'$.submitId',4) WHERE type='receipt_accepted'",
    "UPDATE lead_events SET meta=json_set(meta,'$.channel','sms') WHERE type='receipt_claimed'",
    "UPDATE lead_events SET type='receipt_accepted' WHERE type='receipt_claimed'",
    "INSERT INTO lead_events(lead_id,tenant_id,type) VALUES(1,1,'routed')",
    "INSERT INTO lead_events(lead_id,tenant_id,type,meta) SELECT lead_id,tenant_id,type,meta FROM lead_events WHERE type='receipt_accepted'",
  ]) {
    db.exec('SAVEPOINT example');
    db.exec(change);
    assert.equal((await check()).status, 'FAIL', change);
    db.exec('ROLLBACK TO example; RELEASE example');
  }
});

test('keeps suppression, failure, ambiguous response and interrupted claims distinct', async t => {
  const { db, check } = await fixture(t);
  const outcome = db.prepare("SELECT id FROM lead_events WHERE type='receipt_accepted'").get();
  for (const [state, expected] of [['suppressed', 'FAIL'], ['failed', 'FAIL'], ['unknown', 'SKIPPED']]) {
    db.prepare("UPDATE lead_events SET type=? WHERE id=?").run('receipt_' + state, outcome.id);
    const result = await check();
    assert.equal(result.status, expected);
    assert.ok(result.detail.includes(state));
  }
  db.exec("DELETE FROM lead_events WHERE type='receipt_unknown'");
  assert.equal((await check()).status, 'SKIPPED');
});

test('no default lookup, malformed references stay offline and errors are redacted', async () => {
  const id = '--lead-id=1', at = '--created-at=2025-01-01T00:00:00.000Z';
  let calls = 0;
  for (const args of [[], [id], [at], [id, id], [id, at, '--live'], [id, at, at],
    ['--lead-id=01', at], [id, '--created-at=no'], [id, '--created-at=9999-01-01T00:00:00.000Z']]) {
    assert.notEqual((await checkPrivateRequest(args, () => calls++)).status, 'PASS');
  }
  assert.equal(calls, 0);
  const previous = process.env.VERIFY_D1_ID;
  try {
    process.env.VERIFY_D1_ID = 'override';
    assert.equal((await checkPrivateRequest([id, at])).detail, 'database override refused');
  } finally {
    if (previous === undefined) delete process.env.VERIFY_D1_ID;
    else process.env.VERIFY_D1_ID = previous;
  }
  const sensitive = 'internal-detail@example.com';
  for (const query of [() => { throw new Error(sensitive); }, () => ({ error: sensitive }),
    () => ({ skipped: sensitive }), () => ({ rows: [{ outcome: sensitive }] })]) {
    const result = await checkPrivateRequest([id, at], query);
    assert.notEqual(result.status, 'PASS');
    assert.ok(!result.detail.includes(sensitive));
  }
});
