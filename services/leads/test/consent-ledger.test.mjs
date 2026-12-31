// Consent ledger v2 (migration 0008): legal proof of consent. Replays signup -> code confirm -> unsubscribe and reads
// back the full append-only history; proves UPDATE and DELETE are rejected; proves the rebuild keeps existing rows.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { unseal, sha256, hashEmail } from '../src/ledger.js';
import { CODE_MAX_ATTEMPTS } from '../src/doi.js';

const realFetch = globalThis.fetch;
let turnstileOk = true;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: turnstileOk })); });
after(() => { globalThis.fetch = realFetch; });

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1))); // test-only key
const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3 };
const TEXT = 'Yes, email me news and updates about Demo from demo.com. I can unsubscribe at any time with the link in every email. See our Privacy policy.';
const setup = () => {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 'ledger-secret-for-tests', TURNSTILE_SECRET_KEY: 's', CONSENT_ENC_KEY: KEY };
  x.post = (path, body) => worker.fetch(new Request('https://leads.internal' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), x.env, { waitUntil() {} });
  x.signup = (o = {}) => x.post('/lead', { email: 'a@example.com', source: 'demo', host: 'demo.com', consentVersion: 'v2', consentText: TEXT, consentChecked: true, token: 'tok', siteKey: 'k', ip: '203.0.113.7', ua: 'UA', page: 'https://demo.com/', doi: DOI, ...o });
  x.history = () => x.db.prepare('SELECT * FROM consent_events ORDER BY id').all();
  x.row = () => x.db.prepare("SELECT * FROM leads WHERE email = 'a@example.com'").get();
  return x;
};

test('signup -> code confirm -> unsubscribe: the full consent history reads back, linked and append-only', async () => {
  turnstileOk = true;
  const x = setup();
  const { doi } = await (await x.signup()).json();
  assert.match(doi.code, /^\d{6}$/);
  assert.equal(doi.codeTtlMinutes, 15);
  const lead = x.row();
  assert.equal(lead.consent_version, 'v2');
  assert.equal(lead.consent_text_hash, await sha256(TEXT));
  assert.notEqual(lead.doi_code_hash, doi.code, 'the code is stored hashed, never in clear');
  assert.ok(!JSON.stringify(lead).includes(doi.code));

  const ok = await x.post('/doi/code', { email: 'A@Example.com', source: 'demo', code: doi.code, ip: '198.51.100.9', ua: 'Phone UA', page: 'https://demo.com/verify' });
  assert.deepEqual(await ok.json(), { ok: true, state: 'confirmed' });
  assert.equal(x.row().status, 'confirmed');
  assert.equal(x.row().doi_code_hash, null);
  assert.equal((await x.post('/doi', { source: 'demo', token: doi.token, act: true, doi: DOI })).status, 409, 'the fallback link dies with the code');

  await x.post('/unsubscribe', { source: 'demo', token: doi.unsub, act: true, doi: DOI, ip: '198.51.100.9', ua: 'Mail UA', page: 'https://demo.com/' });
  const h = x.history();
  assert.deepEqual(h.map((e) => e.event), ['submit', 'request', 'confirm', 'unsubscribe']);
  const [submit, request, confirm, unsub] = h;
  assert.ok(h.every((e) => e.lead_id === lead.id && e.source === 'demo' && /^\d{4}-\d\d-\d\dT.*Z$/.test(e.created_at)));
  // The submit row: who, where, what text, checkbox, Turnstile, IP and user agent.
  assert.equal(submit.email_hash, await hashEmail(x.env, 'a@example.com'));
  assert.equal(await unseal(x.env, submit.email_enc), 'a@example.com');
  assert.equal(await unseal(x.env, submit.ip_enc), '203.0.113.7');
  assert.ok(!submit.email_enc.includes('example'), 'the address is encrypted');
  assert.equal(submit.domain, 'demo.com');
  assert.equal(submit.page_url, 'https://demo.com/');
  assert.equal(submit.consent_version, 'v2');
  assert.equal(submit.text_hash, await sha256(TEXT));
  assert.equal(submit.checkbox, 1);
  assert.equal(submit.turnstile, 'pass');
  assert.equal(submit.user_agent, 'UA');
  assert.match(submit.ip_hash, /^[0-9a-f]{64}$/);
  assert.equal(request.nonce !== null, true);
  // The confirm row is its own event, linked to the consent it confirms.
  assert.equal(confirm.method, 'code');
  assert.equal(confirm.ref_event_id, submit.id);
  assert.equal(confirm.user_agent, 'Phone UA');
  assert.equal(await unseal(x.env, confirm.ip_enc), '198.51.100.9');
  assert.equal(unsub.ref_event_id, submit.id);
  // The exact consent text is kept once, keyed by its hash.
  const t = x.db.prepare('SELECT * FROM consent_texts').all();
  assert.equal(t.length, 1);
  assert.deepEqual([t[0].text_hash, t[0].version, t[0].text], [await sha256(TEXT), 'v2', TEXT]);

  // Append-only: UPDATE and DELETE are rejected on both tables, and nothing changed.
  for (const sql of ["UPDATE consent_events SET event = 'x' WHERE id = 1", 'DELETE FROM consent_events WHERE id = 1', 'DELETE FROM consent_events', "UPDATE consent_texts SET text = 'x'", 'DELETE FROM consent_texts']) {
    assert.throws(() => x.db.exec(sql), /append-only/, sql);
  }
  assert.deepEqual(x.history(), h);
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM consent_texts').get().n, 1);
});

