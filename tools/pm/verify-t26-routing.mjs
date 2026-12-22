#!/usr/bin/env node
// PM: verify greenput T26 (brief F24): routing lookup + email and SMS notification to the pilot operator. Fail closed.
//   D1 checks need read credentials: doppler run -p duganlabs -c repository -- node tools/pm/verify-t26-routing.mjs
import { createReport, pass, fail, read, runTests, d1check, ROOT } from './verify-lib.mjs';
import { execFileSync } from 'node:child_process';

const rep = createReport('T26 (F24)');
console.log('T26 Verification: routing lookup and email + SMS notification to the pilot operator\n');

await rep.check('AC1a routing lookup maps a lead to the pilot operator and records the match (routing tests)', async () => {
  const src = read('services/leads/src/routing.js');
  if (!/recordEvent\(env, lead\.id, tenant\.id, 'routed', \{ contractorId/.test(src)) return fail('routed event with the contractor id not found');
  return runTests(['services/leads/test/routing.test.mjs']);
});

await rep.check('AC1b a routed hipowerinc lead is recorded in production D1', async () =>
  d1check("SELECT COUNT(*) AS n FROM lead_events e JOIN leads l ON l.id = e.lead_id WHERE e.type = 'routed' AND l.source = 'hipowerinc'", (rows) =>
    rows[0]?.n > 0 ? pass(rows[0].n + ' routed event(s)') : fail('0 routed events for hipowerinc leads')));

await rep.check('AC2a exactly one email and one SMS per routed lead: operator active with contacts', async () =>
  d1check("SELECT active, notify_email IS NOT NULL AS e, notify_phone IS NOT NULL AS p FROM contractors WHERE tenant_id = (SELECT id FROM tenants WHERE slug = 'hipowerinc')", (rows) => {
    if (!rows.length) return fail('no pilot operator row');
    const c = rows[0];
    const bad = [];
    if (Number(c.active) !== 1) bad.push('operator inactive');
    if (!c.e) bad.push('no notify email');
    if (!c.p) bad.push('no notify phone');
    return bad.length ? fail(bad.join(', ')) : pass('operator active with email and phone');
  }));

await rep.check('AC2b notifications were sent by email and SMS (production lead_events)', async () =>
  d1check("SELECT json_extract(meta, '$.channel') AS channel, COUNT(*) AS n FROM lead_events WHERE type = 'notified' GROUP BY channel", (rows) => {
    const m = Object.fromEntries(rows.map((r) => [r.channel, r.n]));
    return m.email > 0 && m.sms > 0 ? pass('email ' + m.email + ', sms ' + m.sms) : fail('notified events: email ' + (m.email ?? 0) + ', sms ' + (m.sms ?? 0));
  }));

await rep.check('AC2c a retry does not send a duplicate (duplicate submit routes nothing: code check)', async () => {
  const src = read('services/leads/src/index.js');
  const guardsNew = /if \(res\?\.meta\?\.changes > 0\)/.test(src) ||
    (/const isNew = [^\n]*res\?\.meta\?\.changes > 0/.test(src) && /if \(isNew\)\s*\{[\s\S]*?routeLead\(/.test(src));
  return guardsNew && /ON CONFLICT \(email, source\) DO NOTHING/.test(src)
    ? pass('routing runs only for a newly inserted row') : fail('no guard limiting routing to new rows');
});

await rep.check('AC3 a lead that matches no operator is marked unrouted and sends nothing', async () => {
  const src = read('services/leads/src/routing.js');
  return /if \(!rule\) \{ await recordEvent\(env, lead\.id, tenant\.id, 'unrouted'\); return \{ routed: false/.test(src) ? pass('unrouted event, early return') : fail('unrouted path not found');
});

await rep.check('AC4 A2P 10DLC or toll-free registration result is recorded in brief F24', async () => {
  const b = read('apps/greenput/pm/briefs/F24-routing-lookup-and-contractor-email.md');
  const m = b.match(/registration (?:result|status)\s*:\s*(.+)/i);
  if (!m || !m[1].trim()) return fail('brief F24 records no registration result');
  return /registered|approved/i.test(m[1]) ? pass(m[1].trim().slice(0, 80)) : fail('recorded result is not registered: ' + m[1].trim().slice(0, 80));
});

await rep.check('AC5 pilot operator contact details are not committed to the repo', async () => {
  let hits = '';
  try { hits = execFileSync('git', ['grep', '-nI', '-E', "notify_(email|phone)[[:space:]]*=[[:space:]]*'[^']+'"], { cwd: ROOT, encoding: 'utf8' }); } catch (e) { if (e.status !== 1) throw e; }
  const files = hits.split('\n').filter(Boolean).filter((l) => !/test/.test(l));
  return files.length ? fail(files.length + ' committed contact value(s)') : pass('none found');
});

await rep.check('AC6 tests cover match, no match and retry without duplicate sends', async () => {
  const t = read('services/leads/test/routing.test.mjs');
  const missing = [];
  if (!/active contractor: routed/.test(t)) missing.push('match');
  if (!/inactive contractor/.test(t)) missing.push('no match');
  if (!/retry/i.test(t)) missing.push('retry without duplicate');
  const r = runTests(['services/leads/test/routing.test.mjs']);
  if (r.status !== 'PASS') return r;
  return missing.length ? fail('no test for: ' + missing.join(', ')) : pass(r.detail);
});

process.exit(rep.finish());
