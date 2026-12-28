import test from 'node:test';
import assert from 'node:assert/strict';
import { issuer } from './_enrollment.mjs';
import { account, api, page } from './_account-status.mjs';

test('the verified account sees live F15 status, independent local action and updated deadline', async t => {
  const { open, verify, event, get, overview, db } = await account(t);
  const uid = await open('correction');
  const read = () => db.prepare('SELECT * FROM dsar_requests WHERE request_uid=?').get(uid);
  const entry = read();
  assert.deepEqual((await overview()).requests, [{
    type: 'correction', status: 'pending_verification', requestedAt: entry.received_at, dueAt: entry.due_at,
  }]);
  const status = async () => {
    const res = await get(page);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control'), /private, no-store/);
    assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
    return res.text();
  };
  assert.match(await status(), /Correction · Verification required/);
  await verify(uid);
  event(uid, 'correct', Date.now());
  const changed = (await overview()).requests[0];
  assert.equal(changed.status, 'verified');
  assert.equal(changed.accountAction, 'correct');
  const later = new Date(Date.parse(entry.due_at) + 86400000).toISOString();
  db.prepare("UPDATE dsar_requests SET status='in_progress',due_at=?,extension_reason='internal-note' WHERE request_uid=?")
    .run(later, uid);
  assert.equal((await overview()).requests[0].dueAt, later);
  const html = await status();
  assert.match(html, /Correction · In review/);
  assert.match(html, /Account name corrected/);
  assert.doesNotMatch(html + JSON.stringify(await overview()), /internal-note|subject_id|requestUid|dsar_|synthetic-review|owner@example/);
  db.prepare("UPDATE dsar_requests SET status='fulfilled' WHERE request_uid=?").run(uid);
  assert.equal((await overview()).requests[0].dueAt, null);
  assert.doesNotMatch(await status(), /Response due/);
});

test('status requires the exact universal account, reviewed mode and verified actor', async t => {
  const { env, get, run, signed, member, player, portal, open, reads, owner } = await account(t);
  await open('erasure', player);
  assert.deepEqual((await (await get(api)).json()).data.requests, []);
  await open('export');
  for (const cookie of ['', member.cookie, player.cookie, await signed('other@example.com')]) {
    assert.equal((await get(api, cookie)).status, 403);
  }
  env.GREENPUT_OWNER_ID = player.subject;
  assert.equal((await get(api)).status, 403);
  env.GREENPUT_OWNER_ID = member.subject;
  assert.equal((await get(api + '?actor=player')).status, 404);
  assert.equal((await run(api, { method: 'POST', headers: { cookie: owner } })).status, 405);
  assert.equal((await get('account.t4bs.com/api/account')).status, 404);
  assert.equal((await get('greenput.com/api/account')).status, 404);
  portal.db.prepare('UPDATE consumer_accounts SET email_verified_at=NULL WHERE id=?').run(member.subject);
  assert.equal((await get(api)).status, 403);
  delete env.GREENPUT_DSAR_MODE;
  assert.equal((await get(api)).status, 404);
  assert.equal((await get(page)).status, 404);
  assert.equal(reads.length, 0);
});

test('a mismatched case or unavailable binding cannot expose a cached case or disable the rest of the account', async t => {
  const { env, portal, db, get, overview, member, open, verify, event } = await account(t);
  const first = await open('access');
  await open('erasure');
  await verify(first);
  event(first, 'release', Date.now(), Date.now() + 60000);
  const binding = env.LEADS;
  env.LEADS = { fetch: (url, init) => url.endsWith(first) ? new Response(null, { status: 503 }) : binding.fetch(url, init) };
  const partial = async () => {
    const report = await overview();
    assert.equal(report.requestsUnavailable, true);
    assert.deepEqual(report.requests.map(r => r.type), ['erasure']);
    const html = await (await get(page)).text();
    assert.match(html, /Some statuses are unavailable/);
    assert.match(html, /Refresh status/);
    assert.doesNotMatch(html, /Account release approved|Access · |dsar_/);
  };
  await partial();
  env.LEADS = binding;
  const subject = db.prepare('SELECT subject_id FROM dsar_requests WHERE request_uid=?').get(first).subject_id;
  const change = value => db.prepare('UPDATE dsar_requests SET subject_id=? WHERE request_uid=?').run(value, first);
  change('sub_' + '9'.repeat(64));
  await partial();
  change(subject);
  db.prepare("UPDATE dsar_requests SET intake_channel='api' WHERE request_uid=?").run(first);
  await partial();
  db.prepare("UPDATE dsar_requests SET intake_channel='web_form' WHERE request_uid=?").run(first);
  portal.db.prepare("UPDATE consumer_accounts SET email='changed@example.com' WHERE id=?").run(member.subject);
  assert.equal((await get(api)).status, 403);
  portal.db.prepare("UPDATE consumer_accounts SET email=? WHERE id=?").run(member.email, member.subject);
  portal.db.prepare("UPDATE consumer_data_requests SET account_check='stale' WHERE request_uid=?").run(first);
  await partial();
  portal.db.prepare("UPDATE consumer_accounts SET email_verified_at='2026-01-02T00:00:00Z' WHERE id=?").run(member.subject);
  assert.deepEqual((await overview()).requests, []);
  assert.equal((await overview()).requestsUnavailable, false);
});

