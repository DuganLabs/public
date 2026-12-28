import test from 'node:test';
import assert from 'node:assert/strict';
import { bookedRequest } from './_service-requests.mjs';

test('a stale times link never redirects before verifying its scope or revives withdrawn work', async t => {
  const { s, path } = await bookedRequest(t);
  s.portal.exec(`UPDATE consumer_service_bookings SET booked_at='2025-10-30T16:00:00Z';
    UPDATE jobs SET status='invoiced',job_number='#4801',actual_start='2025-11-02T05:30:00Z',
      actual_end='2025-11-02T06:30:00Z',invoiced_at='2025-11-02T07:10:00Z'`);
  s.env.HIPOWER_WORK_RECEIPT_ENABLED = 'true';
  const target = path + '?page=1';
  const saved = await s.open(target);
  assert.equal(saved.response.status, 303);
  assert.equal(saved.response.headers.get('location'), path);
  const current = await s.open(path);
  assert.match(current.html, /Invoice number · #4801/);
  assert.equal((await current.post('withdraw')).status, 303);
  const redirected = await s.open(target);
  assert.equal(redirected.response.status, 303);
  assert.equal(redirected.response.headers.get('location'), path);
  const withdrawn = await s.open(path);
  assert.match(withdrawn.html, /You withdrew permission/);
  assert.ok(!withdrawn.form('review') && !withdrawn.form('book') && !withdrawn.form('withdraw'));
  assert.doesNotMatch(withdrawn.html, /Recorded work time|Invoice number|#4801/);
  for (const invalid of [target + '&page=2', target + '&payments=2', path + '?payments=2',
    '/requests/' + crypto.randomUUID() + '?page=1']) {
    const { response } = await s.open(invalid);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('location'), null);
  }
  s.portal.exec(`INSERT INTO customers (id,workspace_id,first_name,last_name,created_by)
    VALUES ('changed','test-business','Different','Client','tester');
    UPDATE consumer_provider_links SET customer_id='changed'`);
  const detached = await s.open(target);
  assert.equal(detached.response.status, 404);
  assert.equal(detached.response.headers.get('location'), null);
  assert.doesNotMatch(detached.html, /Reopen this request|Appointment in|Invoice number/);
});

test('repairing a receipt before withdrawal preserves both the reviewed request and its appointment', async t => {
  const { s, path } = await bookedRequest(t);
  const db = s.portal;
  const records = () => db.prepare(`SELECT r.id, b.job_id, j.status, j.scheduled_start, j.scheduled_end,
      b.time_zone, r.created_at, q.quote_low, q.quote_high, m.id AS fee, m.status AS fee_status
    FROM consumer_service_requests r JOIN consumer_service_bookings b ON b.request_id=r.id
    JOIN jobs j ON j.id=b.job_id JOIN pricing_quote_sessions q ON q.id=r.session_id
    JOIN lead_meter_events m ON m.job_id=j.id AND m.lead_id=q.lead_id`).all();
  const before = records();
  assert.equal(before.length, 1);
  db.exec(`SAVEPOINT receipt;
    UPDATE consumer_service_bookings SET time_zone='private-zone';
    UPDATE consumer_service_requests SET created_at='private-date';
    UPDATE pricing_quote_sessions SET quote_low=NULL;
    UPDATE jobs SET scheduled_end='private-end'`);
  const partial = await s.open(path);
  assert.equal(partial.response.status, 200);
  assert.match(partial.html, /Appointment time unavailable/);
  assert.match(partial.html, /Estimated price unavailable/);
  assert.match(partial.html, /Request date unavailable/);
  assert.ok(partial.form('withdraw') && !partial.form('book') && !partial.form('review'));
  assert.doesNotMatch(partial.html, /private-(?:date|zone|end)|Appointment in UTC|\$0\.00/);
  // The customer still has the original form open when the source recovers.
  db.exec('ROLLBACK TO receipt; RELEASE receipt');
  const response = await partial.post('withdraw');
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), path);
  const history = await s.open('/requests');
  assert.ok(history.html.includes(path));
  assert.match(history.html, /Scheduled · Contact withdrawn/);
  const after = await s.open(path);
  assert.match(after.html, /You withdrew permission/);
  assert.match(after.html, /Appointment in America\/Chicago/);
  assert.match(after.html, /90 minutes/);
  assert.doesNotMatch(after.html, /Appointment time unavailable|Request date unavailable|Estimated price unavailable/);
  assert.ok(!after.form('withdraw') && !after.form('book') && !after.form('review'));
  assert.equal(db.prepare('SELECT revoke_source FROM consent_records').get().revoke_source, 'consumer_account');
  assert.deepEqual(records(), before);
});
