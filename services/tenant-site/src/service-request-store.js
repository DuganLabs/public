// One transaction boundary for an explicitly requested quote. No public
// session capability, account lookup by email, or independent fee writer.
import { effectiveDate } from './service-time.js';
import { createGovernance, currentTerms } from '@duganlabs/greenput/governance';
import { TenantRequestError } from '@duganlabs/greenput/tenant-request';
import { coerceScreenAnswers, step } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/session.ts';
import { accountQuoteId, loadEligibleService, loadSession } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/store.ts';
import { prepareQuoteLead, qualifies } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/lead.ts';
import { prepareConsent } from '../../../apps/greenput-platform/workspace/libs/shared/consent/src/consent.ts';
import { bookQuotedJob, offerSlots } from '../../../apps/greenput-platform/workspace/apps/tenant-site/src/booking.ts';
import { currentOffer, estimateServicesSql } from './service-estimates.js';
import { finishedWork, invoiceLines } from './work-receipt.js';

const id = () => crypto.randomUUID();
const fields = ['name', 'email', 'job_details'];
export const consentFields = JSON.stringify(fields);
export const consentText = 'I confirm these answers and authorize HiPowerInc to use my first name, verified email and service answers to quote and schedule this work and contact me by email about this request. No marketing or referrals.';

// A short comparison label only. Never accept it as a key or capability.
export async function requestReference(id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)) return 'Request reference unavailable';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('service-request-reference:' + id));
  const label = Array.from(new Uint8Array(bytes, 0, 6), n => n.toString(16).padStart(2, '0')).join('');
  return 'Request reference · ' + label.toUpperCase().match(/.{4}/g).join('-');
}
export const checkRequest = (valid, status = 409) => {
  if (!valid) throw new TenantRequestError(status, 'request-unavailable');
};

// Resolve through the authenticated account's existing relationship only.
// A CRM match or a signup address cannot establish a consumer link.
export async function serviceCustomer(env, entry, identity) {
  const db = env.GREENPUT_DB;
  const row = await db.prepare(`SELECT l.id AS link_id,l.consumer_id,l.customer_id,l.workspace_id,
      a.email_verified_at,b.tenant_id,b.contractor_id,actor.email_verified_at AS operator_verified_at
    FROM consumer_provider_links l JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
    JOIN consumer_accounts a ON a.id=l.consumer_id
    JOIN consumer_data_businesses b ON b.workspace_id=l.workspace_id
    LEFT JOIN users actor ON actor.workspace_id=l.workspace_id AND actor.id=? AND actor.role='owner'
    WHERE l.consumer_id=? AND l.workspace_id=? AND b.source='hipowerinc' AND b.tenant_id=?
      AND datetime(a.email_verified_at) IS NOT NULL`)
    .bind(env.GREENPUT_PROVIDER_OPERATOR?.actorId ?? null, identity.subject, env.TENANT_WORKSPACES.hipowerinc, entry.tenantId).first();
  checkRequest(row && effectiveDate(row.email_verified_at, Date.now(), true), 403);
  // Losing an operator must disable new bookings, never the customer's withdrawal.
  if (!effectiveDate(row.operator_verified_at, Date.now(), true)) row.operator_verified_at = null;
  return row;
}

// Recheck the same live customer, operator, grant and rights snapshot inside
// quote and booking batches and when reading an existing job's payments.
const grantTables = `FROM consumer_data_grants g
    JOIN consumer_data_policies p ON p.id=g.policy_id AND p.workspace_id=g.workspace_id
    JOIN consumer_provider_links l ON l.id=g.link_id AND l.workspace_id=g.workspace_id AND l.consumer_id=g.consumer_id
    JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
    JOIN consumer_accounts a ON a.id=l.consumer_id
    JOIN consumer_data_businesses b ON b.workspace_id=g.workspace_id AND b.tenant_id=g.tenant_id
      AND b.contractor_id=g.contractor_id AND b.source='hipowerinc' AND b.suspended_at IS NULL
    JOIN users actor ON actor.workspace_id=g.workspace_id AND actor.id=?`;
