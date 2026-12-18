
// greenput T27 (F25): at commit, one Stripe invoice (test mode) per confirmed booking, the hosted invoice link emailed
// to the pilot operator, and the invoice stays unpaid until the signed webhook says paid. Stripe is stubbed.
import './_ts.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, acceptCurrentTerms } from './_d1.mjs';
import { routeLead } from '../src/routing.js';
import { applyLink } from '../src/booking.js';
import { issueBookingInvoice, handleStripeWebhook, loadStripe } from '../src/billing.js';

const SECRET = 'link-secret-for-tests';
const setup = ({ customer = true } = {}) => {
  const x = d1();
  x.db.prepare("UPDATE contractors SET notify_email = 'operator@example.com', notify_phone = '+15550001111', active = 1").run(); acceptCurrentTerms(x.db, 1, 1);
  if (customer) x.db.prepare("UPDATE tenants SET stripe_customer_id = 'cus_TEST'").run();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: SECRET };
  x.mail = [];
  x.inv = [];
  x.deps = { email: async (_e, m) => { x.mail.push(m); return { success: true }; } };
  x.stripe = async () => ({
    createStripeInvoiceItem: async () => ({ id: 'ii_' + (x.inv.length + 1) }),
    createStripeInvoice: async (_e, p) => { x.inv.push({ create: p }); return { id: 'in_' + x.inv.length, status: 'draft' }; },
    finalizeStripeInvoice: async (_e, id) => { x.inv.push({ finalize: id }); return { id, status: 'open', hosted_invoice_url: 'https://invoice.stripe.com/i/test_' + id, amount_due: 100 }; },
  });
  x.deps.stripe = x.stripe;
  return x;
};
let n = 0;
const newLead = async (x) => {
  n++;
  const l = { email: 'homeowner' + n + '@example.org', phone: '+1202555' + String(2000 + n) };
  const id = Number(x.db.prepare("INSERT INTO leads (email, name, source, host, consent_version, phone, service, zip) VALUES (?, 'Ann', 'hipowerinc', 'hipowerinc.com', 'v1', ?, 'Lighting', '92101')").run(l.email, l.phone).lastInsertRowid);
  x.mail.length = 0;
  await routeLead(x.env, { id, source: 'hipowerinc', host: 'hipowerinc.com', email: l.email, name: 'Ann', phone: l.phone, service: 'Lighting', zip: '92101', smsConsent: false }, x.deps);
  return { id, mail: x.mail.slice() };
};
const tok = (text, i = 0) => [...text.matchAll(/\/b\/([\w.-]+)/g)].map((m) => m[1])[i];
const booking = (x, id) => x.db.prepare('SELECT * FROM bookings WHERE lead_id = ?').get(id);
const creates = (x) => x.inv.filter((c) => c.create).length;

async function commit(x) {
  const { id, mail } = await newLead(x);
  await applyLink(x.env, tok(mail[0].text, 0), x.deps);
  const home = tok(x.mail.find((m) => /Confirm to lock it in/.test(m.text)).text, 0);
  return { id, home };
}

test('migration 0010 is additive: bookings gains stripe_invoice_id and hosted_invoice_url', () => {
  const cols = d1().db.prepare('PRAGMA table_info(bookings)').all().map((c) => c.name);
  for (const c of ['stripe_invoice_id', 'hosted_invoice_url', 'status', 'committed_at']) assert.ok(cols.includes(c), c);
});

