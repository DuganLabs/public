#!/usr/bin/env node
// T26 / F24. No sends. Use the independently verified F23 receipt and the approved receiver:
// node tools/pm/verify-t26-routing.mjs --lead-id=<id> --created-at=<UTC ISO> --receiver-id=<id>
// Without that reference even a credentialed run stays offline and incomplete.
// For AC2 add --operator-receipt=<absolute private JSON path> after independent
// operator confirmation. Compare the approved receipt, never solicit or send mail.
// Include source 'hipowerinc', leadId, createdAt, receiverId, routeEventId,
// routingRuleId, channel 'email', notificationEventId and receivedAt.
// Use numeric IDs from the independent review and UTC ISO timestamps.
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { SMS_NOTIFY_ENABLED } from '../../services/leads/src/routing.js';
import { checkPilotLead } from './pilot-lead.mjs';
import { createReport, pass, fail, skip, runTests, d1, ROOT } from './verify-lib.mjs';

// Read only the selected lead. Classify in D1 so no addresses, raw errors or free-form
// metadata leave the store. Keep mismatched events in the result to detect extra sends.
// Join the shared F23 projection in this same read. Only the verifier supplies
// SQL here. The caller's lead, timestamp and receiver stay bound parameters.
const routingSql = pilotSql => `
  SELECT pilot.id AS lead_id, pilot.created_at, e.id, e.at, CASE
    WHEN e.tenant_id IS NOT t.id OR NOT json_valid(e.meta) THEN 'invalid'
    WHEN e.type = 'notify_failed' AND json_extract(e.meta, '$.channel') = 'email'
      AND json_type(e.meta, '$.contractorId') IS NULL
      AND (json_extract(e.meta, '$.to') = 'homeowner' OR json_extract(e.meta, '$.kind') = 'invoice')
      THEN 'unrelated'
    WHEN json_type(e.meta, '$.contractorId') IS NOT 'integer'
      OR json_extract(e.meta, '$.contractorId') IS NOT c.id
      OR json_type(e.meta, '$.kind') IS NOT NULL OR json_type(e.meta, '$.to') IS NOT NULL THEN 'invalid'
    WHEN e.type = 'routed' AND json_type(e.meta, '$.ruleId') = 'integer'
      AND EXISTS (SELECT 1 FROM routing_rules r WHERE r.id = json_extract(e.meta, '$.ruleId')
        AND r.tenant_id = t.id AND r.contractor_id = c.id
        AND (r.service IS NULL OR r.service = l.service)
        AND (r.zip_pattern = '*' OR r.zip_pattern = l.zip OR
          (substr(r.zip_pattern, -1) = '*' AND substr(l.zip, 1, length(r.zip_pattern)-1) = substr(r.zip_pattern, 1, length(r.zip_pattern)-1))))
      THEN 'route'
    WHEN json_extract(e.meta, '$.channel') IS NOT 'email' THEN 'invalid'
    WHEN e.type = 'notified' AND json_type(e.meta, '$.error') IS NULL THEN 'accepted'
    WHEN e.type = 'notify_failed' AND (
      json_extract(e.meta, '$.error') = 'Cloudflare E_SENDER_DOMAIN_NOT_AVAILABLE'
      OR json_extract(e.meta, '$.error') LIKE 'Email is not configured (missing: %).'
      OR (json_extract(e.meta, '$.error') GLOB 'SendGrid 4[0-9][0-9]'
          AND json_extract(e.meta, '$.error') <> 'SendGrid 408'))
      THEN 'rejected'
    ELSE 'invalid'
  END AS outcome, CASE WHEN json_valid(e.meta) THEN json_type(e.meta, '$.retry') END AS retry,
  CASE WHEN e.type='routed' AND json_valid(e.meta) THEN
    CASE WHEN json_type(e.meta,'$.ruleId')='integer' THEN json_extract(e.meta,'$.ruleId') END
  END AS rule_id
  FROM (${pilotSql}) pilot
  JOIN leads l ON l.id = pilot.id
  JOIN tenants t ON t.id = l.tenant_id AND t.slug = l.source
  JOIN contractors c ON c.tenant_id = t.id AND c.active = 1 AND length(trim(c.notify_email)) > 0
  JOIN lead_events e ON e.lead_id = l.id
  WHERE c.id = ?
    AND e.type IN ('routed', 'unrouted', 'duplicate', 'notified', 'notify_failed')
  ORDER BY e.id`;

const validTime = (s) => Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
const validId = (s) => Number.isSafeInteger(+s) && +s > 0 && String(+s) === s;

function privateReceipt(file) {
  if (!isAbsolute(file) || !file.endsWith('.json')) return null;
  const path = realpathSync(file);
  const rel = relative(realpathSync(ROOT), path);
  if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) return null;
  const info = statSync(path);
  if (!info.isFile() || info.size > 4096) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

