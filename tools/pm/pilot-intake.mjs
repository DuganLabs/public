// F23 uses two independent stores. A separately reviewed, private JSON receipt
// maps dl-leads leadId (number) and createdAt to the exact GreenPut workspaceId,
// platformLeadId, platformCreatedAt, requestId, quoteId (account session),
// revisionId and publicationId. Times are UTC ISO. Use the F26 reviewId,
// source 'hipowerinc', environment 'production' and attribution. Attribution
// must explicitly be 'direct', 'unknown', or the recorded source/campaign ID.
// Named attribution requires attributionConsent: true from independent review.
// The quote's permission to contact is never permission to market or export.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { ROOT, d1check, fail, pass, read, skip } from './verify-lib.mjs';
import { checkPilotLead } from './pilot-lead.mjs';

// The public signup and the private pilot are separate surfaces. A widget
// elsewhere on the page must not be accepted as evidence for this form.
export function checkSignupWidget(html, key) {
  if (!key || /^[123]x0{4,}/.test(key)) return fail('missing or test Turnstile sitekey');
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const forms = (markup.match(/<form\b[^>]*>[\s\S]*?<\/form>/gi) || [])
    .filter(form => /\sid="lead"(?=[\s>])/.test(form.split('>')[0] + '>'));
  if (forms.length !== 1) return fail('expected exactly one signup form');
  const [form] = forms;
  const tag = form.split('>')[0];
  if (!/\smethod="post"/i.test(tag) || !/\saction="\/api\/lead"/.test(tag)
      || !/<input\b[^>]*\sname="email"/i.test(form) || !/<input\b[^>]*\sname="consent"/i.test(form)) {
    return fail('unexpected signup form contract');
  }
  if (/\sname="(?:name|phone|service|zip|sms_consent)"/i.test(form)) {
    return fail('public signup contains private pilot fields');
  }
  const widgets = (form.match(/<[a-z][^>]*>/gi) || [])
    .filter(element => /\sclass="(?:[^"]*\s)?cf-turnstile(?:\s[^"]*)?"/.test(element));
  const keys = [...form.matchAll(/\sdata-(?:turnstile-)?sitekey="([^"]*)"/g)];
  return widgets.length === 1 && /\sdata-sitekey="/.test(widgets[0]) && keys.length &&
    keys.every(m => m[1] === key)
    ? pass('configured public signup widget only, no pilot contact collected')
    : fail('missing, competing or mismatched signup widget');
}

// F23 needs authority at quote completion. F25/F26 need it continuously
// through booking. Use only these fixed SQL aliases. Grant times are integer
// milliseconds, so round SQLite's Julian day conversion before comparing.
export function historicalQuoteAuthority({ throughBooking = false } = {}) {
  const end = throughBooking ? 'a.booked_at' : 'q.completed_at';
  const millis = column => `round((julianday(${column})-2440587.5)*86400000)`;
  return `length(trim(v.publication_id))>0 AND julianday(v.published_at)<=julianday(q.completed_at)
    AND (v.withdrawn_at IS NULL OR julianday(v.withdrawn_at)>julianday(${end}))
    AND NOT EXISTS (SELECT 1 FROM workspace_service_revisions newer
      WHERE newer.workspace_id=v.workspace_id AND newer.slug=v.slug AND newer.revision>v.revision
        AND newer.published_at IS NOT NULL
        AND (julianday(newer.published_at) IS NULL OR julianday(newer.published_at)<=julianday(${end})))
    AND g.purpose='quote' AND g.mode='grant_keep'
    AND typeof(g.granted_at)='integer' AND g.granted_at<=${millis('q.completed_at')}
    AND typeof(g.expires_at)='integer' AND g.expires_at>${millis(end)}
    AND (g.revoked_at IS NULL OR (typeof(g.revoked_at)='integer' AND g.revoked_at>${millis(end)}))
    AND (g.erased_at IS NULL OR (typeof(g.erased_at)='integer' AND g.erased_at>${millis(end)}))
    AND c.purpose='quote-and-schedule' AND c.source='intake_quote' AND c.allow_network_reroute=0
    AND c.fields='["name","email","job_details"]' AND length(trim(c.consent_text))>0
    AND julianday(c.granted_at)<=julianday(q.completed_at)
    AND (c.revoked_at IS NULL OR julianday(c.revoked_at)>julianday(${end}))`;
}

