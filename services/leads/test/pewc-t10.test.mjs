// greenput T10 (brief F8): backend PEWC slice tests on top of the T9 consent ledger.
// Covers: versioned disclosure registry (new text -> new version, identical text -> same version, immutable),
// PEWC ledger write (version ID, page URL, timestamp, salted IP hash, UA, Turnstile, seller, channels),
// leads.consent_record_id linkage, the fail-closed outbound marketing gate, and regression of existing v2 submits.
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { sha256 } from '../src/ledger.js';
import { subjectIdFor } from '../src/consent-ledger.js';
import { versionDisclosure, capturePewc, marketingOutboundGate, filterMarketingOutbound, NO_MARKETING_FLAG } from '../src/pewc.js';
import { CONSENT_VERSION, consentStatement, renderedConsent } from '../../../libs/greenput/src/consent.js';

const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); });
after(() => { globalThis.fetch = realFetch; });

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));
const DISC_A = 'Test disclosure A: I agree to receive marketing calls and texts, including by automated technology, from Seller Acme at the number provided. Consent is not a condition of purchase.';
const DISC_B = DISC_A + ' Msg & data rates may apply.';

function setup() {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 't10-test-secret', TURNSTILE_SECRET_KEY: 's', CONSENT_ENC_KEY: KEY, IP_SALT: 't10-salt' };
  x.req = (method, path, body) => worker.fetch(
    new Request('https://leads.internal' + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    x.env,
    { waitUntil(p) { (x.pending ??= []).push(p); } },
  );
  return x;
}

// example.com / example.org addresses and the 555-01xx fictional range only.
let seq = 0;
async function insertLead(x, extra = {}) {
  seq += 1;
  const email = extra.email ?? `t10-${seq}@example.com`;
  const r = await x.env.DB.prepare(
    "INSERT INTO leads (email, name, source, host, consent_version, phone) VALUES (?, 'Test', ?, 'example.com', 'v2', ?)",
  ).bind(email, extra.source ?? 'greenput', extra.phone ?? null).run();
  return { id: r.meta.last_row_id, email };
}

const pewc = (leadId, over = {}) => ({
  leadId,
  disclosureText: DISC_A,
  sellerId: 'seller-acme',
  consented: true,
  channels: ['call', 'sms'],
  pageUrl: 'https://example.com/quote',
  ip: '192.0.2.10',
  userAgent: 'T10Test/1.0',
  turnstile: 'pass',
  ...over,
});

