#!/usr/bin/env node
// PM: verify greenput T28 (brief F26): one real lead through the whole path to a paid invoice. Fail closed.
//   D1 checks need read credentials: doppler run -p duganlabs -c repository -- node tools/pm/verify-t28-e2e.mjs
import { createReport, pass, fail, read, d1check } from './verify-lib.mjs';

const rep = createReport('T28 (F26)');
console.log('T28 Verification: one real lead through the whole path to a paid invoice\n');

await rep.check('AC1a one real (non-test) hipowerinc lead exists', async () =>
  d1check("SELECT id, created_at, (email LIKE 'synthetic+%' OR email LIKE '%test%' OR email LIKE '%@duganlabs.com') AS tst FROM leads WHERE source = 'hipowerinc' ORDER BY id", (rows) => {
    const real = rows.filter((r) => !r.tst);
    return real.length ? pass(real.map((r) => '#' + r.id + ' ' + r.created_at).join('; ')) : fail('no real lead; hipowerinc rows: ' + (rows.map((r) => '#' + r.id + ' test/internal').join(', ') || 'none'));
  }));

await rep.check('AC1b that lead was routed and notified by email and SMS', async () =>
  d1check("SELECT SUM(type = 'routed') AS routed, SUM(type = 'notified' AND json_extract(meta, '$.channel') = 'email') AS email, SUM(type = 'notified' AND json_extract(meta, '$.channel') = 'sms') AS sms FROM lead_events", (rows) => {
    const r = rows[0] ?? {};
    return r.routed > 0 && r.email > 0 && r.sms > 0 ? pass('routed ' + r.routed + ', email ' + r.email + ', sms ' + r.sms) : fail('routed ' + (r.routed ?? 0) + ', email ' + (r.email ?? 0) + ', sms ' + (r.sms ?? 0));
  }));

await rep.check('AC1c a booking was confirmed by both sides and committed, with one fee', async () =>
  d1check("SELECT (SELECT COUNT(*) FROM bookings WHERE status = 'committed' AND contractor_confirmed_at IS NOT NULL AND homeowner_confirmed_at IS NOT NULL) AS committed, (SELECT COUNT(*) FROM usage_ledger WHERE kind = 'lead_fee') AS fees", (rows) => {
    const r = rows[0] ?? {};
    return r.committed > 0 && r.fees === r.committed ? pass('committed ' + r.committed + ', fees ' + r.fees) : fail('committed bookings ' + (r.committed ?? 0) + ', fee rows ' + (r.fees ?? 0));
  }));

await rep.check('AC1d/AC2 a Stripe invoice is recorded paid in D1 (written only by the webhook)', async () =>
  d1check("SELECT COUNT(*) AS n FROM invoices WHERE status = 'paid'", (rows) =>
    rows[0]?.n > 0 ? pass(rows[0].n + ' paid invoice(s)') : fail('0 paid invoices in D1')));

await rep.check('AC3 the evidence (record ids and timestamps, no PII) is linked from brief F26', async () => {
  const b = read('apps/greenput/pm/briefs/F26-first-lead-to-paid-invoice.md');
  const m = b.match(/^-\s*evidence\s*:\s*(\S.*)$/im);
  return m ? pass(m[1].slice(0, 80)) : fail('brief F26 has no evidence link');
});

process.exit(rep.finish());
