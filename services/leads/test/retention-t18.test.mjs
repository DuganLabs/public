// greenput T18 (brief F16): retention schedule, F12 policy feed, dry-run/live retention job runner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import {
  RETENTION_SCHEDULE, validateRetentionSchedule, buildPrivacyPolicyRetentionFeed, runRetentionJob,
  RetentionScheduleError, RetentionJobError, CONSENT_MIN_RETENTION_DAYS, AUDIT_MIN_RETENTION_DAYS, PSEUDONYM_PREFIX,
} from '../src/retention.js';

// Fixture PII (example.com / 555-01xx fictional ranges only).
const PII = {
  email1: 'alice.fixture@example.com',
  email2: 'bob.fixture@example.com',
  email3: 'carol.fixture@example.com',
  name1: 'Alice Fixture',
  name2: 'Bob Fixture',
  phone1: '+15555550101',
  phone2: '+15555550102',
  interest: 'Roof leak in the kitchen',
  zip: '92660',
};
const PII_STRINGS = Object.values(PII);

const NOW = Date.parse('2026-12-18T20:00:00.000Z');
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();

function setup() {
  const x = d1();
  x.env = { DB: x.DB, IP_SALT: 't18-salt' };
  x.req = (method, path, body, headers = {}) => worker.fetch(
    new Request('https://leads.internal' + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    x.env,
    { waitUntil() {} },
  );
  return x;
}

function insertLead(db, { email, name, phone, created, consentRecordId = null, marketing = 'blocked', status = 'confirmed' }) {
  db.prepare(`INSERT INTO leads (email, name, interest, source, host, consent_version, ip_hash, user_agent, created_at, phone, zip, consent_at, status, consent_record_id, marketing_outbound)
    VALUES (?, ?, ?, 'greenput', 'greenput.com', 'v2', 'iphash', 'UA/1.0', ?, ?, ?, ?, ?, ?, ?)`)
    .run(email, name, PII.interest, created, phone, PII.zip, created, status, consentRecordId, marketing);
  return Number(db.prepare('SELECT id FROM leads WHERE email = ?').get(email).id);
}

function seedConsent(db, leadId, at) {
  db.prepare(`INSERT INTO consent_disclosures (version_id, content_hash, text, created_at) VALUES ('dv-t18', 'h', 'disclosure text', ?)`).run(at);
  const r = db.prepare(`INSERT INTO consent_ledger (subject_id, channel, purpose, seller_id, event_type, disclosure_version_id, recorded_at, retention_until, capture_method)
    VALUES ('sub_fixture', 'sms', 'marketing', 'seller', 'grant', 'dv-t18', ?, ?, 'web_form')`).run(at, daysAgo(-1));
  const id = Number(r.lastInsertRowid);
  db.prepare('UPDATE leads SET consent_record_id = ? WHERE id = ?').run(id, leadId);
  db.prepare(`INSERT INTO consent_ledger_contacts (ledger_id, subject_id, contact_enc, created_at) VALUES (?, 'sub_fixture', 'enc', ?)`).run(id, at);
  db.prepare(`INSERT INTO consent_events (lead_id, event, source, consent_version, created_at) VALUES (?, 'submit', 'greenput', 'v2', ?)`).run(leadId, at);
  db.prepare(`INSERT INTO consent_texts (text_hash, version, text, created_at) VALUES ('th-t18', 'v2', 'consent text', ?)`).run(at);
  db.prepare(`INSERT INTO precontact_decisions (decision_id, evaluated_at, decision, reasons, channel, seller_id, recipient_hash, recipient_masked)
    VALUES ('pcd_t18', ?, 'deny', '[]', 'sms', 'seller', 'rh', '+1***0101')`).run(at);
  return id;
}

function seed(x) {
  const db = x.db;
  const oldId = insertLead(db, { email: PII.email1, name: PII.name1, phone: PII.phone1, created: daysAgo(2000), marketing: 'allowed' });
  const old2 = insertLead(db, { email: PII.email2, name: PII.name2, phone: PII.phone2, created: daysAgo(1500) });
  const fresh = insertLead(db, { email: PII.email3, name: 'Carol Fixture', phone: '+15555550103', created: daysAgo(10) });
  const rec = seedConsent(db, oldId, daysAgo(2000));
  // old2 had recent contact through a routing event -> not expired
  db.prepare(`INSERT INTO lead_events (lead_id, type, at) VALUES (?, 'notified', ?)`).run(old2, daysAgo(30));
  return { oldId, old2, fresh, rec };
}

const snapshot = (db) => JSON.stringify({
  leads: db.prepare('SELECT * FROM leads ORDER BY id').all(),
  ledger: db.prepare('SELECT * FROM consent_ledger ORDER BY id').all(),
  contacts: db.prepare('SELECT * FROM consent_ledger_contacts ORDER BY ledger_id').all(),
  queue: db.prepare('SELECT * FROM opt_out_review_queue ORDER BY id').all(),
});

const clone = (o) => JSON.parse(JSON.stringify(o));
const assertNoPii = (obj, label) => {
  const s = JSON.stringify(obj);
  for (const p of [...PII_STRINGS, 'Carol Fixture', '+15555550103', 'Roof leak']) assert.ok(!s.includes(p), label + ' leaked ' + p);
  assert.ok(!/@example\.com/.test(s), label + ' leaked an email');
  assert.ok(!/\+1555\d+/.test(s), label + ' leaked a phone');
};

// ---------------------------------------------------------------- schedule validation

test('schedule: repo schedule is valid and covers every dl-leads table', () => {
  assert.equal(validateRetentionSchedule(RETENTION_SCHEDULE), RETENTION_SCHEDULE);
  const x = setup();
  const tables = x.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'").all().map((r) => r.name);
  const covered = new Set(RETENTION_SCHEDULE.categories.map((c) => c.table));
  for (const t of tables) assert.ok(covered.has(t), 'table not in retention schedule: ' + t);
  for (const c of RETENTION_SCHEDULE.categories) {
    for (const k of ['id', 'table', 'label', 'trigger', 'action', 'legalBasis']) assert.ok(typeof c[k] === 'string' && c[k], c.id + ' missing ' + k);
    assert.ok(c.retentionDays > 0, c.id);
    assert.equal(typeof c.lawyer_review_pending, 'boolean');
  }
  assert.ok(RETENTION_SCHEDULE.categories.every((c) => c.lawyer_review_pending === true));
});

test('schedule: consent/disclosure >= 4y and audit log >= 24m', () => {
  const by = Object.fromEntries(RETENTION_SCHEDULE.categories.map((c) => [c.id, c]));
  for (const id of ['consent_records', 'consent_disclosures', 'consent_events', 'consent_texts']) {
    assert.ok(by[id].retentionDays >= CONSENT_MIN_RETENTION_DAYS, id);
    assert.equal(by[id].trigger, 'last_use');
  }
  assert.ok(by.compliance_audit_log.retentionDays >= AUDIT_MIN_RETENTION_DAYS);
});

test('archive decisions remain append-only beyond the proposed audit interval', async () => {
  const category = RETENTION_SCHEDULE.categories.find(c => c.table === 'tenant_archive_decisions');
  assert.equal(category.action, 'append_only_retain');
  assert.equal(category.trigger, 'event_recorded');
  assert.equal(category.retentionMonths, 24);
  assert.equal(category.lawyer_review_pending, true);
  assert.equal(category.runner, undefined);
  const { db, DB } = setup();
  const tenant = db.prepare("INSERT INTO tenants (slug, name, domain) VALUES ('archive', 'Archive', 'archive.example')").run().lastInsertRowid;
  const digest = 'a'.repeat(64);
  db.prepare(`INSERT INTO tenant_site_configs (tenant_id,version,status,manifest_json,manifest_sha256)
    VALUES (?,1,'published','{}',?)`).run(tenant, digest);
  db.prepare(`INSERT INTO tenant_archive_decisions
    (tenant_id,version,slug,manifest_sha256,record_sha256,action,actor,recorded_at)
    VALUES (?,1,'sample',?,?,'release','primary_owner',?)`).run(tenant, digest, 'b'.repeat(64), daysAgo(900));
  const decisions = () => db.prepare('SELECT * FROM tenant_archive_decisions').all();
  const before = decisions();
  const report = await runRetentionJob({ db: DB, now: NOW, mode: 'live' });
  assert.equal(report.categories.tenant_archive_decisions.skipped, 'retained_by_policy');
  assert.deepEqual(decisions(), before);
  assert.throws(() => db.exec("UPDATE tenant_archive_decisions SET action='withdraw'"), /append-only/);
  assert.throws(() => db.exec('DELETE FROM tenant_archive_decisions'), /append-only/);
  assert.deepEqual(decisions(), before);
});

test('schedule: validator fails loudly on bad entries', () => {
  const mut = (id, patch) => { const s = clone(RETENTION_SCHEDULE); Object.assign(s.categories.find((c) => c.id === id), patch); return s; };
  assert.throws(() => validateRetentionSchedule(mut('consent_records', { retentionDays: 1460 })), RetentionScheduleError);
  assert.throws(() => validateRetentionSchedule(mut('consent_disclosures', { retentionDays: 365 })), /4 years/);
  assert.throws(() => validateRetentionSchedule(mut('consent_events', { retentionDays: 1000 })), RetentionScheduleError);
  assert.throws(() => validateRetentionSchedule(mut('compliance_audit_log', { retentionDays: 729 })), /24 months/);
  assert.throws(() => validateRetentionSchedule(mut('leads_pii', { trigger: '' })), /missing trigger/);
  assert.throws(() => validateRetentionSchedule(mut('leads_pii', { retentionDays: 0 })), /retention period/);
  assert.throws(() => validateRetentionSchedule(mut('leads_pii', { retentionDays: -5 })), /retention period/);
  assert.throws(() => validateRetentionSchedule(mut('bookings', { lawyer_review_pending: undefined })), /lawyer_review_pending/);
  assert.throws(() => validateRetentionSchedule(mut('bookings', { action: 'drop_everything' })), /unknown action/);
  const missing = clone(RETENTION_SCHEDULE); missing.categories = missing.categories.filter((c) => c.id !== 'consent_records');
  assert.throws(() => validateRetentionSchedule(missing), /required category missing: consent_records/);
  assert.throws(() => validateRetentionSchedule(null), RetentionScheduleError);
  assert.throws(() => validateRetentionSchedule({ version: 'x', categories: [] }), RetentionScheduleError);
  // boundary values pass
  validateRetentionSchedule(mut('consent_records', { retentionDays: 1461 }));
  validateRetentionSchedule(mut('compliance_audit_log', { retentionDays: 730 }));
});

// ---------------------------------------------------------------- F12 feed

test('F12 feed: deterministic, sorted, PII-free, carries periods and flags', () => {
  const a = buildPrivacyPolicyRetentionFeed();
  const b = buildPrivacyPolicyRetentionFeed(RETENTION_SCHEDULE);
  assert.deepEqual(a, b);
  assert.equal(a.generatedFromVersion, RETENTION_SCHEDULE.version);
  assert.equal(a.lawyer_review_pending, true);
  const ids = a.categories.map((c) => c.id);
  assert.deepEqual(ids, [...ids].sort());
  assert.equal(a.categories.length, RETENTION_SCHEDULE.categories.length);
  const consent = a.categories.find((c) => c.id === 'consent_records');
  assert.equal(consent.period, '4 years');
  assert.equal(consent.retentionDays, 1461);
  assert.equal(a.categories.find((c) => c.id === 'compliance_audit_log').period, '24 months');
  for (const c of a.categories) {
    assert.ok(c.period && c.triggerText && c.legalBasis);
    assert.equal(c.lawyer_review_pending, true);
    assert.equal(c.table, undefined);
  }
  assert.throws(() => buildPrivacyPolicyRetentionFeed({ version: 'v', categories: [] }), RetentionScheduleError);
});

test('routes: policy feed + schedule are read-only and served', async () => {
  const x = setup();
  const r = await x.req('GET', '/consent/retention/policy');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), buildPrivacyPolicyRetentionFeed());
  const s = await x.req('GET', '/consent/retention/schedule');
  assert.equal(s.status, 200);
  assert.equal((await s.json()).version, RETENTION_SCHEDULE.version);
  assert.equal((await x.req('POST', '/consent/retention/policy', {})).status, 404);
  // existing consent routes still work
  assert.notEqual((await x.req('GET', '/consent/disclosures/nope')).status, 500);
});