const grantConditions = `actor.role='owner' AND actor.email_verified_at=?
      AND g.tenant_id=? AND g.contractor_id=? AND l.id=? AND l.customer_id=? AND a.id=? AND a.email_verified_at=?
      AND p.id=? AND p.version=? AND p.purpose='quote' AND p.mode='grant_keep'
      AND p.retention_trigger='granted' AND p.approved_at<=g.granted_at AND p.retired_at IS NULL
      AND g.version=p.version AND g.mode=p.mode AND g.purpose=p.purpose AND g.explanation=p.explanation
      AND g.retention_trigger=p.retention_trigger AND g.granted_at+p.retention_ms=g.retain_until
      AND g.granted_at+p.access_ms=g.expires_at AND g.revoked_at IS NULL AND g.erased_at IS NULL
      AND g.granted_at<=? AND g.expires_at>? AND g.retain_until>=g.expires_at
      AND g.expires_at>(julianday('now')-2440587.5)*86400000
      AND EXISTS(SELECT 1 FROM json_each(p.fields_json) WHERE value='firstName')
      AND EXISTS(SELECT 1 FROM json_each(p.fields_json) WHERE value='email')
      AND json_array_length(g.fields_json)=2
      AND EXISTS(SELECT 1 FROM json_each(g.fields_json) WHERE value='firstName')
      AND EXISTS(SELECT 1 FROM json_each(g.fields_json) WHERE value='email')
      AND json_extract(g.snapshot_json,'$.email')=a.email
      AND json_extract(g.snapshot_json,'$.firstName')=a.first_name`;
function grantValues(env, who) {
  const { id: policy, version } = env.HIPOWER_REQUEST_POLICY;
  const at = Date.now();
  return [who.operator_verified_at, who.tenant_id, who.contractor_id, who.link_id, who.customer_id, who.consumer_id,
    who.email_verified_at, policy, version, at, at];
}

// Creating or booking a quote additionally requires the exact live service
// and published rate pair. A read grant alone cannot create a retained lead.
function authority(env, who, offer) {
  const { workspace_id: workspace } = who;
  const sql = `${grantTables}
    JOIN (${estimateServicesSql}) live ON live.workspace_id=g.workspace_id
    JOIN workspace_service_revisions r ON r.id=live.current_version_id
    JOIN users publisher ON publisher.id=r.published_by AND publisher.workspace_id=g.workspace_id
    JOIN pricing_fsm_versions f ON f.id=r.id
    JOIN rate_card_versions v ON v.id=r.rate_card_version_id
    WHERE ${grantConditions}
      AND publisher.role IN ('owner','admin') AND publisher.email_verified_at=? AND r.published_at=? AND r.withdrawn_at IS NULL
      AND r.id=? AND r.publication_id=? AND r.rate_card_version_id=? AND r.slug=?
      AND r.definition_json=? AND f.graph_json=? AND v.rates_json=?`;
  return { sql, args: [env.GREENPUT_PROVIDER_OPERATOR.actorId, workspace, workspace, workspace,
    ...grantValues(env,who), offer.publisherVerifiedAt, offer.publishedAt, offer.revisionId, offer.publicationId, offer.rateId, offer.definition.slug,
    offer.definitionJson, JSON.stringify(offer.machine), JSON.stringify(offer.rateCard)] };
}

export async function permission(env, who, offer) {
  const { sql, args } = authority(env, who, offer);
  const { results } = await env.GREENPUT_DB.prepare(`SELECT g.id,g.version,g.explanation,g.expires_at,g.retain_until
    ${sql} LIMIT 2`).bind(...args).all();
  return results.length === 1 ? results[0] : null;
}

// SQLite preserves CROSS JOIN order. Start with this consumer's grants and
// receipts so unrelated quote sessions in the workspace are never enumerated.
const requestRows = (appointment = '') => `FROM consumer_data_grants g
  CROSS JOIN consumer_service_requests r ON r.grant_id=g.id
  CROSS JOIN pricing_quote_sessions s ON s.id=r.session_id AND s.workspace_id=g.workspace_id AND s.fsm_version_id=r.revision_id
  JOIN workspace_service_revisions v ON v.id=r.revision_id AND v.workspace_id=g.workspace_id
  JOIN consent_records d ON d.id=r.consent_id AND d.workspace_id=g.workspace_id AND d.lead_id=s.lead_id
  LEFT JOIN consumer_service_bookings b ON b.request_id=r.id
  ${appointment}
  WHERE g.consumer_id=? AND g.workspace_id=? AND g.link_id=? AND g.tenant_id=? AND g.contractor_id=?
    AND r.customer_id=? AND EXISTS (SELECT 1 FROM consumer_provider_links l WHERE l.id=g.link_id
      AND l.workspace_id=g.workspace_id AND l.consumer_id=g.consumer_id AND l.customer_id=r.customer_id)
    AND EXISTS (SELECT 1 FROM consumer_accounts verified WHERE verified.id=g.consumer_id AND verified.email_verified_at=?)`;
