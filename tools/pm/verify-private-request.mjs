#!/usr/bin/env node
// Read-only diagnostic for an independently identified *private* HiPower request.
// node tools/pm/verify-private-request.mjs --lead-id=<id> --created-at=<UTC ISO>
// No arguments stays offline. Never use this output as F23 homeowner evidence,
// a service/quote match, an F24 operator notification or proof of delivery.
import { CONSENT_VERSION, renderedConsent } from '../../libs/greenput/src/consent.js';
import { sha256 } from '../../services/leads/src/ledger.js';
import site from '../../services/tenant-site/tenants/hipowerinc/content.json' with { type: 'json' };
import { d1, fail, pass, skip } from './verify-lib.mjs';

// This surface is owner-only. Do not broaden the public pilot-lead predicate.
// Return only fixed event classes. An unrelated operator email or a later
// checkbox cannot supply the original requester's acknowledgement.
const sql = `SELECT CASE
    WHEN x.tenant_id IS NOT t.id OR julianday(x.at) IS NULL OR x.at < l.created_at THEN 'invalid'
    WHEN x.type IN ('routed','unrouted') THEN x.type
    WHEN x.type NOT IN ('receipt_claimed','receipt_accepted','receipt_failed','receipt_suppressed','receipt_unknown')
      OR NOT json_valid(x.meta) THEN 'invalid'
    WHEN json_type(x.meta,'$.submitId') = 'integer' AND json_extract(x.meta,'$.submitId') = e.id
      AND json_extract(x.meta,'$.channel') = 'email' THEN x.type
    ELSE 'invalid'
  END AS outcome
  FROM leads l
  JOIN tenants t ON t.id=l.tenant_id AND t.slug=l.source AND t.domain='hipowerinc.com'
  JOIN consent_events e ON e.lead_id=l.id AND e.source=l.source AND e.domain=l.host
    AND e.id=(SELECT min(id) FROM consent_events WHERE lead_id=l.id AND event='submit')
  JOIN consent_texts c ON c.text_hash=e.text_hash AND c.version=e.consent_version
  JOIN lead_events x ON x.lead_id=l.id
  WHERE l.id=? AND l.created_at=? AND l.source='hipowerinc' AND l.host='private.hipowerinc.com'
    AND l.status='confirmed' AND l.duplicate_of IS NULL
    AND l.turnstile='pass' AND l.turnstile_verified_at=l.created_at AND l.consent_at=l.created_at
    AND length(trim(l.name))>0 AND l.email=lower(trim(l.email))
    AND l.email LIKE '_%@_%._%' AND l.email NOT LIKE 'synthetic+%'
    AND length(l.phone)=12 AND l.phone GLOB '+1[2-9]*' AND substr(l.phone,2) NOT GLOB '*[^0-9]*'
    AND length(l.zip)=5 AND l.zip NOT GLOB '*[^0-9]*' AND l.service IN (SELECT value FROM json_each(?))
    AND e.event='submit' AND e.page_url='https://private.hipowerinc.com/lead-form'
    AND e.checkbox=1 AND e.turnstile='pass' AND length(e.email_hash)=64 AND julianday(e.created_at) IS NOT NULL
    AND e.consent_version=l.consent_version AND e.text_hash=l.consent_text_hash
    AND c.version=? AND c.text_hash=? AND c.text=?
    AND (x.type IN ('routed','unrouted','duplicate') OR x.type GLOB 'receipt_*')
  ORDER BY x.id LIMIT 4`;

export async function checkPrivateRequest(args, query = d1) {
  if (!args.length) return skip('supply one private request ID and creation time');
  const id = args.find(a => a.startsWith('--lead-id='))?.slice('--lead-id='.length);
  const at = args.find(a => a.startsWith('--created-at='))?.slice('--created-at='.length);
  if (args.length !== 2 || !Number.isSafeInteger(+id) || +id <= 0 || String(+id) !== id
      || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at || Date.parse(at) > Date.now()) {
    return fail('invalid or ambiguous private request reference');
  }
  if (query === d1 && process.env.VERIFY_D1_ID) return fail('database override refused');
  try {
    const statement = renderedConsent(site, 'lead');
    const result = await query(sql, [+id, at, JSON.stringify(site.leadForm.services),
      CONSENT_VERSION, await sha256(statement), statement]);
    if (result.error) return fail('private request lookup failed');
    if (result.skipped) return skip('private request lookup unavailable');
    const events = result.rows.map(row => row.outcome);
    if (!['routed', 'unrouted'].includes(events[0])) return fail('no matching original private request and routing decision');
    const detail = 'Private request and original consent matched, ' + events[0] + '. ';
    if (events.length === 1) return skip(detail + 'No acknowledgement recorded.');
    if (events[1] !== 'receipt_claimed' || events.length > 3) return fail('conflicting acknowledgement history');
    if (events.length === 2 || events[2] === 'receipt_unknown') return skip(detail + 'Acknowledgement outcome unknown.');
    if (events[2] === 'receipt_suppressed') return fail(detail + 'Acknowledgement suppressed.');
    if (events[2] === 'receipt_failed') return fail(detail + 'Acknowledgement failed.');
    if (events[2] !== 'receipt_accepted') return fail('conflicting acknowledgement history');
    return pass(detail + 'Provider accepted the acknowledgement. Delivery remains unverified.');
  } catch {
    return fail('private request lookup failed');
  }
}

if (import.meta.main) {
  const result = await checkPrivateRequest(process.argv.slice(2));
  console.log('Private request only [' + result.status + '] ' + result.detail);
  process.exitCode = result.status === 'PASS' ? 0 : 1;
}