// ---------------------------------------------------------------- dry-run

test('dry-run (default): counts expired vs active, mutates nothing', async () => {
  const x = setup();
  const ids = seed(x);
  const before = snapshot(x.db);
  const events = [];
  const rep = await runRetentionJob({ db: x.DB, now: NOW, auditSink: (e) => events.push(e) });
  assert.equal(rep.mode, 'dry-run');
  assert.equal(rep.dryRun, true);
  assert.equal(rep.status, 'ok');
  assert.equal(rep.categories.leads_pii.eligibleCount, 1); // oldId only: old2 had contact 30 days ago, fresh is new
  assert.equal(rep.categories.leads_pii.processedCount, 0);
  assert.equal(rep.categories.leads_pii.preservedStubCount, 1);
  assert.equal(rep.categories.consent_ledger_contacts.eligibleCount, 1);
  assert.equal(rep.categories.consent_ledger_contacts.processedCount, 0);
  assert.equal(rep.totals.processedCount, 0);
  assert.equal(snapshot(x.db), before);
  assert.equal(events.length, 1);
  assert.equal(events[0].mode, 'dry-run');
  assert.ok(ids.rec > 0);
});

test('route: run defaults to dry-run; GET run is dry-run', async () => {
  const x = setup();
  seed(x);
  const before = snapshot(x.db);
  const r = await x.req('POST', '/consent/retention/run', {});
  assert.equal(r.status, 200);
  const rep = await r.json();
  assert.equal(rep.mode, 'dry-run');
  assert.equal(rep.categories.leads_pii.eligibleCount, 1);
  const g = await x.req('GET', '/consent/retention/run?mode=live');
  assert.equal(g.status, 405);
  assert.equal((await x.req('POST', '/consent/retention/run', { mode: 'wipe' })).status, 400);
  assert.equal(snapshot(x.db), before);
  assertNoPii(rep, 'route dry-run report');
});