test('every checkbox submit is recorded: failed Turnstile and repeats too, without creating a lead', async () => {
  const x = setup();
  turnstileOk = false;
  assert.equal((await x.signup({ email: 'bot@example.com' })).status, 400);
  turnstileOk = true;
  await x.signup({ doi: undefined, email: 'plain@example.com' });
  await x.signup({ doi: undefined, email: 'plain@example.com' });
  const h = x.history();
  assert.deepEqual(h.map((e) => [e.event, e.turnstile, e.lead_id === null]), [['submit', 'fail', true], ['submit', 'pass', false], ['submit', 'pass', false]]);
  assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM leads WHERE email = 'bot@example.com'").get().n, 0);
  assert.equal(x.db.prepare("SELECT consent_text_hash FROM leads WHERE email = 'plain@example.com'").get().consent_text_hash, await sha256(TEXT));
  turnstileOk = true;
});

test('the code is short-lived, capped at 5 guesses, rate limited per IP, and answers the same for unknown addresses', async () => {
  turnstileOk = true;
  const x = setup();
  const { doi } = await (await x.signup()).json();
  const wrong = doi.code === '000000' ? '111111' : '000000';
  const unknown = await x.post('/doi/code', { email: 'nobody@example.com', source: 'demo', code: doi.code, ip: '1.1.1.1' });
  const bad = await x.post('/doi/code', { email: 'a@example.com', source: 'demo', code: wrong, ip: '1.1.1.1' });
  assert.deepEqual([unknown.status, await unknown.json()], [bad.status, await bad.json()]);
  for (let i = 1; i < CODE_MAX_ATTEMPTS; i++) await x.post('/doi/code', { email: 'a@example.com', source: 'demo', code: wrong, ip: '1.1.1.' + (i + 1) });
  const locked = await x.post('/doi/code', { email: 'a@example.com', source: 'demo', code: doi.code, ip: '9.9.9.9' });
  assert.equal((await locked.json()).code, 'expired', 'after 5 wrong guesses even the right code is refused');
  assert.equal(x.row().status, 'pending');

  const y = setup();
  const d2 = (await (await y.signup()).json()).doi;
  for (let i = 0; i < 4; i++) await y.post('/doi/code', { email: 'a@example.com', source: 'demo', code: d2.code === '000000' ? '111111' : '000000', ip: '7.7.7.7' });
  y.db.exec("UPDATE leads SET doi_code_expires_at = '2020-01-01T00:00:00.000Z'"); // past the 15-minute expiry
  assert.equal((await (await y.post('/doi/code', { email: 'a@example.com', source: 'demo', code: d2.code, ip: '8.8.8.8' })).json()).code, 'expired');

  const z = setup();
  await z.signup();
  for (let i = 0; i < 10; i++) await z.post('/doi/code', { email: 'a@example.com', source: 'demo', code: '12345' + (i % 10), ip: '6.6.6.6' });
  assert.equal((await z.post('/doi/code', { email: 'a@example.com', source: 'demo', code: '999999', ip: '6.6.6.6' })).status, 429);
});

test('migration 0008 rebuilds consent_events without losing a row', () => {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files.filter((f) => f < '0008')) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.exec("INSERT INTO consent_events (lead_id, event, nonce, source, consent_version, page_url, ip_hash, user_agent, created_at) VALUES (1, 'request', 'n1', 'demo', 'v1', 'https://demo.com/', 'h', 'UA', '2026-12-14T00:00:00.000Z'), (1, 'confirm', 'n1', 'demo', 'v1', NULL, 'h', 'UA', '2026-12-14T00:01:00.000Z'), (2, 'request', 'n2', 'other', 'v1', NULL, NULL, NULL, '2026-12-14T00:02:00.000Z')");
  const before = db.prepare('SELECT id, lead_id, event, nonce, source, consent_version, page_url, ip_hash, user_agent, created_at FROM consent_events ORDER BY id').all();
  for (const f of files.filter((f) => f >= '0008')) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const afterRows = db.prepare('SELECT id, lead_id, event, nonce, source, consent_version, page_url, ip_hash, user_agent, created_at FROM consent_events ORDER BY id').all();
  assert.deepEqual(afterRows, before);
  db.exec("INSERT INTO consent_events (event, source, created_at) VALUES ('submit', 'demo', '2026-12-14T00:03:00.000Z')");
  assert.equal(db.prepare("SELECT id FROM consent_events WHERE event = 'submit'").get().id, 4, 'AUTOINCREMENT continues after the copied ids');
  assert.throws(() => db.exec("INSERT INTO consent_events (lead_id, event, nonce, source, created_at) VALUES (1, 'request', 'n1', 'demo', 'x')"), /UNIQUE/);
  const triggers = db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all().map((r) => r.name);
  assert.deepEqual(triggers, ['compliance_audit_log_no_delete', 'compliance_audit_log_no_update', 'consent_disclosures_no_delete', 'consent_disclosures_no_update', 'consent_events_no_delete', 'consent_events_no_update', 'consent_ledger_no_delete', 'consent_ledger_no_update', 'consent_texts_no_delete', 'consent_texts_no_update', 'precontact_decisions_no_delete', 'precontact_decisions_no_update', 'site_immutable', 'site_promote', 'site_receipt', 'site_save', 'tenant_archive_no_change', 'tenant_archive_no_delete', 'tenant_archive_visibility']);
});