const scopeArgs = who => [who.consumer_id, who.workspace_id, who.link_id, who.tenant_id, who.contractor_id, who.customer_id, who.email_verified_at];

// Use the same receipt scope as history, independent of its current page.
// Recheck the business and verified account in the statement returning the count.
export async function serviceRequestCounts(db, who) {
  return db.prepare(`SELECT COUNT(*) AS total,
      COUNT(CASE WHEN b.request_id IS NULL AND d.revoked_at IS NULL THEN 1 END) AS pending
    ${requestRows()}
    AND EXISTS (SELECT 1 FROM consumer_data_businesses p
      JOIN customers c ON c.workspace_id=p.workspace_id AND c.id=r.customer_id
      JOIN consumer_accounts a ON a.id=g.consumer_id AND a.email_verified_at=?
      WHERE p.workspace_id=g.workspace_id AND p.tenant_id=g.tenant_id
        AND p.contractor_id=g.contractor_id AND p.source='hipowerinc' AND p.suspended_at IS NULL)`)
    .bind(...scopeArgs(who), who.email_verified_at).first();
}

// Retain the booking marker even when a job can no longer be traced back
// to this quote. A different job for the same customer cannot supply a
// time or a status. Withdrawal and duplicate-booking protection still work.
const appointmentJoin = `LEFT JOIN jobs j ON j.id=b.job_id AND j.workspace_id=g.workspace_id
  AND j.customer_id=r.customer_id AND (g.job_id IS NULL OR g.job_id=j.id)
  AND EXISTS (SELECT 1 FROM opportunities o
    JOIN leads lead ON lead.id=o.lead_id AND lead.workspace_id=o.workspace_id
    WHERE o.id=j.opportunity_id AND o.workspace_id=j.workspace_id AND o.customer_id=j.customer_id
      AND o.converted_to_job_id=j.id AND lead.id=s.lead_id AND lead.converted_to_opportunity_id=o.id)`;

// The pricing engine writes both projections together. Compare numeric
// bounds in the store without returning the quote payload or its answers.
const matchingPrice = `CASE WHEN json_valid(s.quote_json) THEN
    json_type(s.quote_json,'$.low') IN ('integer','real') AND json_type(s.quote_json,'$.high') IN ('integer','real')
    AND json_extract(s.quote_json,'$.low')=s.quote_low AND json_extract(s.quote_json,'$.high')=s.quote_high
  ELSE 0 END`;

export async function serviceRecords(db, who, requestId = null, page = 0) {
  const { results } = await db.prepare(`SELECT r.id,r.grant_id,r.revision_id,r.session_id,r.created_at,
    v.slug,json_extract(v.definition_json,'$.name') AS name,d.revoked_at,d.consent_text,
    b.job_id,b.time_zone,j.status,j.scheduled_start,j.scheduled_end, s.quote_low,s.quote_high,s.rate_card_version_id,
    ${matchingPrice} AS price_matches
    ${requestRows(appointmentJoin)} AND (? IS NULL OR r.id=?) ORDER BY r.created_at DESC,r.id LIMIT 9 OFFSET ?`)
    .bind(...scopeArgs(who), requestId, requestId, page * 8).all();
  return results;
}