// ---------------------------------------------------------------- live

test('live: pseudonymizes expired leads, keeps consent-proof stub, leaves active + append-only rows intact', async () => {
  const x = setup();
  const { oldId, old2, fresh, rec } = seed(x);
  const ledgerBefore = JSON.stringify(x.db.prepare('SELECT * FROM consent_ledger').all());
  const discBefore = JSON.stringify(x.db.prepare('SELECT * FROM consent_disclosures').all());
  const evBefore = JSON.stringify(x.db.prepare('SELECT * FROM consent_events').all());
  const pcdBefore = JSON.stringify(x.db.prepare('SELECT * FROM precontact_decisions').all());
  const activeBefore = JSON.stringify(x.db.prepare('SELECT * FROM leads WHERE id IN (?, ?) ORDER BY id').all(old2, fresh));
  const events = [];
  const rep = await runRetentionJob({ env: x.env, now: NOW, mode: 'live', auditSink: (e) => events.push(e) });
  assert.equal(rep.status, 'ok');
  assert.equal(rep.categories.leads_pii.processedCount, 1);
  assert.equal(rep.categories.leads_pii.preservedStubCount, 1);

  const stub = x.db.prepare('SELECT * FROM leads WHERE id = ?').get(oldId);
  assert.ok(stub, 'row preserved');
  assert.equal(stub.email, PSEUDONYM_PREFIX + oldId);
  for (const k of ['name', 'phone', 'zip', 'interest', 'ip_hash', 'user_agent']) assert.equal(stub[k], null, k);
  assert.equal(stub.consent_record_id, rec);
  assert.equal(stub.marketing_outbound, 'allowed');
  assert.equal(stub.consent_version, 'v2');
  assert.equal(stub.created_at, daysAgo(2000));
  assert.equal(stub.id, oldId);

  assert.equal(JSON.stringify(x.db.prepare('SELECT * FROM leads WHERE id IN (?, ?) ORDER BY id').all(old2, fresh)), activeBefore);
  assert.equal(JSON.stringify(x.db.prepare('SELECT * FROM consent_ledger').all()), ledgerBefore);
  assert.equal(JSON.stringify(x.db.prepare('SELECT * FROM consent_disclosures').all()), discBefore);
  assert.equal(JSON.stringify(x.db.prepare('SELECT * FROM consent_events').all()), evBefore);
  assert.equal(JSON.stringify(x.db.prepare('SELECT * FROM precontact_decisions').all()), pcdBefore);
  // sealed contact copy older than 4 years purged; ledger stub remains
  assert.equal(rep.categories.consent_ledger_contacts.processedCount, 1);
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM consent_ledger_contacts').get().n, 0);

  // idempotent: a second live run finds nothing new
  const again = await runRetentionJob({ env: x.env, now: NOW, mode: 'live' });
  assert.equal(again.categories.leads_pii.eligibleCount, 0);
  assertNoPii(rep, 'live report');
  assertNoPii(events, 'live audit events');
});

