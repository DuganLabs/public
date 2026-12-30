// Proves the verify runner fails closed: blank, warning, skipped, thrown or missing checks never print VERIFIED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReport, pass, fail, warn, skip, normalise } from './verify-lib.mjs';
import { d1 } from '../../services/leads/test/_d1.mjs';
import { checkPilotLead } from './pilot-lead.mjs';

const run = async (checks) => {
  const out = [];
  const rep = createReport('T', (s) => out.push(s));
  for (const [n, fn] of checks) await rep.check(n, fn);
  return { code: rep.finish(), out: out.join('\n') };
};

test('all checks passed: VERIFIED, exit 0', async () => {
  const r = await run([['a', () => pass()], ['b', async () => pass('ok')]]);
  assert.equal(r.code, 0); assert.match(r.out, /VERIFIED/);
});

test('a blank check (returns undefined) fails', async () => {
  const r = await run([['a', () => pass()], ['blank', () => undefined]]);
  assert.equal(r.code, 1); assert.match(r.out, /FAILED/); assert.match(r.out, /BLANK: blank/); assert.doesNotMatch(r.out, /VERIFIED/);
});

test('a warning fails', async () => {
  const r = await run([['a', () => pass()], ['warns', () => warn('partial')]]);
  assert.equal(r.code, 1); assert.match(r.out, /WARNING: warns/); assert.doesNotMatch(r.out, /VERIFIED/);
});

test('a skipped check is INCOMPLETE, not verified', async () => {
  const r = await run([['a', () => pass()], ['skipped', () => skip('no credentials')]]);
  assert.equal(r.code, 1); assert.match(r.out, /INCOMPLETE/); assert.match(r.out, /SKIPPED: skipped/);
});

test('a thrown or failed check fails, and no checks at all is INCOMPLETE', async () => {
  const r = await run([['boom', () => { throw new Error('x'); }], ['f', () => fail('nope')]]);
  assert.equal(r.code, 1); assert.match(r.out, /FAILED/);
  const none = await run([]);
  assert.equal(none.code, 1); assert.match(none.out, /INCOMPLETE/);
});

test('truthy non-result values are blank', () => {
  for (const v of [true, 'OK', 1, {}, { status: 'ok' }]) assert.equal(normalise(v).status, 'BLANK');
});

const at = '2026-01-02T03:04:05.000Z';
const receipt = (id, timestamp = at) => ['--lead-id=' + id, '--created-at=' + timestamp];

test('F23 never looks up an absent, ambiguous or malformed pilot reference', async () => {
  const unexpected = () => assert.fail('unexpected lookup');
  const missing = await run([['AC4', () => checkPilotLead([], unexpected)]]);
  assert.equal(missing.code, 1);
  assert.match(missing.out, /INCOMPLETE/);
  for (const args of [['--lead-id=1'], receipt(0), receipt('01'), receipt(1, 'bad'), [...receipt(1), '--lead-id=2'], [...receipt(1), '--unknown']]) {
    assert.equal((await checkPilotLead(args, unexpected)).status, 'FAIL');
  }
});

test('F23 matches one verified pilot and its original consent without returning contact data', async t => {
  const { db } = d1();
  t.after(() => db.close());
  db.prepare("INSERT INTO consent_texts VALUES ('hash', 'v1', 'Synthetic request consent', ?)").run(at);
  const insert = db.prepare(`INSERT INTO leads
    (email, source, host, created_at, status, service, duplicate_of, turnstile,
     turnstile_verified_at, consent_version, consent_text_hash)
    VALUES (?, 'hipowerinc', ?, ?, ?, ?, ?, ?, ?, 'v1', 'hash')`);
  const submit = db.prepare(`INSERT INTO consent_events
    (lead_id, source, domain, created_at, event, checkbox, turnstile, consent_version, text_hash)
    VALUES (?, 'hipowerinc', ?, ?, 'submit', ?, 'pass', 'v1', ?)`);
  let index = 0;
  function fixture({ status = 'confirmed', service = 'Synthetic request', duplicate = null,
    verification = 'pass', verifiedAt = at, host = 'hipowerinc.com', checkbox = 1,
    hash = 'hash', email = 'sample' + (++index) + '@example.com' } = {}) {
    const id = insert.run(email, host, at, status, service, duplicate, verification, verifiedAt).lastInsertRowid;
    if (checkbox !== null) submit.run(id, host, at, checkbox, hash);
    return id;
  }
  const lookup = (sql, judge, params) => {
    const rows = db.prepare(sql).all(...params);
    for (const row of rows) assert.deepEqual(Object.keys(row), ['id', 'created_at']);
    return judge(rows);
  };
  const original = fixture();
  for (const options of [
    { service: null, status: 'pending' }, { service: null }, { status: 'spam' },
    { duplicate: original }, { verification: null }, { verifiedAt: null }, { verifiedAt: 'invalid' },
    { host: 'other.example.com' }, { email: 'synthetic+sample@example.com' }, { email: 'test@example.com' },
    { checkbox: null }, { hash: 'other' },
  ]) {
    assert.equal((await checkPilotLead(receipt(fixture(options)), lookup)).status, 'FAIL');
  }
  const unchecked = fixture({ checkbox: 0 });
  submit.run(unchecked, 'hipowerinc.com', at, 1, 'hash');
  assert.equal((await checkPilotLead(receipt(unchecked), lookup)).status, 'FAIL');
  assert.equal((await checkPilotLead(receipt(original, '2026-01-02T03:04:06.000Z'), lookup)).status, 'FAIL');
  assert.deepEqual(await checkPilotLead(receipt(original), lookup), pass('one matching verified, consented pilot request'));
});
