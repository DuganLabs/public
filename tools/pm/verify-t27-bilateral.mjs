#!/usr/bin/env node
// PM: verify greenput T27 (brief F25): bilateral confirm, booking fee ($1), Stripe invoice via webhook. Fail closed.
//   D1 checks need read credentials: doppler run -p duganlabs -c repository -- node tools/pm/verify-t27-bilateral.mjs
import { createReport, pass, fail, read, runTests, d1check, ROOT } from './verify-lib.mjs';
import { execFileSync } from 'node:child_process';

const rep = createReport('T27 (F25)');
console.log('T27 Verification: bilateral confirm, booking fee ($1), Stripe invoice via webhook\n');
const BT = 'services/leads/test/booking.test.mjs';

await rep.check('AC1 a booking commits only after both sides confirm (code + booking tests)', async () => {
  const src = read('services/leads/src/booking.js');
  if (!/!r\.contractor_confirmed_at \|\| !r\.homeowner_confirmed_at/.test(src)) return fail('commit guard for both confirmations not found');
  if (!/both sides must confirm/.test(read(BT))) return fail('no bilateral test');
  return runTests([BT], { skipPattern: 'invoice preview' });
});

await rep.check('AC2 commit creates exactly one fee per booking; retries and races never add a second', async () => {
  const mig = read('services/leads/migrations/0005_bookings_billing.sql');
  if (!/CREATE UNIQUE INDEX[^;]*usage_ledger \(lead_id, kind\)/.test(mig)) return fail('unique (lead_id, kind) index missing');
  if (!/ON CONFLICT \(lead_id, kind\)/.test(read('services/leads/src/billing.js'))) return fail('ledger insert is not conflict-safe');
  if (!/one fee exactly once/.test(read(BT))) return fail('no exactly-once fee test');
  return runTests([BT], { skipPattern: 'invoice preview' });
});

await rep.check('AC3 the pilot fee is $1 and set in config (tenants.lead_fee_cents)', async () =>
  d1check("SELECT lead_fee_cents AS c FROM tenants WHERE slug = 'hipowerinc'", (rows) =>
    rows[0]?.c === 100 ? pass('lead_fee_cents = 100') : fail('lead_fee_cents = ' + (rows[0]?.c ?? 'missing'))));

await rep.check('AC4 a Stripe Customer exists for HiPowerInc', async () =>
  d1check("SELECT stripe_customer_id IS NOT NULL AS c FROM tenants WHERE slug = 'hipowerinc'", (rows) =>
    rows[0]?.c ? pass('stripe_customer_id set') : fail('tenants.stripe_customer_id is NULL for hipowerinc')));

await rep.check('AC5a each confirmed booking adds one $1 invoice item to that Customer', async () =>
  d1check("SELECT COUNT(*) AS n, SUM(stripe_item_id IS NOT NULL) AS synced FROM usage_ledger WHERE kind = 'lead_fee'", (rows) =>
    rows[0]?.n > 0 && rows[0].synced === rows[0].n ? pass(rows[0].n + ' fee(s), all pushed to Stripe') : fail('fee rows ' + (rows[0]?.n ?? 0) + ', pushed to Stripe ' + (rows[0]?.synced ?? 0))));

await rep.check('AC5b a Stripe invoice is created and the operator receives a hosted invoice link', async () => {
  const src = read('services/leads/src/billing.js') + read('services/leads/src/booking.js');
  const creates = /\/invoices['"`]|finalize|sendStripeInvoice|createStripeInvoice\b/.test(src);
  return creates ? pass('invoice creation present') : fail('services/leads only creates invoice items; no invoice is created, finalized or sent, so no hosted invoice link reaches the operator');
});

await rep.check('AC6 the Stripe webhook writes payment confirmation to D1 (signature verified)', async () => {
  if (!/verifyWebhookSignature/.test(read('services/leads/src/billing.js'))) return fail('webhook signature check missing');
  if (!/webhook \(REAL signature check\)/.test(read(BT))) return fail('no webhook signature test');
  return runTests([BT], { skipPattern: 'invoice preview' });
});

await rep.check('AC7 payment keys come only from Doppler; no key literal in the repo', async () => {
  const man = read('tools/secrets/manifest.json');
  if (!man.includes('STRIPE_SECRET_KEY') || !man.includes('STRIPE_WEBHOOK_SECRET')) return fail('Stripe secret names missing from tools/secrets/manifest.json');
  let hits = '';
  try { hits = execFileSync('git', ['grep', '-lI', '-E', '(sk|rk)_(live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9]{16,}'], { cwd: ROOT, encoding: 'utf8' }); } catch (e) { if (e.status !== 1) throw e; }
  return hits.trim() ? fail('key literal in: ' + hits.trim().split('\n').join(', ')) : pass('no key literals');
});

process.exit(rep.finish());