test('one-sided confirmation issues no invoice; commit by both sides issues exactly one and emails the hosted link to the pilot operator', async () => {
  const x = setup();
  const { id, home } = await commit(x);
  assert.equal(creates(x), 0, 'contractor alone: no invoice');
  x.mail.length = 0;
  await applyLink(x.env, home, x.deps);
  assert.equal(booking(x, id).status, 'committed');
  assert.equal(creates(x), 1);
  const p = x.inv.find((c) => c.create).create;
  assert.equal(p.customerId, 'cus_TEST');
  assert.equal(p.pendingInvoiceItems, true);
  assert.equal(p.idempotencyKey, 'booking-' + booking(x, id).id);
  const b = booking(x, id);
  assert.equal(b.stripe_invoice_id, 'in_1');
  assert.match(b.hosted_invoice_url, /^https:\/\/invoice\.stripe\.com\//);
  const link = x.mail.find((m) => m.to === 'operator@example.com' && /invoice/.test(m.subject));
  assert.ok(link, 'pilot operator gets the hosted invoice link');
  assert.match(link.text, /https:\/\/invoice\.stripe\.com\/i\/test_in_1/);
  const inv = x.db.prepare("SELECT status, amount_paid_cents FROM invoices WHERE stripe_invoice_id = 'in_1'").get();
  assert.deepEqual([inv.status, inv.amount_paid_cents], ['open', 0], 'not paid until the webhook');
});

test('repeat confirms and retries never issue a second invoice', async () => {
  const x = setup();
  const { id, home } = await commit(x);
  await applyLink(x.env, home, x.deps);
  await applyLink(x.env, home, x.deps);
  const b = booking(x, id);
  const t = x.db.prepare('SELECT * FROM tenants WHERE id = 1').get();
  const again = await issueBookingInvoice(x.env, { id: b.id, lead_id: id }, t, { stripe: x.stripe });
  assert.equal(again.skipped, 'already-issued');
  assert.equal(creates(x), 1);
});

test('no Stripe Customer: nothing is issued', async () => {
  const x = setup({ customer: false });
  const { id, home } = await commit(x);
  await applyLink(x.env, home, x.deps);
  assert.equal(booking(x, id).status, 'committed');
  assert.equal(creates(x), 0);
  assert.equal(booking(x, id).stripe_invoice_id, null);
});

test('a Stripe failure is recorded as invoice_failed and never breaks the confirmation', async () => {
  const x = setup();
  const ok = x.stripe;
  x.deps.stripe = async () => ({ ...(await ok()), createStripeInvoice: async () => { throw Object.assign(new Error('down'), { code: 'api_down' }); } });
  const { id, home } = await commit(x);
  const r = await applyLink(x.env, home, x.deps);
  assert.equal(r.ok, true);
  assert.equal(booking(x, id).status, 'committed');
  assert.equal(booking(x, id).stripe_invoice_id, null);
  assert.ok(x.db.prepare("SELECT 1 FROM lead_events WHERE lead_id = ? AND type = 'invoice_failed'").get(id));
});

test('REAL stripe.ts: the invoice request asks for pending items and a live key is blocked', async () => {
  const x = setup();
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => { seen.push({ url: String(url), body: String(init.body) }); return new Response(JSON.stringify({ id: 'in_real', status: 'draft' }), { status: 200 }); };
  try {
    const stripe = await loadStripe();
    await stripe.createStripeInvoice({ STRIPE_SECRET_KEY: 'sk_test_x' }, { customerId: 'cus_TEST', workspaceId: 'hipowerinc', pendingInvoiceItems: true });
    assert.equal(seen[0].url, 'https://api.stripe.com/v1/invoices');
    assert.match(decodeURIComponent(seen[0].body), /pending_invoice_items_behavior=include/);
    await assert.rejects(stripe.createStripeInvoice({ STRIPE_SECRET_KEY: 'sk_live_blocked' }, { customerId: 'cus_TEST', workspaceId: 'hipowerinc', pendingInvoiceItems: true }));
    assert.equal(seen.length, 1, 'live key: no network call');
  } finally { globalThis.fetch = real; }
});

test('webhook: a signed invoice.paid marks the issued invoice paid', async () => {
  const x = setup();
  const { id, home } = await commit(x);
  await applyLink(x.env, home, x.deps);
  const payload = JSON.stringify({ type: 'invoice.paid', created: 2000, data: { object: { id: 'in_1', customer: 'cus_TEST', total: 100, amount_paid: 100, hosted_invoice_url: 'https://invoice.stripe.com/i/test_in_1' } } });
  const t = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('whsec_test'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(t + '.' + payload)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const env = { ...x.env, STRIPE_WEBHOOK_SECRET: 'whsec_test' };
  assert.equal((await handleStripeWebhook(env, payload, 'garbage', loadStripe)).status, 400);
  assert.equal(x.db.prepare("SELECT status FROM invoices WHERE stripe_invoice_id = 'in_1'").get().status, 'open');
  assert.equal((await handleStripeWebhook(env, payload, 't=' + t + ',v1=' + sig, loadStripe)).status, 200);
  assert.equal(x.db.prepare("SELECT status FROM invoices WHERE stripe_invoice_id = 'in_1'").get().status, 'paid');
});