// A price is never accepted from the browser. Replay the only eligible
// branch of this published first-party compiler and validate every screen.
function walk(offer, contact) {
  const { machine, rateCard, definition } = offer;
  const answers = {};
  const events = [];
  let walk = step(machine, rateCard, answers);
  for (const [i, input] of [...definition.qualification.map((q, i) => ({ ['qualification_' + i]: q.qualifiesWhen })),
    contact].entries()) {
    const from = i === definition.qualification.length ? 'contact' : 'qualification_' + i;
    checkRequest(walk.status === 'question' && walk.screen.stateId === from);
    const checked = coerceScreenAnswers(walk.screen, input);
    checkRequest(checked.ok);
    Object.assign(answers, checked.answers);
    walk = step(machine, rateCard, answers);
    events.push({ from, input, to: walk.status === 'question' ? walk.screen.stateId : walk.result.terminal });
  }
  checkRequest(walk.status === 'complete' && qualifies(walk.result)
    && walk.result.low === offer.preview.low && walk.result.high === offer.preview.high);
  return { answers, events, result: walk.result };
}

export async function existingRequest(db, who, offer, grant) {
  const row = await db.prepare(`SELECT id,customer_id FROM consumer_service_requests WHERE grant_id=? AND revision_id=?`)
    .bind(grant.id, offer.revisionId).first();
  if (!row) return null;
  checkRequest(row.customer_id === who.customer_id);
  const [receipt] = await serviceRecords(db,who,row.id);
  checkRequest(receipt);
  return receipt;
}

export async function requestQuote(env, entry, who, offer, grant) {
  const db = env.GREENPUT_DB;
  const workspaceId = who.workspace_id;
  const existing = () => existingRequest(db, who, offer, grant);
  const previous = await existing();
  if (previous) return previous.id;
  const selected = await createGovernance({ db, leads: env.LEADS }).quoteContact({
    actorId: env.GREENPUT_PROVIDER_OPERATOR.actorId, workspaceId, grantId: grant.id,
    policy: env.HIPOWER_REQUEST_POLICY, who,
  });
  const { answers, events, result } = walk(offer, { first_name: selected.firstName, email: selected.email });
  const session = { id: accountQuoteId(), workspace_id: workspaceId, lead_id: null, source_url: null };
  const now = new Date().toISOString();
  const prepared = await prepareQuoteLead({ db, session, machine: offer.machine, answers, result, newId: id, now });
  checkRequest(prepared);
  const consent = prepareConsent({ db, newId: id, now, workspaceId, leadId: prepared.lead.leadId,
    consumerEmail: prepared.lead.email, fields, source: 'intake_quote', consentText });
  const requestId = id();
  const fresh = await currentOffer(env, entry, offer.definition.slug);
  checkRequest(fresh?.token === offer.token);
  const guard = authority(env, who, offer);
  try {
    await db.batch([
      db.prepare(`INSERT INTO pricing_quote_sessions (id,workspace_id,fsm_id,fsm_version_id,rate_card_version_id,
          status,current_state_id,answers,terminal_id,quote_low,quote_high,quote_json,started_at,updated_at,completed_at)
        VALUES(?,?,(SELECT fsm_id FROM pricing_fsm_versions WHERE id=?),?,?,'completed',?,?,?,?,?,?,?,?,?)`)
        .bind(session.id,workspaceId,offer.revisionId,offer.revisionId,offer.rateId,result.terminal,
          JSON.stringify(answers),result.terminal,result.low,result.high,JSON.stringify(result),now,now,now),
      ...events.map((event,i) => db.prepare(`INSERT INTO pricing_quote_events
          (id,session_id,workspace_id,seq,from_state_id,to_state_id,input,created_at) VALUES (?,?,?,?,?,?,?,?)`)
        .bind(id(),session.id,workspaceId,i+1,event.from,event.to,JSON.stringify(event.input),now)),
      ...prepared.statements, consent.statement,
      // A missing grant makes this NOT NULL insert fail and rolls back ALL
      // commercial writes. The independent audit of the access remains.
      db.prepare(`INSERT INTO consumer_service_requests(id,grant_id,session_id,consent_id,revision_id,customer_id,created_at)
        VALUES (?,(SELECT g.id ${guard.sql} AND g.id=?),?,?,?,?,?)`)
        .bind(requestId,...guard.args,grant.id,session.id,consent.record.id,offer.revisionId,who.customer_id,now),
    ]);
    return requestId;
  } catch (error) {
    const winner = await existing();
    if (winner) return winner.id;
    throw error;
  }
}