test('check at most five cases, prioritizing a verified unexpired release until consumed', async t => {
  const { get, overview, open, verify, event, reads, portal } = await account(t);
  const uid = await open('access');
  const at = Date.now();
  const expires = at + 60000;
  event(uid, 'release', at, expires);
  assert.equal((await overview()).requests[0].deliveryExpiresAt, undefined);
  await verify(uid);
  assert.match(await (await get(page)).text(), /Account release approved until/);
  for (let i = 0; i < 6; i++) await open('correction');
  reads.length = 0;
  const changes = () => portal.db.prepare('SELECT total_changes() n').get().n;
  const before = changes();
  const summary = await overview();
  assert.equal(changes(), before);
  assert.equal(reads.length, 5);
  assert.equal(summary.requests.length, 5);
  assert.equal(summary.requestsLimited, true);
  assert.equal(summary.requests[0].deliveryExpiresAt, expires);
  assert.doesNotMatch(JSON.stringify(summary), /dsar_|synthetic-review|sub_|@/);
  event(uid, 'download', Date.now());
  assert.ok((await overview()).requests.every(item => !item.deliveryExpiresAt));
});

test('expired, future or revoked delivery never counts as available', async t => {
  const { open, verify, event, overview } = await account(t);
  const now = Date.now();
  for (const offset of [-120000, 120000]) {
    const uid = await open('export');
    await verify(uid);
    event(uid, 'release', now + offset, now + offset + 60000);
  }
  const approved = await open('access');
  await verify(approved);
  event(approved, 'release', now, now + 60000);
  assert.equal((await overview()).requests.filter(r => r.deliveryExpiresAt).length, 1);
  const revoked = await open('erasure');
  await verify(revoked);
  event(revoked, 'erase', Date.now());
  assert.ok((await overview()).requests.every(r => !r.deliveryExpiresAt));
});

test('a release consumed during F15 lookup cannot stay available on the account', async t => {
  const { open, verify, event, env, overview, reads } = await account(t);
  const uid = await open('export');
  await verify(uid);
  const at = Date.now();
  event(uid, 'release', at, at + 60000);
  const binding = env.LEADS;
  env.LEADS = { fetch: async (...args) => {
    const response = await binding.fetch(...args);
    event(uid, 'download', Date.now());
    return response;
  } };
  const { requests } = await overview();
  assert.equal(reads.length, 1);
  assert.equal(requests[0].deliveryExpiresAt, undefined);
  assert.equal(requests[0].accountAction, 'download');
});

test('recheck the actor and subject after F15 replies, then recover without exposing stale cases', async t => {
  const { open, portal, member, player, env, overview, get } = await account(t);
  const uid = await open('access');
  const { subject_id, verified_at } = portal.db.prepare('SELECT * FROM consumer_data_requests WHERE request_uid=?').get(uid);
  const binding = env.LEADS;
  const duringLookup = change => {
    env.LEADS = { fetch: async (...args) => {
      const response = await binding.fetch(...args);
      change();
      return response;
    } };
  };
  duringLookup(() => portal.db.prepare('INSERT INTO consumer_data_subject_links (consumer_id,verified_at,subject_id) VALUES (?,?,?)')
    .run(player.subject, verified_at, subject_id));
  const hidden = await overview();
  assert.deepEqual(hidden.requests, []);
  assert.equal(hidden.requestsUnavailable, true);
  env.LEADS = binding;
  portal.db.prepare('UPDATE consumer_data_subject_links SET consumer_id=? WHERE subject_id=?').run(member.subject, subject_id);
  assert.equal((await overview()).requests[0].type, 'access');
  const updateLink = portal.db.prepare('UPDATE consumer_data_subject_links SET verified_at=? WHERE subject_id=?');
  updateLink.run('2025-01-01T00:00:00Z', subject_id);
  assert.deepEqual((await overview()).requests, []);
  updateLink.run(verified_at, subject_id);
  duringLookup(() => portal.db.prepare("UPDATE consumer_accounts SET email_verified_at='2026-01-02T00:00:00Z' WHERE id=?").run(member.subject));
  const html = await (await get(page)).text();
  assert.doesNotMatch(html, /Access · Verification required/);
  assert.match(html, /Refresh status/);
  env.GREENPUT_ADMIN_HANDOFF_ENABLED = 'true';
  env.GREENPUT_TEAM_REVIEW_ENABLED = 'true';
  assert.equal((await get(issuer + '/join/workspaces', member.cookie)).status, 200);
});

test('the wrong event type cannot imply a correction or a delivery, and an F15 mismatch recovers', async t => {
  const { open, verify, event, overview, db } = await account(t);
  const access = await open('access');
  const correction = await open('correction');
  await verify(access);
  await verify(correction);
  event(access, 'correct', Date.now());
  event(correction, 'release', Date.now(), Date.now() + 60000);
  const snapshot = await overview();
  assert.equal(snapshot.requests.length, 2);
  assert.ok(snapshot.requests.every(item => !item.accountAction && !item.deliveryExpiresAt));
  const change = type => db.prepare('UPDATE dsar_requests SET request_type=? WHERE request_uid=?').run(type, access);
  change('export');
  assert.deepEqual((await overview()).requests.map(item => item.type), ['correction']);
  change('access');
  assert.equal((await overview()).requestsUnavailable, false);
});
