import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import './_ts.mjs';
import { d1, acceptCurrentTerms } from './_d1.mjs';
import { signLink, verifyLink } from '../src/links.js';
import { routeLead } from '../src/routing.js';
import { applyLink, viewLink } from '../src/booking.js';
import { recordFee, syncLedger, handleStripeWebhook, loadStripe, liveStripeAllowed } from '../src/billing.js';
import { previewLines, renderPreview } from '../src/preview.js';

const SECRET = 'link-secret-for-tests';
const setup = ({ customer = false, infra = null } = {}) => {
  const x = d1();
  x.db.prepare(`UPDATE contractors SET notify_email = 'c@example.com', notify_phone = '+15550001111', active = 1`).run(); acceptCurrentTerms(x.db, 1, 1);
  if (customer) x.db.prepare(`UPDATE tenants SET stripe_customer_id = 'cus_TEST'`).run();
  if (infra) x.db.prepare(`UPDATE tenants SET infra_lines = ?`).run(JSON.stringify(infra));
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: SECRET };
  x.mail = [];
  x.deps = { email: async (_e, m) => { x.mail.push(m); return { success: true }; } };
  x.calls = [];
  x.stripe = async () => ({ createStripeInvoiceItem: async (_e, p) => { x.calls.push(p); return { id: `ii_${x.calls.length}` }; } });
  return x;
};
let n = 0;
const newLead = async (x, o = {}) => {
  n++;
  const l = { email: `h${n}@example.org`, phone: `+1202555${String(1000 + n)}`, ...o };
  const id = Number(x.db.prepare(`INSERT INTO leads (email, name, source, host, consent_version, phone, service, zip) VALUES (?, 'Ann', 'hipowerinc', 'hipowerinc.com', 'v1', ?, 'Lighting', '92101')`).run(l.email, l.phone).lastInsertRowid);
  x.mail.length = 0;
  const r = await routeLead(x.env, { id, source: 'hipowerinc', host: 'hipowerinc.com', email: l.email, name: 'Ann', phone: l.phone, service: 'Lighting', zip: '92101', smsConsent: false }, x.deps);
  return { id, r, mail: x.mail.slice() };
};
const tok = (text, i = 0) => [...text.matchAll(/\/b\/([\w.-]+)/g)].map((m) => m[1])[i];
const events = (x, id) => x.db.prepare(`SELECT type FROM lead_events WHERE lead_id = ? ORDER BY id`).all(id).map((e) => e.type);
const ledger = (x, id) => x.db.prepare(`SELECT kind, qty, unit_amount_cents AS u, stripe_item_id AS s FROM usage_ledger WHERE lead_id = ? ORDER BY id`).all(id).map((r) => ({ ...r }));

test('signed links: round trip, tamper, expiry, wrong secret, unknown action', async () => {
  const env = { BOOKING_LINK_SECRET: SECRET };
  const t = await signLink(env, 7, 'spam');
  assert.deepEqual(await verifyLink(env, t), { leadId: 7, action: 'spam' });
  const [b, s] = t.split('.');
  assert.equal(await verifyLink(env, `${b}.${s.slice(0, -2)}AA`), null);
  assert.equal(await verifyLink(env, `${Buffer.from(JSON.stringify({ l: 8, a: 'spam', x: 9999999999 })).toString('base64url')}.${s}`), null);
  assert.equal(await verifyLink(env, t, Date.now() + 15 * 24 * 3600 * 1000), null, 'expires after 14 days');
  assert.equal(await verifyLink({ BOOKING_LINK_SECRET: 'other' }, t), null);
  assert.equal(await signLink(env, 7, 'refund'), null);
  assert.equal(await signLink({}, 7, 'spam'), null);
});