const exactConsent = `FROM consumer_service_requests req
  JOIN pricing_quote_sessions s ON s.id=req.session_id
  JOIN consent_records d ON d.id=req.consent_id AND d.workspace_id=s.workspace_id AND d.lead_id=s.lead_id
  JOIN leads lead ON lead.id=s.lead_id AND lead.workspace_id=s.workspace_id
  JOIN consumer_data_grants grantRow ON grantRow.id=req.grant_id AND grantRow.workspace_id=s.workspace_id
  WHERE req.id=? AND req.grant_id=? AND s.id=? AND s.fsm_version_id=? AND s.rate_card_version_id=?
    AND s.status='completed' AND d.revoked_at IS NULL AND d.source='intake_quote'
    AND d.purpose='quote-and-schedule' AND d.allow_network_reroute=0 AND d.fields=? AND d.consent_text=?
    AND d.consumer_email=lower(trim(lead.email)) AND d.consumer_email=lower(trim(json_extract(grantRow.snapshot_json,'$.email')))
    AND d.consumer_phone='' AND lead.first_name=json_extract(grantRow.snapshot_json,'$.firstName')`;
const consentArgs = (row, offer) => [row.id,row.grant_id,row.session_id,offer.revisionId,offer.rateId,
  consentFields,consentText];

// Work and payments are visible only through the exact original, still authorized
// request. A shared customer or job number alone cannot establish the link.
// The operator and request policy must still be mapped to the same workspace.
async function authorizedBooking(env, who, row) {
  const operator = env.GREENPUT_PROVIDER_OPERATOR;
  const policy = env.HIPOWER_REQUEST_POLICY;
  if (env.HIPOWER_REQUESTS_ENABLED !== 'true'
    || env.ALLOW_PREVIEW_HOST === 'true' || !row.job_id || row.revoked_at !== null
    || who.workspace_id !== env.TENANT_WORKSPACES?.hipowerinc
    || operator?.subject !== who.consumer_id || operator.subject !== env.GREENPUT_OWNER_ID
    || operator.workspaceId !== who.workspace_id || policy?.workspaceId !== who.workspace_id
    || ![operator.actorId,policy.id,policy.version].every(id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id))
    || !await currentTerms(env.LEADS,who)) return null;
  return {
    sql: `FROM consumer_service_bookings booking
      JOIN jobs j ON j.id=booking.job_id
      JOIN opportunities o ON o.id=j.opportunity_id AND o.workspace_id=j.workspace_id
        AND o.customer_id=j.customer_id AND o.converted_to_job_id=j.id
      WHERE booking.request_id=? AND j.id=? AND j.workspace_id=? AND j.customer_id=?
        AND EXISTS (SELECT 1 ${exactConsent}
          AND req.customer_id=j.customer_id AND req.revision_id=s.fsm_version_id AND s.workspace_id=j.workspace_id
          AND lead.id=o.lead_id AND lead.converted_to_opportunity_id=o.id AND lead.status='converted'
          AND EXISTS (SELECT 1 FROM workspace_service_revisions v
            WHERE v.id=req.revision_id AND v.workspace_id=j.workspace_id AND v.rate_card_version_id=s.rate_card_version_id
              AND v.published_at IS NOT NULL AND v.withdrawn_at IS NULL)
          AND EXISTS (SELECT 1 ${grantTables} WHERE ${grantConditions} AND g.id=req.grant_id AND g.workspace_id=j.workspace_id
            AND (g.job_id IS NULL OR g.job_id=j.id)
            AND datetime(a.email_verified_at)<=datetime('now') AND datetime(actor.email_verified_at)<=datetime('now')))`,
    args: [row.id,row.job_id,who.workspace_id,who.customer_id,
      ...consentArgs(row,{revisionId:row.revision_id,rateId:row.rate_card_version_id}),
      operator.actorId,...grantValues(env,who)],
  };
}

