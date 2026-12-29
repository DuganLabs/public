import { d1check, fail, pass, skip } from './verify-lib.mjs';

// F23 identifies the approved pilot submission by row ID and creation time.
// An address without a test marker is insufficient evidence of a real lead.
// Only compare the named receipt. Never enumerate contacts or other leads.
const pilotSql = `SELECT l.id, l.created_at
  FROM leads l
  WHERE l.id = ? AND l.created_at = ?
    AND l.source = 'hipowerinc' AND l.host IN ('hipowerinc.com', 'www.hipowerinc.com')
    AND l.status = 'confirmed' AND l.duplicate_of IS NULL
    AND l.turnstile = 'pass' AND julianday(l.turnstile_verified_at) IS NOT NULL
    AND (length(trim(l.service)) > 0 OR length(trim(l.phone)) > 0 OR length(trim(l.zip)) > 0)
    AND trim(l.email) NOT LIKE 'synthetic+%' AND l.email NOT LIKE '%test%'
    AND trim(l.email) NOT LIKE '%@duganlabs.com'
    AND EXISTS (
      SELECT 1 FROM consent_events e JOIN consent_texts t ON t.text_hash = e.text_hash
      WHERE e.lead_id = l.id AND e.source = l.source AND e.domain = l.host
        AND e.event = 'submit' AND e.checkbox = 1 AND e.turnstile = 'pass'
        AND e.consent_version = l.consent_version AND e.text_hash = l.consent_text_hash
        AND e.id = (SELECT min(id) FROM consent_events WHERE lead_id = l.id AND event = 'submit')
    )`;

export async function checkPilotLead(args, check = d1check) {
  const ids = args.filter(arg => arg.startsWith('--lead-id='));
  const times = args.filter(arg => arg.startsWith('--created-at='));
  if (!ids.length && !times.length) return skip('no independent F23 lead ID and creation time supplied');
  const rawId = ids[0]?.slice('--lead-id='.length);
  const id = Number(rawId);
  const at = times[0]?.slice('--created-at='.length);
  if (args.length !== 2 || ids.length !== 1 || times.length !== 1 || !Number.isSafeInteger(id) || id <= 0 ||
      String(id) !== rawId || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at) {
    return fail('invalid or ambiguous F23 lead reference');
  }
  return check(pilotSql, rows => {
    if (rows.length !== 1 || rows[0].id !== id || rows[0].created_at !== at) {
      return fail('no matching verified, consented HiPower pilot request');
    }
    return pass('one matching verified, consented pilot request');
  }, [id, at]);
}