// Use the historical publication interval, never today's current FSM pointer.
// Keep answers, contact information, private IDs and quote URLs in D1.
const serviceSql = `SELECT 1 AS correlated
  FROM leads l
  JOIN consumer_data_businesses b ON b.workspace_id=l.workspace_id AND b.source='hipowerinc'
  JOIN pricing_quote_sessions q ON q.lead_id=l.id AND q.workspace_id=l.workspace_id
  JOIN consumer_service_requests r ON r.session_id=q.id AND r.revision_id=q.fsm_version_id
  JOIN consent_records c ON c.id=r.consent_id AND c.workspace_id=l.workspace_id AND c.lead_id=l.id
  JOIN consumer_data_grants g ON g.id=r.grant_id AND g.workspace_id=b.workspace_id
    AND g.tenant_id=b.tenant_id AND g.contractor_id=b.contractor_id
  JOIN consumer_provider_links x ON x.id=g.link_id AND x.consumer_id=g.consumer_id
    AND x.workspace_id=l.workspace_id AND x.customer_id=r.customer_id
  JOIN workspace_service_revisions v ON v.id=r.revision_id AND v.workspace_id=l.workspace_id
    AND v.rate_card_version_id=q.rate_card_version_id
  JOIN pricing_fsm_versions f ON f.id=v.id AND f.fsm_id=q.fsm_id AND f.version_number=v.revision
  JOIN pricing_fsms m ON m.id=f.fsm_id AND m.workspace_id=l.workspace_id AND m.slug=v.slug
  JOIN rate_card_versions a ON a.id=v.rate_card_version_id AND a.version_number=v.revision
  JOIN rate_cards k ON k.id=a.rate_card_id AND k.workspace_id=l.workspace_id
  WHERE l.workspace_id=? AND l.id=? AND l.created_at=? AND r.id=? AND q.id=?
    AND v.id=? AND v.publication_id=? AND length(trim(v.published_by))>0
    AND ${historicalQuoteAuthority()}
    AND f.status IN ('published','archived') AND a.status IN ('published','archived')
    AND (f.published_at IS NULL OR julianday(f.published_at)<=julianday(q.completed_at))
    AND (a.published_at IS NULL OR julianday(a.published_at)<=julianday(q.completed_at))
    AND json_extract(v.definition_json,'$.slug')=v.slug AND json_extract(f.graph_json,'$.slug')=v.slug
    AND json_extract(f.graph_json,'$.vertical')=l.service_type AND json_extract(a.rates_json,'$.slug')=v.slug
    AND q.status='completed' AND q.completed_at=r.created_at AND r.created_at=l.created_at
    AND json_extract(q.quote_json,'$.kind')='quote' AND json_extract(q.quote_json,'$.terminal')=q.terminal_id
    AND EXISTS (SELECT 1 FROM json_each(f.graph_json,'$.terminals') terminal
      WHERE json_extract(terminal.value,'$.id')=q.terminal_id AND json_extract(terminal.value,'$.kind')='quote')
    AND q.quote_low>0 AND q.quote_high>=q.quote_low
    AND q.quote_low=json_extract(q.quote_json,'$.low') AND q.quote_high=json_extract(q.quote_json,'$.high')
    AND c.consumer_email=lower(trim(l.email))
    AND CASE WHEN l.campaign_id IS NOT NULL THEN
      EXISTS (SELECT 1 FROM campaigns p WHERE p.id=l.campaign_id AND p.workspace_id=l.workspace_id AND p.id=?)
      ELSE l.source<>'campaign' AND l.source=? END`;

function readPrivate(file) {
  if (!isAbsolute(file) || !file.endsWith('.json')) return null;
  const path = realpathSync(file);
  const rel = relative(realpathSync(ROOT), path);
  if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) return null;
  const info = statSync(path);
  if (!info.isFile() || info.size > 4096) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

const ref = value => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
const utc = value => typeof value === 'string' && Date.parse(value) <= Date.now()
  && new Date(value).toISOString() === value;

export async function checkPilotIntake(args, { check = d1check, readReceipt = readPrivate } = {}) {
  const missing = skip('no independently reviewed intake and quote mapping');
  const reject = detail => ({ lead: fail(detail), service: missing });
  const files = args.filter(arg => arg.startsWith('--intake-receipt='));
  const leadArgs = args.filter(arg => !files.includes(arg));
  if (files.length > 1 || files[0] === '--intake-receipt=' || args.some(arg => arg.startsWith('--live'))) {
    return reject('invalid or ambiguous intake evidence');
  }
  if (check === d1check && process.env.VERIFY_D1_ID) return reject('a database override cannot prove the pilot');
  let lead;
  try {
    // Preserve the earlier Turnstile and consent check even without AC6.
    lead = await checkPilotLead(leadArgs, check);
    if (lead.status !== 'PASS' || !files.length) return { lead, service: missing };
    const proof = readReceipt(files[0].slice('--intake-receipt='.length));
    const unattributed = ['direct', 'unknown'].includes(proof?.attribution);
    if (proof?.source !== 'hipowerinc' || proof.environment !== 'production' ||
        !Number.isSafeInteger(proof.leadId) || !leadArgs.includes('--lead-id=' + proof.leadId) ||
        !utc(proof.createdAt) || !leadArgs.includes('--created-at=' + proof.createdAt) ||
        !utc(proof.platformCreatedAt) || proof.createdAt > proof.platformCreatedAt ||
        ![proof.reviewId, proof.workspaceId, proof.platformLeadId, proof.requestId, proof.quoteId,
          proof.revisionId, proof.publicationId, proof.attribution].every(ref) ||
        !proof.quoteId.startsWith('account_') || (!unattributed && proof.attributionConsent !== true)) {
      return { lead, service: fail('invalid or mismatched F23 review') };
    }
    const db = process.env.VERIFY_GREENPUT_D1_ID;
    if (check === d1check) {
      if (!db) return { lead, service: skip('select the approved GreenPut store explicitly') };
      const binding = file => read('apps/greenput-platform/workspace/apps/api/' + file)
        .match(/^database_id = "([\da-f-]+)"/m)?.[1];
      const prod = binding('wrangler.toml'), stage = binding('wrangler.staging.toml');
      if (!prod || !stage || prod === stage || db !== prod) return { lead, service: fail('wrong GreenPut environment') };
    }
    const service = await check(serviceSql, rows => rows.length === 1 && rows[0].correlated === 1
      ? pass('one exact consented intake, source, publication and quote matched')
      : fail('missing or inconsistent published-service intake evidence'),
    [proof.workspaceId, proof.platformLeadId, proof.platformCreatedAt, proof.requestId,
      proof.quoteId, proof.revisionId, proof.publicationId,
      unattributed ? null : proof.attribution, unattributed ? 'website' : proof.attribution], db);
    return { lead, service };
  } catch {
    return lead ? { lead, service: fail('could not reconcile the scoped quote evidence') }
      : reject('could not reconcile the scoped intake evidence');
  }
}