export async function checkRouting(args, query = d1, readReceipt = privateReceipt) {
  if (!args.length) return skip('supply the F23 lead ID, creation time and approved receiver ID');
  const value = (prefix) => args.find(a => a.startsWith(prefix))?.slice(prefix.length);
  const lead = value('--lead-id='), created = value('--created-at='), receiver = value('--receiver-id=');
  const receipt = value('--operator-receipt=');
  if (args.length !== (receipt ? 4 : 3) || !validId(lead) || !validTime(created) || !validId(receiver)) {
    return fail('invalid or ambiguous pilot reference');
  }
  try {
    const reference = ['--lead-id=' + lead, '--created-at=' + created];
    let history;
    const intake = await checkPilotLead(reference, async (sql, judge, params) => {
      const result = await query(routingSql(sql), [...params, +receiver]);
      if (result.error) return fail('D1 read failed');
      if (result.skipped) return skip('D1 read unavailable');
      history = result.rows;
      if (!history.length) return fail('missing consented pilot route');
      const { lead_id: id, created_at } = history[0];
      if (history.some(row => row.lead_id !== id || row.created_at !== created_at)) {
        return fail('mixed pilot references');
      }
      return judge([{ id, created_at }]);
    });
    if (intake.status !== 'PASS') return intake;
    const rows = history.filter(e => e.outcome !== 'unrelated');
    const route = rows[0];
    if (route?.outcome !== 'route' || !Number.isSafeInteger(route.rule_id) || route.rule_id <= 0
      || rows.at(-1)?.outcome !== 'accepted') {
      return fail('missing or conflicting pilot route and operator email evidence');
    }
    // A retry must follow a definite rejection. Unknown delivery, duplicate success,
    // unexpected SMS, another receiver or a second route cannot establish exactly once.
    for (const [i, e] of rows.entries()) {
      if (!Number.isSafeInteger(e.id) || e.id <= (rows[i - 1]?.id ?? 0)
        || !validTime(e.at) || e.at < (rows[i - 1]?.at ?? created)
        || (i > 0 && i < rows.length - 1 && e.outcome !== 'rejected')
        || e.retry !== (i > 1 ? 'true' : null)) return fail('inconsistent operator notification history');
    }
    // The email adapter records acceptance only. Absence of bounces does not
    // establish delivery. Multiple rules may match the same operator. Bind
    // the reviewed decision, never reconstruct priority from today's config.
    if (!receipt) return skip('one provider acceptance, independent operator receipt still required');
    const proof = readReceipt(receipt);
    const accepted = rows.at(-1);
    if (proof?.source !== 'hipowerinc' || proof.channel !== 'email'
      || proof.leadId !== +lead || proof.createdAt !== created || proof.receiverId !== +receiver
      || proof.routeEventId !== route.id || proof.routingRuleId !== route.rule_id
      || proof.notificationEventId !== accepted.id || !validTime(proof.receivedAt)
      || proof.receivedAt < accepted.at || Date.parse(proof.receivedAt) > Date.now()) {
      return fail('operator receipt does not match the accepted notification');
    }
    return pass('one route and one accepted email matched the supplied operator receipt, no SMS');
  } catch {
    return fail('could not verify routing evidence');
  }
}

// git grep -q never prints the matching contact or filename. Treat scan errors as failures.
function checkContacts() {
  const r = spawnSync('git', ['grep', '-qI', '-E', `notify_(email|phone)["']?[[:space:]]*[:=][[:space:]]*["'][^"']+["']`,
    '--', '.', ':(exclude)**/test/**', ':(exclude)**/*.test.*'], { cwd: ROOT, stdio: 'ignore' });
  return r.status === 1 ? pass() : fail(r.status === 0 ? 'contact literal found' : 'contact scan failed');
}

if (import.meta.main) {
  const rep = createReport('T26 (F24)');
  await rep.check('AC1–3, AC6 match, no match, retries and duplicate prevention', () =>
    runTests(['services/leads/test/routing.test.mjs', 'libs/pm/test/t26-routing.test.mjs']));
  // There is no approved tenant SMS configuration today. A global flag, a phone
  // number, or an unverified registration string cannot stand in for that evidence.
  await rep.check('AC4 SMS disabled until tenant authorization and sender registration', () =>
    SMS_NOTIFY_ENABLED === false ? pass('email only') : fail('SMS requires verified tenant and registration evidence'));
  await rep.check('AC5 no assigned operator contact literals in tracked source', checkContacts);
  await rep.check('AC1–2 exact pilot route, operator notification and receipt', () =>
    process.env.VERIFY_D1_ID ? fail('a database override cannot prove the pilot') : checkRouting(process.argv.slice(2)));
  process.exitCode = rep.finish();
}