test('live: review-queue excerpts scrubbed only when reviewed and expired', async () => {
  const x = setup();
  const ins = (sid, status, created, reviewed) => x.db.prepare(`INSERT INTO opt_out_review_queue (subject_id, contact_hash, classification, status, due_at, reviewed_at, created_at, message_excerpt_enc)
    VALUES (?, 'h', 'free_text_opt_out', ?, ?, ?, ?, 'enc')`).run(sid, status, created, reviewed, created);
  ins('s1', 'confirmed_opt_out', daysAgo(2000), daysAgo(1999));
  ins('s2', 'pending', daysAgo(2000), null);
  ins('s3', 'false_positive', daysAgo(10), daysAgo(9));
  const rep = await runRetentionJob({ env: x.env, now: NOW, mode: 'live' });
  assert.equal(rep.categories.opt_out_review_queue.processedCount, 1);
  const rows = x.db.prepare('SELECT subject_id, message_excerpt_enc FROM opt_out_review_queue ORDER BY id').all();
  assert.equal(rows[0].message_excerpt_enc, null);
  assert.equal(rows[1].message_excerpt_enc, 'enc');
  assert.equal(rows[2].message_excerpt_enc, 'enc');
});

test('route: live requires internal bearer and refuses read-only actors', async () => {
  const x = setup();
  const { oldId } = seed(x);
  assert.equal((await x.req('POST', '/consent/retention/run', { mode: 'live' })).status, 503); // unconfigured
  x.env.OPT_OUT_API_SECRET = 'test-secret';
  assert.equal((await x.req('POST', '/consent/retention/run', { mode: 'live' })).status, 401);
  assert.equal((await x.req('POST', '/consent/retention/run', { mode: 'live' }, { authorization: 'Bearer wrong' })).status, 401);
  assert.equal((await x.req('POST', '/consent/retention/run', { mode: 'live' }, { authorization: 'Bearer test-secret', 'x-owner-email': 'svc-test-owner' })).status, 403);
  assert.equal(x.db.prepare('SELECT email FROM leads WHERE id = ?').get(oldId).email, PII.email1);
  const ok = await x.req('POST', '/consent/retention/run', { mode: 'live' }, { authorization: 'Bearer test-secret' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).categories.leads_pii.processedCount, 1);
  assert.equal(x.db.prepare('SELECT email FROM leads WHERE id = ?').get(oldId).email, PSEUDONYM_PREFIX + oldId);
});