export async function recordedWork(env, who, row) {
  if (env.HIPOWER_WORK_RECEIPT_ENABLED !== 'true' || !finishedWork(row.status)) return null;
  const scope = await authorizedBooking(env,who,row);
  if (!scope) return null;
  // Read the interval and any invoice together. Never compare a new invoice
  // with an estimate or booking that changed since the receipt was loaded.
  // A customer's job numbers may repeat. The booking selects the job.
  // Suppress an ambiguous label even if one copy omits the leading #.
  const read = billed => env.GREENPUT_DB.prepare(`SELECT j.status,j.actual_start,j.actual_end,
      booking.time_zone,booking.booked_at
      ${billed ? `,j.invoiced_at,j.total AS invoice_cents,${invoiceLines} AS lines,
        CASE WHEN NOT EXISTS (SELECT 1 FROM jobs other
          WHERE other.workspace_id=j.workspace_id AND other.customer_id=j.customer_id AND other.id<>j.id
            AND other.job_number IN (ltrim(j.job_number,'#'),'#'||ltrim(j.job_number,'#')))
          THEN j.job_number END AS invoice_number` : ''}
    ${scope.sql}
      AND j.status=? AND booking.time_zone IS ? AND j.scheduled_start IS ? AND j.scheduled_end IS ?
      AND EXISTS (SELECT 1 FROM pricing_quote_sessions s
        WHERE s.id=? AND s.workspace_id=j.workspace_id AND s.quote_low IS ? AND s.quote_high IS ?
          AND (${matchingPrice}) IS ?)`)
    .bind(...scope.args,row.status,row.time_zone,row.scheduled_start,row.scheduled_end,
      row.session_id,row.quote_low,row.quote_high,row.price_matches).first();
  if (row.status === 'completed') return read(false);
  try { return await read(true); }
  catch { return read(false); } // Billing unavailable. Recheck the full scope for just the interval.
}

export async function recordedPayments(env, who, row, page) {
  if (env.HIPOWER_PAYMENT_HISTORY_ENABLED !== 'true' || !Number.isSafeInteger(page) || page < 0) return null;
  const scope = await authorizedBooking(env,who,row);
  if (!scope) return null;
  const { results } = await env.GREENPUT_DB.prepare(`WITH authorized AS (
      SELECT j.id,j.workspace_id,j.customer_id ${scope.sql})
    SELECT pay.job_id IS NOT NULL AS present,pay.amount,pay.currency,pay.status,pay.created_at
    FROM authorized job LEFT JOIN payments pay
      ON pay.workspace_id=job.workspace_id AND pay.customer_id=job.customer_id AND pay.job_id=job.id
    ORDER BY julianday(pay.created_at) DESC,pay.id DESC LIMIT 9 OFFSET ?`)
    .bind(...scope.args,page*8).all();
  if (!results?.length || results.length>9) return null;
  // An authorized appointment with no payment rows has one empty LEFT JOIN.
  if (results.length === 1 && results[0].present === 0) return [];
  return results.every(r => r.present === 1) ? results : null;
}

// Snapshot the inputs before the slot generator reads the calendar.
// Compare them again inside the final booking transaction, including
// nearby job windows for travel buffers but excluding the job just added.
// The scheduler owns timezone, rounding, capacity and slot selection.
const calendarSql = `SELECT json_array(w.timezone,w.booking_lead_hours,w.booking_horizon_days,
  w.travel_buffer_minutes,w.concurrent_jobs,w.lead_fee_override_usd,w.slug,
  (SELECT json_group_array(json_array(weekday,is_open,opens_at,closes_at)) FROM
    (SELECT * FROM workspace_availability WHERE workspace_id=w.id ORDER BY weekday)),
  (SELECT json_group_array(json_array(date,is_open,opens_at,closes_at)) FROM
    (SELECT * FROM workspace_availability_exceptions WHERE workspace_id=w.id ORDER BY date)),
  (SELECT json_group_array(json_array(scheduled_start,scheduled_end)) FROM
    (SELECT scheduled_start,scheduled_end FROM jobs
      WHERE workspace_id=w.id AND id<>? AND status IN ('scheduled','in_progress')
      AND julianday(scheduled_end) >= julianday(?) - 1 - coalesce(w.travel_buffer_minutes,30)/1440.0
      AND julianday(scheduled_start) <= julianday(?) + 1 + coalesce(w.travel_buffer_minutes,30)/1440.0
      ORDER BY scheduled_start,scheduled_end))
  ) AS schedule FROM workspaces w WHERE w.id=?`;