test('routed email carries confirm and spam links; no secret means no links, still emailed', async () => {
  const x = setup();
  const { mail } = await newLead(x);
  assert.match(mail[0].text, /Confirm this booking: https:\/\/hipowerinc\.com\/b\//);
  assert.match(mail[0].text, /Flag as spam \(no fee\): https:\/\/hipowerinc\.com\/b\//);
  const y = setup(); y.env = { DB: y.DB };
  const r = await newLead(y);
  assert.doesNotMatch(r.mail[0].text, /\/b\//);
  assert.equal(r.mail.length, 1);
});

test('both sides must confirm: one fee exactly once, in either order, replays are no-ops', async () => {
  const x = setup();
  const { id, mail } = await newLead(x);
  const confirmC = tok(mail[0].text, 0);
  assert.equal((await viewLink(x.env, confirmC)).action, 'confirm_contractor');
  assert.equal(x.db.prepare(`SELECT contractor_confirmed_at FROM bookings WHERE lead_id = ?`).get(id).contractor_confirmed_at, null, 'viewing changes nothing');

  x.mail.length = 0;
  const a = await applyLink(x.env, confirmC, x.deps);
  assert.equal(a.ok, true); assert.equal(a.status, 'open'); assert.equal(a.next.action, 'cancel_contractor');
  assert.equal(ledger(x, id).length, 0, 'contractor alone commits nothing');
  assert.equal(x.mail.length, 1);
  assert.match(x.mail[0].text, /Confirm to lock it in: https:\/\/hipowerinc\.com\/b\//);
  assert.equal(x.mail[0].to, x.db.prepare(`SELECT email FROM leads WHERE id = ?`).get(id).email);
  await applyLink(x.env, confirmC, x.deps); // replay
  assert.equal(x.mail.length, 1, 'homeowner invited once');

  const confirmH = tok(x.mail[0].text, 0);
  const b = await applyLink(x.env, confirmH, x.deps);
  assert.equal(b.status, 'committed');
  await applyLink(x.env, confirmH, x.deps);
  await applyLink(x.env, confirmC, x.deps);
  assert.deepEqual(ledger(x, id), [{ kind: 'lead_fee', qty: 1, u: 100, s: null }]);
  assert.deepEqual(events(x, id), ['created', 'routed', 'notified', 'contractor_confirmed', 'homeowner_invited', 'homeowner_confirmed', 'committed', 'fee_recorded']);
  assert.equal(x.calls.length, 0, 'no stripe_customer_id: fees only accrue');
});

test('homeowner first, then contractor also commits once', async () => {
  const x = setup();
  const { id, mail } = await newLead(x);
  const h = await signLink(x.env, id, 'confirm_homeowner');
  await applyLink(x.env, h, x.deps);
  assert.equal(x.db.prepare(`SELECT status FROM bookings WHERE lead_id = ?`).get(id).status, 'open');
  await applyLink(x.env, tok(mail[0].text, 0), x.deps);
  assert.equal(x.db.prepare(`SELECT status FROM bookings WHERE lead_id = ?`).get(id).status, 'committed');
  assert.equal(ledger(x, id).length, 1);
});

test('with a Stripe customer: one invoice item per ledger row, idempotent key, never twice', async () => {
  const x = setup({ customer: true, infra: [{ label: 'SMS + email alerts', unit_amount_cents: 7 }, { label: 'bad', unit_amount_cents: -1 }] });
  const { id, mail } = await newLead(x);
  const deps = { ...x.deps, stripe: x.stripe };
  await applyLink(x.env, tok(mail[0].text, 0), deps);
  await applyLink(x.env, await signLink(x.env, id, 'confirm_homeowner'), deps);
  await applyLink(x.env, await signLink(x.env, id, 'confirm_homeowner'), deps);
  assert.deepEqual(x.calls.map((c) => [c.customerId, c.amountCents, c.idempotencyKey]), [['cus_TEST', 100, 'ledger-1'], ['cus_TEST', 7, 'ledger-2']]);
  assert.deepEqual(ledger(x, id).map((l) => [l.kind, l.u, !!l.s]), [['lead_fee', 100, true], ['infra:sms-email-alerts', 7, true]]);
  assert.ok(x.calls.every((c) => !/@|\+1/.test(c.description)), 'no contact details in Stripe descriptions');
});

test('cancel before commit: no fee. Cancel after commit: one reversal, infra stays, stripe gets -100 once', async () => {
  const x = setup({ customer: true, infra: [{ label: 'Alerts', unit_amount_cents: 7 }] });
  const deps = { ...x.deps, stripe: x.stripe };
  const a = await newLead(x);
  await applyLink(x.env, tok(a.mail[0].text, 0), deps);
  const c1 = await applyLink(x.env, await signLink(x.env, a.id, 'cancel_homeowner'), deps);
  assert.equal(c1.status, 'cancelled');
  assert.equal(ledger(x, a.id).length, 0);
  assert.equal((await applyLink(x.env, await signLink(x.env, a.id, 'confirm_homeowner'), deps)).ok, false, 'cancelled booking cannot be confirmed');
  assert.equal(x.calls.length, 0);

  const b = await newLead(x);
  await applyLink(x.env, tok(b.mail[0].text, 0), deps);
  await applyLink(x.env, await signLink(x.env, b.id, 'confirm_homeowner'), deps);
  x.calls.length = 0;
  const cancel = await signLink(x.env, b.id, 'cancel_contractor');
  await applyLink(x.env, cancel, deps);
  await applyLink(x.env, cancel, deps);
  assert.deepEqual(ledger(x, b.id).map((l) => [l.kind, l.qty, l.u]), [['lead_fee', 1, 100], ['infra:alerts', 1, 7], ['lead_fee_reversal', -1, 100]]);
  assert.deepEqual(x.calls.map((c) => c.amountCents), [-100]);
  assert.ok(events(x, b.id).includes('fee_reversed'));
  const total = x.db.prepare(`SELECT SUM(qty * unit_amount_cents) AS t FROM usage_ledger WHERE lead_id = ?`).get(b.id).t;
  assert.equal(total, 7);
});

test('spam link: before commit marks spam, no fee, event; after commit refused; no later confirm', async () => {
  const x = setup();
  const a = await newLead(x);
  const spam = tok(a.mail[0].text, 1);
  const r = await applyLink(x.env, spam, x.deps);
  assert.deepEqual([r.ok, r.status], [true, 'spam']);
  await applyLink(x.env, spam, x.deps);
  assert.deepEqual(events(x, a.id).filter((t) => t === 'spam_flagged'), ['spam_flagged']);
  assert.equal(ledger(x, a.id).length, 0);
  assert.equal((await applyLink(x.env, tok(a.mail[0].text, 0), x.deps)).ok, false);

  const b = await newLead(x);
  await applyLink(x.env, tok(b.mail[0].text, 0), x.deps);
  await applyLink(x.env, await signLink(x.env, b.id, 'confirm_homeowner'), x.deps);
  const late = await applyLink(x.env, tok(b.mail[0].text, 1), x.deps);
  assert.deepEqual([late.ok, late.code], [false, 'committed']);
  assert.equal(ledger(x, b.id).length, 1);
});

test('dedup: same phone inside the window links to the original, no booking, no fee; outside it routes normally', async () => {
  const x = setup();
  const a = await newLead(x, { phone: '+12025559999' });
  const d = await newLead(x, { phone: '+12025559999' });
  assert.deepEqual([d.r.duplicate, d.r.duplicateOf], [true, a.id]);
  assert.equal(x.db.prepare(`SELECT duplicate_of FROM leads WHERE id = ?`).get(d.id).duplicate_of, a.id);
  assert.equal(x.db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE lead_id = ?`).get(d.id).n, 0);
  assert.doesNotMatch(d.mail[0].text, /\/b\//);
  assert.match(d.mail[0].text, /not be billed again/);
  assert.ok(events(x, d.id).includes('duplicate'));
  x.db.prepare(`UPDATE leads SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-40 days') WHERE id = ?`).run(a.id);
  const e = await newLead(x, { phone: '+12025559999' });
  assert.equal(e.r.duplicate, undefined);
  assert.equal(e.r.routed, true);
});

test('stripe failure is an event, the row stays unsynced, and the next sync pushes it', async () => {
  const x = setup({ customer: true });
  const { id, mail } = await newLead(x);
  const boom = async () => ({ createStripeInvoiceItem: async () => { throw Object.assign(new Error('x'), { code: 'api_down' }); } });
  const deps = { ...x.deps, stripe: boom };
  await applyLink(x.env, tok(mail[0].text, 0), deps);
  await applyLink(x.env, await signLink(x.env, id, 'confirm_homeowner'), deps);
  assert.equal(ledger(x, id)[0].s, null);
  assert.ok(events(x, id).includes('fee_sync_failed'));
  const t = x.db.prepare(`SELECT * FROM tenants`).get();
  assert.deepEqual(await syncLedger(x.env, t, x.stripe), { synced: 1 });
  assert.equal(ledger(x, id)[0].s, 'ii_1');
});


test('migration leaves stripe_live_allowed at 0 for hipowerinc; only hipowerinc + flag 1 is allowed', () => {
  const { db } = d1();
  const t = db.prepare(`SELECT slug, stripe_live_allowed AS f FROM tenants WHERE slug = 'hipowerinc'`).get();
  assert.deepEqual([t.slug, t.f], ['hipowerinc', 0]);
  assert.equal(liveStripeAllowed(t), false);
  assert.equal(liveStripeAllowed({ slug: 'hipowerinc', stripe_live_allowed: 1 }), true);
  assert.equal(liveStripeAllowed({ slug: 'other', stripe_live_allowed: 1 }), false);
  assert.equal(liveStripeAllowed({ slug: 'hipowerinc', stripe_live_allowed: '1' }), true);
  assert.equal(liveStripeAllowed({ slug: 'hipowerinc', stripe_live_allowed: 2 }), false);
});

test('REAL stripe.ts: item has Idempotency-Key and signed amount; live keys stay blocked unless hipowerinc and stripe_live_allowed is 1', async () => {
  const x = setup({ customer: true });
  const t = x.db.prepare(`SELECT * FROM tenants`).get();
  x.db.prepare(`INSERT INTO leads (email, source, consent_version) VALUES ('z@example.org', 'hipowerinc', 'v1')`).run();
  x.db.prepare(`INSERT INTO usage_ledger (tenant_id, lead_id, kind, qty, unit_amount_cents, description) VALUES (1, 1, 'lead_fee_reversal', -1, 100, 'Lead fee reversal')`).run();
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify({ id: 'ii_real' }), { status: 200 }); };
  try {
    await syncLedger({ ...x.env, STRIPE_SECRET_KEY: 'sk_live_not_used' }, t, loadStripe);
    assert.equal(seen.length, 0, 'live key with flag 0: no network call');
    assert.ok(x.db.prepare(`SELECT meta FROM lead_events WHERE type = 'fee_sync_failed'`).get().meta.includes('live_mode_blocked'));
    x.db.prepare(`UPDATE tenants SET stripe_live_allowed = 1, slug = 'other'`).run();
    await syncLedger({ ...x.env, STRIPE_SECRET_KEY: 'sk_live_not_used' }, x.db.prepare(`SELECT * FROM tenants`).get(), loadStripe);
    assert.equal(seen.length, 0, 'flag 1 on a non-hipowerinc tenant stays blocked');
    x.db.prepare(`UPDATE tenants SET slug = 'hipowerinc'`).run();
    assert.deepEqual(await syncLedger({ ...x.env, STRIPE_SECRET_KEY: 'sk_live_allowed_in_test' }, x.db.prepare(`SELECT * FROM tenants`).get(), loadStripe), { synced: 1 });
    assert.equal(seen[0].url, 'https://api.stripe.com/v1/invoiceitems');
    assert.equal(seen[0].init.headers.Authorization, 'Bearer sk_live_allowed_in_test');
    assert.equal(seen[0].init.headers['Idempotency-Key'], 'ledger-1');
    assert.match(String(seen[0].init.body), /customer=cus_TEST&amount=-100&currency=usd/);
  } finally { globalThis.fetch = real; }
});

const signed = async (secret, payload, t = Math.floor(Date.now() / 1000)) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`))).toString('hex');
  return `t=${t},v1=${sig}`;
};
const ev = (type, created, o = {}) => JSON.stringify({ type, created, data: { object: { id: 'in_1', customer: 'cus_TEST', hosted_invoice_url: 'https://invoice.example/i/1', total: 300, amount_paid: type === 'invoice.paid' ? 300 : 0, period_start: 1764547200, period_end: 1767225600, ...o } } });

test('webhook (REAL signature check): paid, void, failed update invoices; bad signature, unknown type, stale events', async () => {
  const x = setup({ customer: true });
  const env = { ...x.env, STRIPE_WEBHOOK_SECRET: 'whsec_test' };
  const send = async (payload, secret = 'whsec_test') => handleStripeWebhook(env, payload, await signed(secret, payload), loadStripe);
  const row = () => x.db.prepare(`SELECT * FROM invoices WHERE stripe_invoice_id = 'in_1'`).get();

  assert.equal((await handleStripeWebhook(env, ev('invoice.paid', 100), 'garbage', loadStripe)).status, 400);
  assert.equal((await send(ev('invoice.paid', 100), 'whsec_wrong')).status, 400);
  assert.equal(row(), undefined);
  assert.equal((await handleStripeWebhook({ ...env, STRIPE_WEBHOOK_SECRET: '' }, '{}', 'x', loadStripe)).status, 503);

  assert.equal((await send(ev('invoice.payment_failed', 100))).status, 200);
  assert.deepEqual([row().status, row().tenant_id, row().amount_cents, row().hosted_invoice_url, row().period_start], ['payment_failed', 1, 300, 'https://invoice.example/i/1', '2025-12-01T00:00:00.000Z']);
  await send(ev('invoice.paid', 200));
  assert.deepEqual([row().status, row().amount_paid_cents], ['paid', 300]);
  await send(ev('invoice.payment_failed', 150)); // older than the paid event: ignored
  assert.equal(row().status, 'paid');
  await send(ev('invoice.voided', 300, { amount_paid: 0 }));
  assert.equal(row().status, 'void');
  const other = await send(ev('customer.created', 400));
  assert.deepEqual(other.body.ignored, 'customer.created');
  const unknown = await send(ev('invoice.paid', 500, { id: 'in_2', customer: 'cus_NOPE' }));
  assert.equal(unknown.body.matchedTenant, false);
  assert.equal(x.db.prepare(`SELECT COUNT(*) AS n FROM invoices`).get().n, 2);
  assert.equal((await handleStripeWebhook(env, ev('invoice.paid', 1), await signed('whsec_test', ev('invoice.paid', 1), 1000), loadStripe)).status, 400, 'old timestamp rejected');
});

test('infra lines and fee come from tenant config; zero fee records nothing', async () => {
  const x = setup({ infra: [{ label: 'A', unit_amount_cents: 2 }] });
  x.db.prepare(`UPDATE tenants SET lead_fee_cents = 0`).run();
  x.db.prepare(`INSERT INTO leads (email, source, consent_version) VALUES ('q@example.org', 'hipowerinc', 'v1')`).run();
  await recordFee(x.env, { id: 1, lead_id: 1 }, x.db.prepare(`SELECT * FROM tenants`).get());
  assert.deepEqual(ledger(x, 1).map((l) => l.kind), ['infra:a']);
});

test('invoice preview: lines, reversal and total; script refuses to run without env and never calls Stripe', async () => {
  const rows = [
    { kind: 'lead_fee', qty: 1, unit_amount_cents: 100, description: 'x' }, { kind: 'lead_fee', qty: 1, unit_amount_cents: 100, description: 'x' },
    { kind: 'lead_fee_reversal', qty: -1, unit_amount_cents: 100, description: 'x' }, { kind: 'infra:alerts', qty: 2, unit_amount_cents: 7, description: 'Alerts' },
  ];
  const p = previewLines(rows);
  assert.equal(p.total_cents, 114);
  assert.deepEqual(p.lines.map((l) => [l.kind, l.qty, l.amount_cents]), [['infra:alerts', 2, 14], ['lead_fee', 2, 200], ['lead_fee_reversal', -1, -100]]);
  assert.match(renderPreview('hipowerinc', '2026-12', p, 3), /TOTAL\s+\$1\.14[\s\S]*3 ledger row/);
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/invoice-preview.mjs', import.meta.url)), '--tenant', 'hipowerinc'], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /missing env/);
});