// ---------------------------------------------------------------- audit event

test('audit event: counts only, zero PII, allow-listed fields', async () => {
  for (const mode of ['dry-run', 'live']) {
    const x = setup();
    seed(x);
    const events = [];
    const rep = await runRetentionJob({ env: x.env, now: NOW, mode, auditSink: { write: async (e) => { events.push(e); } } });
    assert.equal(events.length, 1);
    const ev = events[0];
    assert.deepEqual(Object.keys(ev).sort(), ['categories', 'eligibleCount', 'evaluatedAt', 'mode', 'preservedStubCount', 'processedCount', 'runId', 'scheduleVersion', 'status', 'type']);
    assert.equal(ev.mode, mode);
    assert.equal(ev.status, 'ok');
    assert.equal(ev.evaluatedAt, new Date(NOW).toISOString());
    for (const c of Object.values(ev.categories)) assert.deepEqual(Object.keys(c).sort(), ['eligibleCount', 'preservedStubCount', 'processedCount']);
    assertNoPii(ev, mode + ' audit event');
    assertNoPii(rep, mode + ' report');
  }
});

// ---------------------------------------------------------------- loud failure

test('loud failure: DB error throws RetentionJobError with PII-free report', async () => {
  const x = setup();
  seed(x);
  const broken = { prepare: () => { throw new Error('D1_ERROR: disk exploded near ' + PII.email1); } };
  await assert.rejects(
    runRetentionJob({ db: broken, now: NOW, mode: 'live' }),
    (e) => {
      assert.ok(e instanceof RetentionJobError);
      assert.equal(e.report.status, 'failed');
      assert.equal(e.report.error.code, 'db_error');
      assert.equal(e.report.error.stage, 'apply');
      assertNoPii(e.report, 'failure report');
      assertNoPii({ m: e.message }, 'failure message');
      return true;
    },
  );
  // mid-run failure on a real DB: drop a purge target table's column via a missing table is fine (absent tables skip),
  // so force an error by breaking prepare after the first calls.
  let n = 0;
  const flaky = { prepare: (sql) => { if (++n > 6) throw new Error('boom ' + PII.phone1); return x.DB.prepare(sql); } };
  await assert.rejects(runRetentionJob({ db: flaky, now: NOW }), (e) => e instanceof RetentionJobError && e.report.status === 'failed');

  await assert.rejects(runRetentionJob({ db: x.DB, now: NOW, mode: 'nope' }), (e) => e.report.error.code === 'invalid_mode');
  await assert.rejects(runRetentionJob({ now: NOW }), (e) => e.report.error.code === 'db_unavailable');
  const bad = clone(RETENTION_SCHEDULE); bad.categories[3].retentionDays = 1;
  await assert.rejects(runRetentionJob({ db: x.DB, now: NOW, schedule: bad }), (e) => e.report.error.code === 'invalid_schedule');
});

