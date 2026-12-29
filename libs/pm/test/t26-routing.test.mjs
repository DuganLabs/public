import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRouting } from '../../../tools/pm/verify-t26-routing.mjs';
import { d1, acceptCurrentTerms } from '../../../services/leads/test/_d1.mjs';
import { routeLead } from '../../../services/leads/src/routing.js';

const created = '2026-01-01T00:00:00.000Z';
const args = ['--lead-id=1', '--created-at=' + created, '--receiver-id=1'];
const operator = { contractorId: 1, channel: 'email' };
function fixture(t, { consent = {}, wording = true } = {}) {
  const { db, DB } = d1();
  t.after(() => db.close());
  db.exec(`
    UPDATE contractors SET active = 1, notify_email = 'operator@example.com';
    INSERT INTO leads (id, email, source, host, consent_version, tenant_id, service, created_at, turnstile, turnstile_verified_at, status, consent_text_hash)
      VALUES (1, 'request@example.com', 'hipowerinc', 'hipowerinc.com', 'v1', 1, 'Lighting', '${created}', 'pass', '${created}', 'confirmed', 'original');
    -- SQLite and Node can sample different clocks on Windows. Give both
    -- manual and routed events fixed, ordered times after the submission.
    CREATE TRIGGER fixture_clock AFTER INSERT ON lead_events BEGIN
      UPDATE lead_events SET at = strftime('%Y-%m-%dT%H:%M:%fZ', '${created}', '+' || NEW.id || ' seconds')
      WHERE id = NEW.id;
    END;
  `);
  if (wording) db.prepare("INSERT INTO consent_texts VALUES ('original', 'v1', 'Synthetic wording', ?)").run(created);
  const submit = ({ lead = 1, source = 'hipowerinc', domain = 'hipowerinc.com', type = 'submit',
    checkbox = 1, turnstile = 'pass', version = 'v1', hash = 'original' } = {}) => db.prepare(
    `INSERT INTO consent_events (lead_id, source, domain, created_at, event, checkbox, turnstile, consent_version, text_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(lead, source, domain, created, type, checkbox, turnstile, version, hash);
  if (consent) submit(consent);
  acceptCurrentTerms(db);
  const event = (type, meta, tenant = 1) => db.prepare(
    'INSERT INTO lead_events (lead_id, tenant_id, type, meta) VALUES (1, ?, ?, ?)',
  ).run(tenant, type, JSON.stringify(meta));
  const route = () => event('routed', { contractorId: 1, ruleId: 1 });
  const query = async (sql, params) => ({ rows: db.prepare(sql).all(...params) });
  const check = (change = {}) => checkRouting([...args, '--operator-receipt=fixture'], query, () => ({
    source: 'hipowerinc', leadId: 1, createdAt: created, receiverId: 1, channel: 'email',
    routeEventId: db.prepare("SELECT id FROM lead_events WHERE type = 'routed'").get()?.id, routingRuleId: 1,
    notificationEventId: db.prepare("SELECT id FROM lead_events WHERE type = 'notified'").get()?.id,
    receivedAt: '2026-01-01T00:01:00.000Z', ...change,
  }));
  return { db, DB, check, event, route, query, submit };
}

test('T26 cannot substitute later, unrelated or missing consent for the exact first F23 submission', async t => {
  for (const options of [
    { wording: false }, { consent: null }, { consent: { lead: 2 } }, { consent: { type: 'confirm' } },
    { consent: { source: 'different' } }, { consent: { domain: 'www.hipowerinc.com' } },
    { consent: { checkbox: 0 } }, { consent: { turnstile: 'fail' } },
    { consent: { version: 'v2' } }, { consent: { hash: 'different' } },
  ]) {
    const { route, event, check, submit, query } = fixture(t, options);
    route();
    event('notified', operator);
    let opened = false;
    const result = await checkRouting([...args, '--operator-receipt=fixture'], query, () => { opened = true; });
    assert.equal(result.status, 'FAIL');
    assert.equal(opened, false);
    if (options.consent?.checkbox === 0) {
      submit();
      assert.equal((await check()).status, 'FAIL');
    }
  }
});

test('T26 joins consent and routing in one scoped read and rejects mixed or substituted references', async t => {
  const { route, event, query } = fixture(t);
  route();
  event('notified', operator);
  let reads = 0;
  const captured = [];
  const report = await checkRouting(args, async (sql, params) => {
    reads++;
    const { rows } = await query(sql, params);
    captured.push({ params, rows });
    return { rows };
  });
  assert.equal(report.status, 'SKIPPED'); // receipt still outstanding
  assert.equal(reads, 1);
  const [{ params, rows }] = captured;
  assert.deepEqual(params, [1, created, 1]);
  assert.equal(rows.length, 2);
  for (const row of rows) assert.deepEqual(Object.keys(row), ['lead_id', 'created_at', 'id', 'at', 'outcome', 'retry', 'rule_id']);
  assert.deepEqual(rows.map(row => row.rule_id), [1, null]);
  assert.doesNotMatch(JSON.stringify(rows), /@|Synthetic wording|original|Lighting/);
  for (const change of [{ lead_id: 2 }, { created_at: '2026-02-01T00:00:00.000Z' }]) {
    for (const altered of [[rows[0], { ...rows[1], ...change }], rows.map(row => ({ ...row, ...change }))]) {
      assert.equal((await checkRouting(args, () => ({ rows: altered }))).status, 'FAIL');
    }
  }
});

test('T26 uses the real routing history after success and replay, with no operator phone', async t => {
  const { DB, check } = fixture(t);
  const lead = { id: 1, source: 'hipowerinc', host: 'hipowerinc.com', service: 'Lighting', email: 'request@example.com' };
  let sends = 0;
  const deps = { email: async () => ({ success: ++sends > 1, error: 'SendGrid 429' }) };
  await routeLead({ DB }, lead, deps);
  assert.equal((await check()).status, 'FAIL');
  await routeLead({ DB }, lead, deps);
  await routeLead({ DB }, lead, deps);
  assert.equal(sends, 2);
  assert.equal((await check()).status, 'PASS');
});

test('T26 correlates a single email to the exact lead, source, tenant, rule and receiver', async t => {
  const { db, route, event, check } = fixture(t);
  route();
  event('notified', operator);
  event('notify_failed', { channel: 'email', to: 'homeowner' });
  assert.equal((await check()).status, 'PASS');
  for (const sql of [
    "UPDATE leads SET host = 'other.example.com'",
    "UPDATE leads SET source = 'different'",
    "UPDATE leads SET email = 'synthetic+receipt@example.com'",
    "UPDATE leads SET created_at = '2026-02-01T00:00:00.000Z'",
    "UPDATE leads SET turnstile = NULL",
    "UPDATE leads SET service = NULL",
    "UPDATE leads SET duplicate_of = 1",
    "UPDATE contractors SET active = 0",
    "UPDATE contractors SET notify_email = ' '",
    "UPDATE routing_rules SET service = 'Plumbing'",
    "UPDATE routing_rules SET zip_pattern = '999*'",
    "UPDATE lead_events SET tenant_id = NULL WHERE type = 'notified'",
    "UPDATE lead_events SET meta = json_set(meta, '$.contractorId', 2) WHERE type = 'routed'",
    "UPDATE lead_events SET meta = json_set(meta, '$.contractorId', 2) WHERE type = 'notified'",
    "UPDATE lead_events SET meta = json_set(meta, '$.kind', 'duplicate') WHERE type = 'notified'",
    "UPDATE lead_events SET meta = 'invalid-json' WHERE type = 'notified'",
    "UPDATE lead_events SET id = 4 WHERE type = 'routed'",
    "UPDATE lead_events SET type = 'unrouted' WHERE type = 'routed'",
    `INSERT INTO leads (email, source, consent_version) VALUES ('other@example.com', 'other', 'v1');
      UPDATE lead_events SET lead_id = 2 WHERE type = 'notified'`,
  ]) {
    db.exec('SAVEPOINT change');
    db.exec(sql);
    assert.equal((await check()).status, 'FAIL', sql);
    db.exec('ROLLBACK TO change; RELEASE change');
  }
});

test('T26 requires the reviewed routing event and rule even when another rule matches the same receiver', async t => {
  const { db, route, event, check } = fixture(t);
  db.exec(`INSERT INTO routing_rules (id,tenant_id,contractor_id,service,zip_pattern,priority)
    VALUES (2,1,1,'Lighting','*',200)`);
  route();
  event('notified', operator);
  assert.equal((await check()).status, 'PASS');
  for (const change of [
    { routingRuleId: 2 }, { routingRuleId: '1' }, { routingRuleId: undefined },
    { routeEventId: 2 }, { routeEventId: '1' }, { routeEventId: undefined },
  ]) assert.equal((await check(change)).status, 'FAIL');
  db.exec("UPDATE lead_events SET meta=json_set(meta,'$.ruleId',2) WHERE type='routed'");
  assert.equal((await check()).status, 'FAIL');
  db.exec("UPDATE lead_events SET meta=json_set(meta,'$.ruleId','private-marker') WHERE type='routed'");
  const result = await check();
  assert.equal(result.status, 'FAIL');
  assert.doesNotMatch(JSON.stringify(result), /private-marker/);
});

test('T26 cannot hide a competing outcome, extra attempt or unauthorized SMS', async t => {
  const { db, event, route, check } = fixture(t);
  route();
  event('notified', operator);
  for (const extra of [
    ['notified', operator], ['notified', operator, null],
    ['notified', { ...operator, contractorId: 2 }], ['notified', { ...operator, channel: 'sms' }],
    ['notify_failed', { ...operator, channel: 'sms' }], ['notify_failed', { ...operator, error: 'SendGrid 429' }],
    ['routed', { contractorId: 1, ruleId: 1 }], ['duplicate', {}], ['unrouted', {}],
  ]) {
    db.exec('SAVEPOINT extra');
    event(...extra);
    assert.equal((await check()).status, 'FAIL');
    db.exec('ROLLBACK TO extra; RELEASE extra');
  }
});

test('T26 provider acceptance alone is incomplete and an unrelated operator receipt fails', async t => {
  const { route, event, check, query } = fixture(t);
  route();
  event('notified', operator);
  assert.equal((await checkRouting(args, query)).status, 'SKIPPED');
  for (const change of [
    { source: 'another' }, { leadId: 2 }, { receiverId: 2 }, { channel: 'sms' }, { notificationEventId: 3 },
    { createdAt: '2026-01-02T00:00:00.000Z' }, { receivedAt: created }, { receivedAt: '2099-12-01T00:00:00.000Z' },
  ]) assert.equal((await check(change)).status, 'FAIL');
  const missing = await checkRouting([...args, '--operator-receipt=private-marker.json'], query);
  assert.equal(missing.status, 'FAIL');
  assert.doesNotMatch(missing.detail, /private-marker/);
});

test('T26 refuses ambiguous delivery followed by an apparent success', async t => {
  const { db, event, route, check } = fixture(t);
  route();
  for (const error of ['delivery-unknown', 'SendGrid 408', 'SendGrid 503', 'Cloudflare email send failed', 'unknown']) {
    db.exec('SAVEPOINT attempt');
    event('notify_failed', { ...operator, error });
    event('notified', { ...operator, retry: true });
    assert.equal((await check()).status, 'FAIL');
    db.exec('ROLLBACK TO attempt; RELEASE attempt');
  }
});

test('T26 stays offline on incomplete or ambiguous references and never echoes query failures', async () => {
  let reads = 0;
  const read = () => { reads++; throw Error('private marker'); };
  assert.equal((await checkRouting([], read)).status, 'SKIPPED');
  for (const bad of [args.slice(0, 2), [...args, args[0]], ['--lead-id=0', ...args.slice(1)], [args[0], '--created-at=bad', args[2]]]) {
    assert.equal((await checkRouting(bad, read)).status, 'FAIL');
  }
  assert.equal(reads, 0);
  for (const query of [read, () => ({ error: 'private marker' }), () => ({ skipped: 'private marker' })]) {
    const result = await checkRouting(args, query);
    assert.notEqual(result.status, 'PASS');
    assert.doesNotMatch(result.detail, /private marker/);
  }
});
