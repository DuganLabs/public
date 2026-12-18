// greenput T12 (brief F10): backend pre-contact compliance gate tests.
// Covers federal 8am-9pm quiet hours boundaries, stricter state windows (FL/OK/WA), time zone resolution from
// explicit zone / state / ZIP / area code (DST-aware), unknown zone fail-closed, National DNC block with PEWC and EBR
// overrides (expired EBR blocked), the fail-closed 31-day staleness guard (alertOwner), internal DNC and revocation
// overrides, and the structured decision log (D1 + audit sink, no raw PII).
import './_ts.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { subjectIdFor } from '../src/consent-ledger.js';
import { capturePewc } from '../src/pewc.js';
import { addInternalDnc } from '../src/opt-out.js';
import {
  precontactGate, createMemoryDncProvider, resolveRecipientLocation, localParts, quietHoursWindow, evaluateEbr,
  stateFromZip, AREA_CODE_COUNT, DNC_MAX_AGE_MS, DAY_MS,
} from '../src/precontact.js';

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));
const DISC = 'Test disclosure: I agree to receive marketing calls and texts, including by automated technology, from Seller Acme at the number provided.';
const SELLER = 'seller-acme';

function setup() {
  const x = d1();
  x.env = { DB: x.DB, TURNSTILE_SECRET_KEY: 's', CONSENT_ENC_KEY: KEY, IP_SALT: 't12-salt' };
  x.req = (method, path, body) => worker.fetch(
    new Request('https://leads.internal' + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    x.env,
    { waitUntil() {} },
  );
  return x;
}

// 555-01xx fictional range only.
let seq = 0;
async function leadWithPewc(x, phone, { pewc = true } = {}) {
  seq += 1;
  const r = await x.env.DB.prepare(
    "INSERT INTO leads (email, name, source, host, consent_version, phone) VALUES (?, 'Test', 'greenput', 'example.com', 'v2', ?)",
  ).bind('t12-' + seq + '@example.com', phone).run();
  const id = r.meta.last_row_id;
  if (pewc) {
    const c = await capturePewc(x.env, { leadId: id, disclosureText: DISC, sellerId: SELLER, consented: true, channels: ['call', 'sms'], turnstile: 'pass' });
    assert.equal(c.status, 201);
  }
  return id;
}

async function revoke(x, phone, channel = 'sms') {
  const subjectId = await subjectIdFor(x.env, phone);
  const rv = await x.req('POST', '/consent/records', { subjectId, channel, purpose: 'marketing', sellerId: SELLER, eventType: 'revoke', captureMethod: 'api' });
  assert.ok(rv.status < 300, 'revoke status ' + rv.status);
}

// Fresh scrub with nothing listed, unless told otherwise.
const fresh = (now, listed = []) => createMemoryDncProvider({ scrubbedAt: new Date(now - 2 * DAY_MS).toISOString(), listed });

// Winter (EST, UTC-5) and summer (EDT, UTC-4) instants for Eastern recipients.
const est = (hhmm, day = '2026-01-15') => Date.parse(day + 'T' + hhmm + ':00-05:00');
const edt = (hhmm, day = '2026-07-15') => Date.parse(day + 'T' + hhmm + ':00-04:00');

const NY = '+12125550101';
const FL = '+13055550102';
const OK = '+14055550103';
const WA = '+12065550104';
const CA = '+14155550105';

async function gate(x, q, now, opts = {}) {
  return precontactGate(x.env, { channel: 'sms', sellerId: SELLER, ...q }, now, { dncProvider: fresh(now), ...opts });
}

test('migration 0017 is strictly additive and the decision table is append-only', async () => {
  const sql = readFileSync(new URL('../migrations/0017_precontact_decisions.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /\bDROP\b|\bRENAME\b|\bDELETE\s+FROM\b|^\s*UPDATE\b|ALTER TABLE/im);
  const x = setup();
  const now = est('12:00');
  const id = await leadWithPewc(x, NY);
  await gate(x, { leadId: id }, now);
  await assert.rejects(x.env.DB.prepare("UPDATE precontact_decisions SET decision = 'allow'").run(), /append-only/);
  await assert.rejects(x.env.DB.prepare('DELETE FROM precontact_decisions').run(), /append-only/);
});

test('federal quiet hours: 07:59 blocked, 08:00 allowed, 20:59 allowed, 21:00 blocked (recipient local)', async () => {
  const x = setup();
  const id = await leadWithPewc(x, NY);
  const cases = [['07:59', 'deny'], ['08:00', 'allow'], ['20:59', 'allow'], ['21:00', 'deny'], ['23:30', 'deny'], ['03:00', 'deny']];
  for (const [hhmm, want] of cases) {
    const d = await gate(x, { leadId: id }, est(hhmm));
    assert.equal(d.decision, want, hhmm + ' -> ' + JSON.stringify(d.reasons));
    assert.equal(d.recipientTimezone, 'America/New_York');
    assert.equal(d.stateRule, 'federal');
    assert.equal(d.quietWindow, '08:00-21:00');
    if (want === 'deny') assert.ok(d.reasons.includes('quiet_hours'));
  }
});

test('quiet hours use the recipient local time, not the caller or server time', async () => {
  const x = setup();
  const ca = await leadWithPewc(x, CA);
  // 08:30 Eastern = 05:30 Pacific -> blocked for a California recipient.
  const d = await gate(x, { leadId: ca }, est('08:30'));
  assert.equal(d.decision, 'deny');
  assert.ok(d.reasons.includes('quiet_hours'));
  assert.equal(d.recipientTimezone, 'America/Los_Angeles');
  // 23:30 Eastern = 20:30 Pacific -> allowed.
  const e = await gate(x, { leadId: ca }, est('23:30'));
  assert.equal(e.decision, 'allow', JSON.stringify(e.reasons));
});

test('DST-aware local time via Intl.DateTimeFormat', async () => {
  assert.equal(localParts(Date.parse('2026-07-15T12:00:00Z'), 'America/New_York').time, '08:00');
  assert.equal(localParts(Date.parse('2026-01-15T12:00:00Z'), 'America/New_York').time, '07:00');
  assert.equal(localParts(Date.parse('2026-07-15T12:00:00Z'), 'America/Phoenix').time, '05:00');
  const x = setup();
  const id = await leadWithPewc(x, NY);
  // 12:30 UTC in July is 08:30 EDT (allowed); in January it is 07:30 EST (blocked).
  const summer = await gate(x, { leadId: id }, Date.parse('2026-07-15T12:30:00Z'));
  assert.equal(summer.decision, 'allow', JSON.stringify(summer.reasons));
  const winter = await gate(x, { leadId: id }, Date.parse('2026-01-15T12:30:00Z'));
  assert.equal(winter.decision, 'deny');
  assert.ok(winter.reasons.includes('quiet_hours'));
  // Boundary across DST: 21:00 EDT = 01:00 UTC next day.
  assert.equal((await gate(x, { leadId: id }, edt('20:59'))).decision, 'allow');
  assert.equal((await gate(x, { leadId: id }, edt('21:00'))).decision, 'deny');
});

test('stricter state windows FL/OK/WA (8am-8pm): 19:59 allowed, 20:00 blocked; pending lawyer review table', async () => {
  const x = setup();
  for (const [phone, st] of [[FL, 'FL'], [OK, 'OK'], [WA, 'WA']]) {
    const id = await leadWithPewc(x, phone);
    const cst = st === 'OK';
    const at = (hhmm) => (cst ? Date.parse('2026-01-15T' + hhmm + ':00-06:00') : st === 'WA' ? Date.parse('2026-01-15T' + hhmm + ':00-08:00') : est(hhmm));
    const ok = await gate(x, { leadId: id }, at('19:59'));
    assert.equal(ok.decision, 'allow', st + ' 19:59 ' + JSON.stringify(ok.reasons));
    assert.equal(ok.recipientState, st);
    assert.equal(ok.stateRule, 'state:' + st);
    assert.equal(ok.quietWindow, '08:00-20:00');
    for (const hhmm of ['20:00', '20:30', '20:59']) {
      const no = await gate(x, { leadId: id }, at(hhmm));
      assert.equal(no.decision, 'deny', st + ' ' + hhmm);
      assert.ok(no.reasons.includes('quiet_hours'));
    }
    assert.equal((await gate(x, { leadId: id }, at('07:59'))).decision, 'deny');
    assert.equal((await gate(x, { leadId: id }, at('08:00'))).decision, 'allow');
  }
  // Explicit state overrides the area-code state and the stricter rule applies.
  const ny = await leadWithPewc(x, NY);
  const d = await gate(x, { leadId: ny, state: 'FL' }, est('20:30'));
  assert.equal(d.decision, 'deny');
  assert.equal(d.stateRule, 'state:FL');
  assert.equal(quietHoursWindow('NY').rule, 'federal');
  assert.equal(quietHoursWindow(null).end, '21:00');
});

test('time zone resolution: explicit IANA -> state/ZIP -> area code; unknown fails closed', async () => {
  assert.ok(AREA_CODE_COUNT >= 300, 'area code table covers US NANP codes: ' + AREA_CODE_COUNT);
  assert.deepEqual(
    [resolveRecipientLocation({ phone: FL }).timezone, resolveRecipientLocation({ phone: '+18505550109' }).timezone, resolveRecipientLocation({ phone: OK }).timezone],
    ['America/New_York', 'America/Chicago', 'America/Chicago'],
  );
  assert.equal(resolveRecipientLocation({ phone: '+16025550109' }).timezone, 'America/Phoenix');
  assert.equal(resolveRecipientLocation({ phone: '+18085550109' }).timezone, 'Pacific/Honolulu');
  assert.equal(resolveRecipientLocation({ phone: '+19075550109' }).timezone, 'America/Anchorage');
  assert.equal(resolveRecipientLocation({ phone: CA, timezone: 'America/Denver' }).timezoneSource, 'explicit');
  assert.equal(resolveRecipientLocation({ phone: '+18005550109', state: 'CA' }).timezone, 'America/Los_Angeles');
  assert.equal(resolveRecipientLocation({ phone: '+18005550109', zip: '33101' }).state, 'FL');
  assert.equal(stateFromZip('98101'), 'WA');
  assert.equal(stateFromZip('73102'), 'OK');

  const x = setup();
  const now = est('12:00');
  // Toll-free number, no state: cannot resolve -> deny.
  const tf = await leadWithPewc(x, '+18005550106');
  const d = await gate(x, { leadId: tf }, now);
  assert.equal(d.decision, 'deny');
  assert.ok(d.reasons.includes('timezone_unresolved'), JSON.stringify(d.reasons));
  // Same number with a recipient state resolves.
  const d2 = await gate(x, { leadId: tf, state: 'NY' }, now);
  assert.equal(d2.decision, 'allow', JSON.stringify(d2.reasons));
  // Invalid explicit zone fails closed rather than falling back.
  const ny = await leadWithPewc(x, NY);
  const d3 = await gate(x, { leadId: ny, timezone: 'Mars/Base' }, now);
  assert.equal(d3.decision, 'deny');
  assert.ok(d3.reasons.includes('invalid_timezone'));
  // Multi-zone state without a matching area code fails closed.
  const d4 = await gate(x, { leadId: tf, state: 'FL' }, now);
  assert.equal(d4.decision, 'deny');
  assert.ok(d4.reasons.includes('timezone_unresolved'));
  // Explicit zone is honored for local time.
  const d5 = await gate(x, { leadId: ny, timezone: 'America/Los_Angeles' }, est('10:30')); // 07:30 Pacific
  assert.equal(d5.decision, 'deny');
  assert.equal(d5.recipientTimezone, 'America/Los_Angeles');
});

test('National DNC: listed number blocked; valid PEWC overrides; valid EBR overrides; expired/revoked EBR blocked', async () => {
  const x = setup();
  const now = est('12:00');
  const listed = fresh(now, [NY]);

  const withPewc = await leadWithPewc(x, NY);
  const a = await gate(x, { leadId: withPewc }, now, { dncProvider: listed });
  assert.equal(a.decision, 'allow', JSON.stringify(a.reasons));
  assert.equal(a.dnc.listed, true);
  assert.equal(a.decidingRecord.type, 'pewc');
  assert.ok(Number.isInteger(a.decidingRecord.id));

  // No PEWC: listed -> blocked.
  const noPewc = await leadWithPewc(x, NY.replace('0101', '0111'), { pewc: false });
  const listed2 = fresh(now, ['+12125550111']);
  const b = await gate(x, { leadId: noPewc }, now, { dncProvider: listed2 });
  assert.equal(b.decision, 'deny');
  assert.ok(b.reasons.includes('national_dnc_listed'), JSON.stringify(b.reasons));

  // Valid EBR (inquiry 30 days ago) overrides the listing.
  const c = await gate(x, { leadId: noPewc, ebr: { id: 'ebr-inq-1', type: 'inquiry', at: new Date(now - 30 * DAY_MS).toISOString() } }, now, { dncProvider: listed2 });
  assert.equal(c.decision, 'allow', JSON.stringify(c.reasons));
  assert.deepEqual(c.decidingRecord, { id: 'ebr-inq-1', type: 'ebr_inquiry' });

  // Valid EBR (transaction 12 months ago) overrides the listing.
  const d = await gate(x, { leadId: noPewc, ebr: { id: 'ebr-txn-1', type: 'transaction', at: new Date(now - 365 * DAY_MS).toISOString() } }, now, { dncProvider: listed2 });
  assert.equal(d.decision, 'allow', JSON.stringify(d.reasons));
  assert.equal(d.decidingRecord.type, 'ebr_transaction');

  // Expired EBR: inquiry 91 days ago, transaction 19 months ago.
  const e = await gate(x, { leadId: noPewc, ebr: { id: 'ebr-inq-old', type: 'inquiry', at: new Date(now - 91 * DAY_MS).toISOString() } }, now, { dncProvider: listed2 });
  assert.equal(e.decision, 'deny');
  assert.ok(e.reasons.includes('national_dnc_listed'));
  const f = await gate(x, { leadId: noPewc, ebr: { id: 'ebr-txn-old', type: 'transaction', at: '2024-05-01T00:00:00Z' } }, now, { dncProvider: listed2 });
  assert.equal(f.decision, 'deny');
  // Revoked EBR.
  const g = await gate(x, { leadId: noPewc, ebr: { id: 'ebr-rev', type: 'inquiry', at: new Date(now - DAY_MS).toISOString(), revoked: true } }, now, { dncProvider: listed2 });
  assert.equal(g.decision, 'deny');

  assert.equal(evaluateEbr({ type: 'inquiry', at: new Date(now - 90 * DAY_MS).toISOString() }, now).valid, true);
  assert.equal(evaluateEbr({ type: 'transaction', at: '2024-07-15T17:00:00Z' }, now).valid, true);
  assert.equal(evaluateEbr({ type: 'transaction', at: '2024-07-14T00:00:00Z' }, now).valid, false);

  // Not listed and no PEWC: still no marketing consent -> deny (EBR is a DNC exception, not consent).
  const h = await gate(x, { leadId: noPewc }, now);
  assert.equal(h.decision, 'deny');
  assert.ok(h.reasons.includes('no_consent'));
  const i = await gate(x, { leadId: noPewc, ebr: { type: 'inquiry', at: new Date(now - DAY_MS).toISOString() } }, now);
  assert.equal(i.decision, 'deny');
  assert.ok(i.reasons.includes('no_consent'));
});

test('DNC staleness guard: missing or > 31 days old blocks all marketing outbound with dnc_list_stale and alertOwner', async () => {
  const x = setup();
  const now = est('12:00');
  const id = await leadWithPewc(x, NY);

  const stale = createMemoryDncProvider({ scrubbedAt: new Date(now - DNC_MAX_AGE_MS - 1000).toISOString() });
  const a = await gate(x, { leadId: id }, now, { dncProvider: stale });
  assert.equal(a.decision, 'deny');
  assert.ok(a.reasons.includes('dnc_list_stale'));
  assert.equal(a.alertOwner, true);
  assert.equal(a.dnc.status, 'stale');

  const edge = createMemoryDncProvider({ scrubbedAt: new Date(now - DNC_MAX_AGE_MS).toISOString() });
  const b = await gate(x, { leadId: id }, now, { dncProvider: edge });
  assert.equal(b.decision, 'allow', JSON.stringify(b.reasons));
  assert.equal(b.alertOwner, false);

  // No provider configured at all (no scrub data): fail closed.
  const c = await precontactGate(x.env, { leadId: id, channel: 'sms', sellerId: SELLER }, now);
  assert.equal(c.decision, 'deny');
  assert.ok(c.reasons.includes('dnc_list_stale'));
  assert.equal(c.alertOwner, true);
  assert.equal(c.dnc.status, 'missing');

  // Provider error fails closed too.
  const broken = { name: 'broken', async getScrub() { throw new Error('down'); }, async isListed() { return false; } };
  const d = await gate(x, { leadId: id }, now, { dncProvider: broken });
  assert.equal(d.decision, 'deny');
  assert.equal(d.alertOwner, true);
});

test('internal DNC and revocation always block, even with PEWC or EBR', async () => {
  const x = setup();
  const now = est('12:00');

  // Revocation after PEWC.
  const rPhone = '+12125550121';
  const r = await leadWithPewc(x, rPhone);
  assert.equal((await gate(x, { leadId: r }, now)).decision, 'allow');
  await revoke(x, rPhone, 'sms');
  const a = await gate(x, { leadId: r }, now, { dncProvider: fresh(now, [rPhone]) });
  assert.equal(a.decision, 'deny');
  assert.ok(a.reasons.includes('revoked'), JSON.stringify(a.reasons));
  const a2 = await gate(x, { leadId: r, ebr: { id: 'e', type: 'transaction', at: new Date(now - DAY_MS).toISOString() } }, now);
  assert.equal(a2.decision, 'deny');
  assert.ok(a2.reasons.includes('revoked'));

  // Pluggable internal DNC check (T11) overrides PEWC.
  const p = await leadWithPewc(x, '+12125550122');
  const b = await gate(x, { leadId: p }, now, { internalDnc: async () => ({ listed: true, id: 7 }) });
  assert.equal(b.decision, 'deny');
  assert.ok(b.reasons.includes('internal_dnc'));
  assert.equal(b.decidingRecord.type, 'internal_dnc');
  const b2 = await gate(x, { leadId: p }, now, { internalDnc: async () => false });
  assert.equal(b2.decision, 'allow', JSON.stringify(b2.reasons));
  // A failing internal DNC check fails closed.
  const b3 = await gate(x, { leadId: p }, now, { internalDnc: async () => { throw new Error('x'); } });
  assert.equal(b3.decision, 'deny');

  // No internal_dnc table yet (T11 not merged): tolerated.
  assert.equal((await gate(x, { leadId: p }, now)).decision, 'allow');

  // T11 internal_dnc table (migration 0016) is present on main: use T11's addInternalDnc to list the number.
  assert.equal((await gate(x, { leadId: p }, now)).decision, 'allow');
  const add = await addInternalDnc(x.env, { phone: '+12125550122', channels: ['all'], reason: 'stop_keyword', source: 'test' });
  assert.ok(add, 'internal dnc added');
  const c = await gate(x, { leadId: p }, now);
  assert.equal(c.decision, 'deny');
  assert.ok(c.reasons.includes('internal_dnc'), JSON.stringify(c.reasons));
  // Internal DNC overrides EBR on a listed number too.
  const c2 = await gate(x, { leadId: p, ebr: { id: 'e', type: 'inquiry', at: new Date(now - DAY_MS).toISOString() } }, now, { dncProvider: fresh(now, ['+12125550122']) });
  assert.equal(c2.decision, 'deny');
  assert.ok(c2.reasons.includes('internal_dnc'));
});

test('structured decision log: every evaluation persisted with reasons, no raw PII; audit sink receives records', async () => {
  const x = setup();
  const now = est('12:00');
  const id = await leadWithPewc(x, NY);
  const sink = [];
  const a = await gate(x, { leadId: id }, now, { auditSink: async (r) => { sink.push(r); } });
  const b = await gate(x, { leadId: id }, est('06:00'), { auditSink: async (r) => { sink.push(r); } });
  assert.equal(a.logged, true);
  assert.equal(sink.length, 2);

  const { results } = await x.env.DB.prepare('SELECT * FROM precontact_decisions ORDER BY id ASC').all();
  assert.equal(results.length, 2);
  const [row1, row2] = results;
  assert.equal(row1.decision, 'allow');
  assert.equal(row2.decision, 'deny');
  assert.deepEqual(JSON.parse(row2.reasons), ['quiet_hours']);
  assert.equal(row1.deciding_record_type, 'pewc');
  assert.equal(row1.channel, 'sms');
  assert.equal(row1.recipient_timezone, 'America/New_York');
  assert.equal(row1.recipient_local_time, '2026-01-15T12:00');
  assert.equal(row1.state_rule, 'federal');
  assert.equal(row1.dnc_status, 'fresh');
  assert.equal(row1.alert_owner, 0);
  assert.match(row1.recipient_hash, /^[0-9a-f]{64}$/);
  assert.equal(row1.recipient_masked, '+1******0101');
  const dump = JSON.stringify(results) + JSON.stringify(sink) + JSON.stringify(a);
  assert.ok(!dump.includes('2125550101'), 'raw phone must not appear');

  for (const k of ['decisionId', 'evaluatedAt', 'decision', 'reasons', 'decidingRecord', 'channel', 'recipient', 'recipientLocalTime', 'recipientTimezone', 'stateRule', 'dnc', 'alertOwner']) {
    assert.ok(k in a, 'record has ' + k);
  }
});

test('routes: POST/GET /consent/precontact/check and GET /consent/precontact/decisions; existing consent routes unchanged', async () => {
  const x = setup();
  const id = await leadWithPewc(x, NY);
  // No scrub data configured in the Worker env -> fail closed, logged.
  const r = await x.req('POST', '/consent/precontact/check', { leadId: id, channel: 'sms', sellerId: SELLER });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.decision, 'deny');
  assert.ok(d.reasons.includes('dnc_list_stale'));
  assert.equal(d.alertOwner, true);
  const g = await x.req('GET', '/consent/precontact/check?leadId=' + id + '&channel=call&sellerId=' + SELLER);
  assert.equal(g.status, 200);
  assert.equal((await x.req('HEAD', '/consent/precontact/check')).status, 200);
  const list = await (await x.req('GET', '/consent/precontact/decisions')).json();
  assert.equal(list.decisions.length, 2);
  // T10 route still answers.
  const t10 = await x.req('GET', '/consent/pewc/outbound?leadId=' + id + '&channel=sms&sellerId=' + SELLER);
  assert.equal(t10.status, 200);
  assert.equal((await t10.json()).allowed, true);
  assert.equal((await x.req('GET', '/consent/unknown-route')).status, 404);
});

test('invalid input fails closed and is logged', async () => {
  const x = setup();
  const now = est('12:00');
  for (const q of [null, {}, { channel: 'email', sellerId: SELLER, phone: NY }, { channel: 'sms', phone: NY }, { channel: 'sms', sellerId: SELLER, leadId: 9999 }]) {
    const d = await gate(x, q ?? {}, now);
    assert.equal(d.decision, 'deny', JSON.stringify(q));
  }
  const { n } = await x.env.DB.prepare('SELECT COUNT(*) AS n FROM precontact_decisions').first();
  assert.equal(n, 5);
});

test('bare phone (no leadId) uses the T10 PEWC of a lead with that number; decision log table missing fails closed', async () => {
  const x = setup();
  const now = est('12:00');
  await leadWithPewc(x, NY);
  const a = await gate(x, { phone: NY }, now);
  assert.equal(a.decision, 'allow', JSON.stringify(a.reasons));
  assert.equal(a.decidingRecord.type, 'pewc');
  const b = await gate(x, { phone: CA }, now);
  assert.equal(b.decision, 'deny');
  assert.ok(b.reasons.includes('no_consent'));

  await x.env.DB.prepare('DROP TABLE precontact_decisions').run();
  const id = await leadWithPewc(x, FL);
  const c = await gate(x, { leadId: id }, now);
  assert.equal(c.decision, 'deny');
  assert.ok(c.reasons.includes('decision_log_failed'));
});