test('loud failure: audit sink error throws; route reports 500 failure', async () => {
  const x = setup();
  seed(x);
  await assert.rejects(
    runRetentionJob({ env: x.env, now: NOW, auditSink: () => { throw new Error('sink down ' + PII.name1); } }),
    (e) => {
      assert.ok(e instanceof RetentionJobError);
      assert.equal(e.report.error.code, 'audit_sink_error');
      assertNoPii(e.report, 'sink failure report');
      return true;
    },
  );
  x.env.RETENTION_AUDIT_SINK = () => { throw new Error('sink down'); };
  const r = await x.req('POST', '/consent/retention/run', {});
  assert.equal(r.status, 500);
  assert.equal((await r.json()).error.code, 'audit_sink_error');

  x.env.RETENTION_AUDIT_SINK = undefined;
  x.env.DB = { prepare: () => { throw new Error('D1 down ' + PII.email2); } };
  const r2 = await x.req('POST', '/consent/retention/run', {});
  assert.equal(r2.status, 500);
  const body = await r2.json();
  assert.equal(body.status, 'failed');
  assertNoPii(body, 'route failure body');
});

test('F11: when the compliance audit log exists, each run appends one counts-only admin_action entry', async (t) => {
  const x = setup();
  const has = x.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'compliance_audit_log'").get();
  if (!has) { t.skip('F11 audit log (T13) not on this checkout'); return; }
  seed(x);
  await runRetentionJob({ env: x.env, now: NOW });
  await runRetentionJob({ env: x.env, now: NOW, mode: 'live' });
  const rows = x.db.prepare('SELECT * FROM compliance_audit_log ORDER BY id').all();
  const mine = rows.filter((r) => r.subject_id === 'system_retention_job');
  assert.equal(mine.length, 2);
  assert.equal(mine[0].event_category, 'admin_action');
  assert.equal(mine[0].event_action, 'retention_job_dry_run');
  assert.equal(mine[1].event_action, 'retention_job_live');
  assertNoPii(mine, 'F11 entries');
  const mod = await import('../src/audit-log.js');
  const v = await mod.verifyAuditChain(x.env);
  assert.ok(v.status === 200 || v.body?.ok !== false);
});

test('F11: audit log write failure fails the job loudly', async (t) => {
  const x = setup();
  const has = x.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'compliance_audit_log'").get();
  if (!has) { t.skip('F11 audit log (T13) not on this checkout'); return; }
  seed(x);
  const db = { prepare: (sql) => { if (/compliance_audit_log/.test(sql) && /INSERT/.test(sql)) throw new Error('audit insert failed'); return x.DB.prepare(sql); } };
  await assert.rejects(runRetentionJob({ env: { DB: db }, now: NOW }), (e) => e instanceof RetentionJobError && e.report.error.code === 'audit_sink_error');
});

test('F11: all-digit UUID prefixes in runId are not falsely rejected as phone numbers', async (t) => {
  const x = setup();
  const has = x.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'compliance_audit_log'").get();
  if (!has) { t.skip('F11 audit log (T13) not on this checkout'); return; }
  seed(x);
  for (const runId of [
    'ret_30908237-6106-43c9-88e7-75b181039165',
    'ret_57052535-7181-49f4-aedf-0942c386b7b3',
  ]) {
    const rep = await runRetentionJob({ env: x.env, now: NOW, runId });
    assert.equal(rep.status, 'ok');
    assert.equal(rep.runId, runId);
  }
});