test('migration 0015 is strictly additive and defaults every lead to blocked', async () => {
  const sql = readFileSync(new URL('../migrations/0015_pewc_lead_link.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /\bDROP\b/i);
  assert.doesNotMatch(sql, /\bRENAME\b/i);
  assert.doesNotMatch(sql, /\bDELETE\b|\bUPDATE\b/i);
  const x = setup();
  const lead = await insertLead(x);
  const row = await x.env.DB.prepare('SELECT consent_record_id, marketing_outbound FROM leads WHERE id = ?').bind(lead.id).first();
  assert.equal(row.consent_record_id, null);
  assert.equal(row.marketing_outbound, 'blocked');
});

test('versioned disclosures: new text creates a new version, identical text reuses it, versions are immutable', async () => {
  const x = setup();
  const a1 = await versionDisclosure(x.env, { text: DISC_A });
  assert.equal(a1.status, 201);
  assert.equal(a1.body.created, true);
  assert.equal(a1.body.disclosure.text, DISC_A);
  assert.equal(a1.body.disclosure.contentHash, await sha256(DISC_A));

  const a2 = await versionDisclosure(x.env, { text: DISC_A });
  assert.equal(a2.status, 200);
  assert.equal(a2.body.created, false);
  assert.equal(a2.body.disclosure.versionId, a1.body.disclosure.versionId);

  const b = await versionDisclosure(x.env, { text: DISC_B });
  assert.equal(b.status, 201);
  assert.notEqual(b.body.disclosure.versionId, a1.body.disclosure.versionId);

  const { n } = await x.env.DB.prepare('SELECT COUNT(*) AS n FROM consent_disclosures').first();
  assert.equal(n, 2);

  await assert.rejects(x.env.DB.prepare("UPDATE consent_disclosures SET text = 'x' WHERE version_id = ?").bind(a1.body.disclosure.versionId).run(), /append-only/);
  await assert.rejects(x.env.DB.prepare('DELETE FROM consent_disclosures WHERE version_id = ?').bind(a1.body.disclosure.versionId).run(), /append-only/);

  // Route parity through the service binding.
  const viaRoute = await x.req('POST', '/consent/disclosures/version', { text: DISC_A });
  assert.equal(viaRoute.status, 200);
  assert.equal((await viaRoute.json()).disclosure.versionId, a1.body.disclosure.versionId);
  assert.equal((await x.req('POST', '/consent/disclosures/version', { text: '' })).status, 400);
  // T9 routes still work unchanged.
  assert.equal((await x.req('POST', '/consent/disclosures', { versionId: 'manual-v1', text: DISC_B })).status, 201);
});

test('identical text already registered by T9 under a caller version id is reused, not duplicated', async () => {
  const x = setup();
  assert.equal((await x.req('POST', '/consent/disclosures', { versionId: 'tcpa-v1', text: DISC_A })).status, 201);
  const v = await versionDisclosure(x.env, { text: DISC_A });
  assert.equal(v.body.created, false);
  assert.equal(v.body.disclosure.versionId, 'tcpa-v1');
});

test('PEWC capture writes the ledger (version, page URL, timestamp, salted IP hash, UA, Turnstile, seller, channels) and links the lead', async () => {
  const x = setup();
  const lead = await insertLead(x, { phone: '+12025550101' });
  const t0 = Date.now();
  const res = await x.req('POST', '/consent/pewc', pewc(lead.id));
  assert.equal(res.status, 201);
  const out = await res.json();
  assert.equal(out.consentRecordId, out.recordIds[0]);
  assert.equal(out.recordIds.length, 2);
  assert.equal(out.marketingOutbound, 'allowed');

  const v = await versionDisclosure(x.env, { text: DISC_A });
  const { results } = await x.env.DB.prepare('SELECT * FROM consent_ledger WHERE id IN (?, ?) ORDER BY id').bind(...out.recordIds).all();
  assert.deepEqual(results.map((r) => r.channel), ['call', 'sms']);
  const subject = await subjectIdFor(x.env, '+12025550101');
  for (const r of results) {
    assert.equal(r.subject_id, subject);
    assert.equal(r.event_type, 'grant');
    assert.equal(r.purpose, 'marketing');
    assert.equal(r.seller_id, 'seller-acme');
    assert.equal(r.disclosure_version_id, v.body.disclosure.versionId);
    assert.equal(r.disclosure_content_hash, await sha256(DISC_A));
    assert.equal(r.page_url, 'https://example.com/quote');
    assert.equal(r.ip_hash, await sha256('t10-salt:192.0.2.10'));
    assert.notEqual(r.ip_hash, '192.0.2.10');
    assert.equal(r.user_agent, 'T10Test/1.0');
    assert.equal(r.turnstile_result, 'pass');
    assert.equal(r.capture_method, 'web_form');
    assert.ok(Date.parse(r.recorded_at) >= t0 - 1000);
  }
  // No raw IP in the ledger itself (T9 convention: salted hash; ciphertext only in consent_ledger_contacts).
  assert.ok(!JSON.stringify(results).includes('192.0.2.10'));

  const row = await x.env.DB.prepare('SELECT consent_record_id, marketing_outbound FROM leads WHERE id = ?').bind(lead.id).first();
  assert.equal(row.consent_record_id, out.consentRecordId);
  assert.equal(row.marketing_outbound, 'allowed');

  // A later submission with changed disclosure text references the new version.
  const lead2 = await insertLead(x);
  const out2 = await capturePewc(x.env, pewc(lead2.id, { disclosureText: DISC_B }));
  assert.equal(out2.status, 201);
  assert.notEqual(out2.body.disclosureVersionId, v.body.disclosure.versionId);
  const lead3 = await insertLead(x);
  const out3 = await capturePewc(x.env, pewc(lead3.id));
  assert.equal(out3.body.disclosureVersionId, v.body.disclosure.versionId);
});

test('PEWC capture rejects missing consent, missing seller, unknown version; failed Turnstile stays blocked', async () => {
  const x = setup();
  const lead = await insertLead(x);
  assert.equal((await capturePewc(x.env, pewc(lead.id, { consented: false }))).status, 400);
  assert.equal((await capturePewc(x.env, pewc(lead.id, { sellerId: '' }))).status, 400);
  assert.equal((await capturePewc(x.env, pewc(lead.id, { disclosureText: undefined, disclosureVersionId: 'nope' }))).status, 422);
  assert.equal((await capturePewc(x.env, pewc(999999))).status, 404);
  assert.equal((await capturePewc(x.env, pewc(lead.id, { channels: ['email'] }))).status, 400);
  let row = await x.env.DB.prepare('SELECT consent_record_id, marketing_outbound FROM leads WHERE id = ?').bind(lead.id).first();
  assert.equal(row.consent_record_id, null);
  assert.equal(row.marketing_outbound, 'blocked');

  const f = await capturePewc(x.env, pewc(lead.id, { turnstile: 'fail' }));
  assert.equal(f.status, 201);
  assert.equal(f.body.marketingOutbound, 'blocked');
  row = await x.env.DB.prepare('SELECT marketing_outbound FROM leads WHERE id = ?').bind(lead.id).first();
  assert.equal(row.marketing_outbound, 'blocked');
  const g = await marketingOutboundGate(x.env, { leadId: lead.id, channel: 'call', sellerId: 'seller-acme' });
  assert.equal(g.allowed, false);
});

test('outbound marketing gate: blocks leads without valid PEWC, allows valid PEWC for the named seller only, fails closed', async () => {
  const x = setup();
  const plain = await insertLead(x);
  let g = await marketingOutboundGate(x.env, { leadId: plain.id, channel: 'call', sellerId: 'seller-acme' });
  assert.equal(g.allowed, false);
  assert.equal(g.reason, 'no_pewc');
  assert.equal(g.flag, NO_MARKETING_FLAG);
  assert.equal(g.flag, 'no marketing calls/texts');

  const ok = await insertLead(x, { phone: '+12025550102' });
  await capturePewc(x.env, pewc(ok.id));
  for (const channel of ['call', 'sms']) {
    g = await marketingOutboundGate(x.env, { leadId: ok.id, channel, sellerId: 'seller-acme' });
    assert.equal(g.allowed, true, channel);
    assert.equal(g.flag, null);
  }
  g = await marketingOutboundGate(x.env, { leadId: ok.id, channel: 'sms', sellerId: 'seller-other' });
  assert.equal(g.allowed, false);
  assert.equal(g.reason, 'seller_mismatch');
  g = await marketingOutboundGate(x.env, { leadId: ok.id, channel: 'sms' });
  assert.equal(g.allowed, false);
  assert.equal(g.reason, 'seller-required');
  g = await marketingOutboundGate(x.env, { leadId: ok.id, channel: 'email', sellerId: 'seller-acme' });
  assert.equal(g.allowed, false);

  // Consent to calls only: texts stay blocked.
  const callOnly = await insertLead(x);
  await capturePewc(x.env, pewc(callOnly.id, { channels: ['call'] }));
  assert.equal((await marketingOutboundGate(x.env, { leadId: callOnly.id, channel: 'call', sellerId: 'seller-acme' })).allowed, true);
  g = await marketingOutboundGate(x.env, { leadId: callOnly.id, channel: 'sms', sellerId: 'seller-acme' });
  assert.equal(g.allowed, false);
  assert.equal(g.reason, 'channel_not_consented');

  // A later revoke for that seller/channel closes the gate.
  const revoked = await insertLead(x, { phone: '+12025550103' });
  await capturePewc(x.env, pewc(revoked.id));
  const sub = await subjectIdFor(x.env, '+12025550103');
  const rv = await x.req('POST', '/consent/records', { subjectId: sub, channel: 'sms', purpose: 'marketing', sellerId: 'seller-acme', eventType: 'revoke', captureMethod: 'api' });
  assert.equal(rv.status, 201);
  assert.equal((await marketingOutboundGate(x.env, { leadId: revoked.id, channel: 'sms', sellerId: 'seller-acme' })).allowed, false);
  assert.equal((await marketingOutboundGate(x.env, { leadId: revoked.id, channel: 'call', sellerId: 'seller-acme' })).allowed, true);

  // Unknown lead and broken DB fail closed.
  assert.equal((await marketingOutboundGate(x.env, { leadId: 424242, channel: 'call', sellerId: 'seller-acme' })).allowed, false);
  assert.equal((await marketingOutboundGate({ DB: { prepare() { throw new Error('down'); } } }, { leadId: 1, channel: 'call', sellerId: 'seller-acme' })).allowed, false);

  const f = await filterMarketingOutbound(x.env, [plain.id, ok.id, callOnly.id], { channel: 'sms', sellerId: 'seller-acme' });
  assert.deepEqual(f.allowed, [ok.id]);
  assert.deepEqual(f.blocked.map((b) => b.leadId), [plain.id, callOnly.id]);
  assert.ok(f.blocked.every((b) => b.flag === NO_MARKETING_FLAG));

  const viaGet = await x.req('GET', `/consent/pewc/outbound?leadId=${ok.id}&channel=call&sellerId=seller-acme`);
  assert.equal((await viaGet.json()).allowed, true);
  assert.equal(viaGet.headers.get('cache-control'), 'private, no-store');
});

test('regression: existing v2 lead submissions still ingest, are linked to no PEWC, and are flagged no marketing', async () => {
  const x = setup();
  const res = await x.req('POST', '/lead', {
    email: 'v2-signup@example.com', source: 'greenput', host: 'example.com', consentVersion: 'v2',
    consentText: 'Yes, email me news.', consentChecked: true, token: 'tok', ip: '192.0.2.20', ua: 'UA',
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  const row = await x.env.DB.prepare("SELECT id, consent_version, consent_record_id, marketing_outbound FROM leads WHERE email = 'v2-signup@example.com'").first();
  assert.equal(row.consent_version, 'v2');
  assert.equal(row.consent_record_id, null);
  assert.equal(row.marketing_outbound, 'blocked');
  const g = await marketingOutboundGate(x.env, { leadId: row.id, channel: 'call', sellerId: 'seller-acme' });
  assert.equal(g.allowed, false);
  assert.equal(g.flag, NO_MARKETING_FLAG);

  // Optional server-side pewc payload on ingest links the record.
  const res2 = await x.req('POST', '/lead', {
    email: 'pewc-pilot@example.com', source: 'greenput', host: 'example.com', consentVersion: 'v2', token: 'tok',
    phone: '+12025550104', zip: '90210', ip: '192.0.2.21', ua: 'UA2', page: 'https://example.com/pilot',
    pewc: { disclosureText: DISC_A, sellerId: 'seller-acme', consented: true },
  });
  assert.equal(res2.status, 200);
  await Promise.all(x.pending ?? []);
  const row2 = await x.env.DB.prepare("SELECT id, consent_record_id, marketing_outbound FROM leads WHERE email = 'pewc-pilot@example.com'").first();
  assert.ok(row2.consent_record_id > 0);
  assert.equal(row2.marketing_outbound, 'allowed');
  const led = await x.env.DB.prepare('SELECT page_url, user_agent, ip_hash, turnstile_result FROM consent_ledger WHERE id = ?').bind(row2.consent_record_id).first();
  assert.equal(led.page_url, 'https://example.com/pilot');
  assert.equal(led.user_agent, 'UA2');
  assert.equal(led.ip_hash, await sha256('t10-salt:192.0.2.21'));
  assert.equal(led.turnstile_result, 'pass');
  assert.equal((await marketingOutboundGate(x.env, { leadId: row2.id, channel: 'sms', sellerId: 'seller-acme' })).allowed, true);

  // A malformed pewc payload never breaks ingestion; the lead stays blocked.
  const res3 = await x.req('POST', '/lead', {
    email: 'bad-pewc@example.com', source: 'greenput', host: 'example.com', consentVersion: 'v2', consentChecked: true, consentText: 'Yes, email me news.', token: 'tok',
    pewc: { consented: false },
  });
  assert.equal(res3.status, 200);
  const row3 = await x.env.DB.prepare("SELECT consent_record_id, marketing_outbound FROM leads WHERE email = 'bad-pewc@example.com'").first();
  assert.equal(row3.consent_record_id, null);
  assert.equal(row3.marketing_outbound, 'blocked');
});

test('regression: Warren Dec 14 v2 consent wording is unchanged', () => {
  assert.equal(CONSENT_VERSION, 'v2');
  const c = { name: 'Example', domain: 'example.com' };
  assert.equal(consentStatement(c, 'signup'), 'Yes, email me news and updates about Example from example.com. I can unsubscribe at any time with the link in every email.');
  assert.equal(consentStatement(c, 'lead'), 'Yes, Example may email me from example.com about my request. I can unsubscribe at any time with the link in every email.');
  assert.equal(consentStatement({ ...c, todo: true }, 'signup'), 'Yes, email me news from example.com, including when it launches. I can unsubscribe at any time with the link in every email.');
  assert.equal(renderedConsent(c, 'signup'), consentStatement(c, 'signup') + ' See our Privacy policy.');
});