const calendarArgs = (who,start,exclude='') => [exclude,start,start,who.workspace_id];

export async function availableTimes(env, who, row, offer, confirmingStart = null) {
  const db = env.GREENPUT_DB;
  checkRequest(!row.job_id && !row.revoked_at && offer?.revisionId === row.revision_id);
  const grant = await permission(env,who,offer);
  checkRequest(grant?.id === row.grant_id);
  const allowed = await db.prepare(`SELECT req.id ${exactConsent} AND lead.status='qualified'`)
    .bind(...consentArgs(row,offer)).first();
  checkRequest(allowed && await currentTerms(env.LEADS,who));
  const session = await loadSession(db,row.session_id);
  checkRequest(session?.workspace_id === who.workspace_id);
  const saved = JSON.parse(session.answers);
  const { result, answers } = walk(offer,{ first_name:saved.first_name,email:saved.email });
  checkRequest(JSON.stringify(saved) === JSON.stringify(answers)
    && session.quote_low === result.low && session.quote_high === result.high
    && row.quote_low === result.low && row.quote_high === result.high);
  const calendar = confirmingStart && await db.prepare(calendarSql).bind(...calendarArgs(who,confirmingStart)).first();
  const slots = await offerSlots(db,who.workspace_id,result,new Date());
  checkRequest(slots);
  return { session, result, ...slots, calendar:calendar?.schedule };
}

export async function reserveTime(env, entry, who, row, offer, times, startUtc) {
  const db = env.GREENPUT_DB;
  checkRequest(times.calendar && times.slots.some(slot=>slot.startUtc===startUtc));
  const flow = await loadEligibleService(db,who.workspace_id,offer.definition.slug);
  checkRequest(flow?.version.id === offer.revisionId && flow.rateCardVersion.id === offer.rateId);
  checkRequest((await currentOffer(env,entry,row.slug))?.token === offer.token);
  const outcome = await bookQuotedJob({
    db, session: times.session, flow, result:times.result, startUtc,
    durationMinutes:times.durationMinutes, existingCustomerId:who.customer_id, newId:id, now:new Date(),
    // This assertion is private deploy configuration, not request input.
    // The current Worker configurations leave the synthetic cohort off.
    enqueueFirstFeeAttempt: env.ENVIRONMENT === 'staging'
      && env.SELF_BOOKING_COLLECTION_WORKSPACE_ID === who.workspace_id,
    commitGuard: ({ jobId }) => {
      const guard = authority(env,who,offer);
      // The invoice renderer totals the stored lines. Carry the single booked
      // service through the same batch, using the job's exact price in cents.
      // A missing scoped line fails the booking's NOT NULL job reference.
      const lineId = id();
      return [db.prepare(`INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total)
        SELECT ?,id,title,1,total,total FROM jobs WHERE id=? AND workspace_id=? AND customer_id=?`)
        .bind(lineId,jobId,who.workspace_id,who.customer_id),
        db.prepare(`INSERT INTO consumer_service_bookings(request_id,job_id,booked_at,time_zone)
          VALUES ((SELECT req.id ${exactConsent}
            AND s.quote_low=? AND s.quote_high=? AND (${matchingPrice})
            AND req.grant_id=(SELECT g.id ${guard.sql} AND g.id=req.grant_id AND live.timezone=?)
            AND (${calendarSql})=?),(SELECT job_id FROM job_line_items WHERE id=? AND job_id=?),?,?)`)
          .bind(...consentArgs(row,offer),times.result.low,times.result.high,...guard.args,times.timezone,
            ...calendarArgs(who,startUtc,jobId),times.calendar,lineId,jobId,new Date().toISOString(),times.timezone)];
    },
  });
  checkRequest(outcome.kind === 'booked');
}

// Even a paused site, unavailable contractor or expired grant must not
// prevent the linked customer from withdrawing request-specific permission.
export async function stopContact(db, who, row) {
  await db.prepare(`UPDATE consent_records SET revoked_at=?,revoke_source='consumer_account'
    WHERE revoked_at IS NULL AND id=(SELECT r.consent_id ${requestRows()} AND r.id=?)`)
    .bind(new Date().toISOString(),...scopeArgs(who),row.id).run();
}
