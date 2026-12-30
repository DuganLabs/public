// The old dl-leads invoice tables are historical. Use only the explicitly
// selected GreenPut D1 store and an independently identified account booking.
// No data is queried by default. Set VERIFY_GREENPUT_D1_ID to the reviewed test
// store (F25) or the configured production store (F26). Never override dl-leads.
// Supply the independent GreenPut reference:
// --workspace-id=... --platform-lead-id=... --created-at=<lead ISO UTC>
// --job-id=... --revision-id=... --fee-cents=... .
// F25 additionally takes --fee-receipt=<absolute private JSON path>. An
// independent reviewer must verify the provider record and refund history.
// Supply only source 'hipowerinc', environment 'staging', reviewId, reviewedAt,
// platformCreatedAt, jobId, revisionId, bookedAt, refundedCents (zero), and
// intent {object, id, livemode, status, customer, amount, amount_received,
// currency, created, metadata: {kind, workspace_id, lead_id, meter_event_id}}.
// Times are ISO UTC except intent.created (provider Unix seconds). Never use
// an unfiltered provider response, client secret, contact or payment method.
// F26 instead takes
// --payment-id=... --invoice-cents=... --settlement-receipt=<private JSON path>.
// F26 JSON is an independently reviewed record outside the repo. Include:
//   source 'hipowerinc', environment 'production', reviewId, attribution (direct,
//   unknown or approved source ID), leadId (F23 numeric), createdAt (F23 UTC),
//   receiverId, routeEventId, routingRuleId, channel 'email', notificationEventId, receivedAt (F24),
//   workspaceId, platformLeadId, revisionId, jobId, bookedAt, completedAt,
//   feeCents, paymentId, method ('provider' or 'verified-offline'), currency 'usd',
//   grossCents, processingCents, refundedCents, netCents, settledAt, and changes
//   [{id, deltaCents, consentId, provenance ('homeowner' or 'staff-recorded'),
//   approvedAt}] ordered by decision time then ID. Use UTC ISO timestamps.
// Compare F23 and F24 first, then match the approved mapping to the GreenPut
// job. Numeric dl-leads identifiers never stand in for platform lead IDs.
import { spawnSync } from 'node:child_process';
import { mkdtempDisposableSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { DatabaseSync, constants } from 'node:sqlite';
import { ROOT, d1, d1check, exists, fail, pass, read, skip } from './verify-lib.mjs';
import { checkPilotLead } from './pilot-lead.mjs';
import { historicalQuoteAuthority } from './pilot-intake.mjs';
import { checkRouting } from './verify-t26-routing.mjs';
import { invoiceAmounts, invoiceLines } from '../../services/tenant-site/src/work-receipt.js';
import { estimatedValueCents } from '../../apps/greenput-platform/workspace/libs/shared/pricing/src/lead.ts';

// Keep the projection free of contacts, raw answers, invoice links and
// payment credentials. Revocation AFTER booking does not waive a valid fee.
const booking = `
  FROM leads l
  JOIN consumer_data_businesses b ON b.workspace_id=l.workspace_id AND b.source='hipowerinc'
  JOIN pricing_quote_sessions q ON q.lead_id=l.id AND q.workspace_id=l.workspace_id
  JOIN workspace_service_revisions v ON v.id=q.fsm_version_id AND v.workspace_id=l.workspace_id
    AND v.rate_card_version_id=q.rate_card_version_id
  JOIN consumer_service_requests r ON r.session_id=q.id AND r.revision_id=v.id
  JOIN consumer_data_grants g ON g.id=r.grant_id AND g.workspace_id=b.workspace_id
    AND g.tenant_id=b.tenant_id AND g.contractor_id=b.contractor_id
  JOIN consumer_provider_links x ON x.id=g.link_id AND x.consumer_id=g.consumer_id
    AND x.workspace_id=l.workspace_id AND x.customer_id=r.customer_id
  JOIN consent_records c ON c.id=r.consent_id AND c.lead_id=l.id AND c.workspace_id=l.workspace_id
  JOIN consumer_service_bookings a ON a.request_id=r.id
  JOIN jobs j ON j.id=a.job_id AND j.workspace_id=l.workspace_id AND j.customer_id=r.customer_id
  JOIN opportunities o ON o.id=j.opportunity_id AND o.lead_id=l.id AND o.workspace_id=l.workspace_id
    AND o.customer_id=j.customer_id
  JOIN lead_meter_events m ON m.lead_id=l.id AND m.workspace_id=l.workspace_id AND m.job_id=j.id`;

const scope = `
  WHERE l.workspace_id=? AND l.id=? AND l.created_at=? AND j.id=? AND v.id=?
    AND q.status='completed' AND json_extract(q.quote_json,'$.kind')='quote'
    AND q.quote_low>0 AND q.quote_high>=q.quote_low
    AND q.quote_low=json_extract(q.quote_json,'$.low') AND q.quote_high=json_extract(q.quote_json,'$.high')
    AND q.completed_at=r.created_at AND r.created_at=l.created_at
    AND ${historicalQuoteAuthority({ throughBooking: true })}
    AND julianday(q.completed_at)<=julianday(a.booked_at)
    AND julianday(l.qualified_at)<=julianday(a.booked_at)
    AND m.status='invoiced' AND m.payment_status='paid' AND m.refund_reason IS NULL
    AND length(trim(m.stripe_payment_intent_id))>0 AND m.price_usd*100=?
    AND julianday(m.invoiced_at) BETWEEN julianday(a.booked_at) AND julianday('now')
    AND NOT EXISTS (SELECT 1 FROM deposits WHERE job_id=j.id)
    AND NOT EXISTS (SELECT 1 FROM payments WHERE stripe_payment_intent_id=m.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM lead_meter_events other WHERE other.id<>m.id
      AND (other.job_id=j.id OR (other.workspace_id=l.workspace_id AND other.lead_id=l.id)))`;

// Join the merchant's billing customer. Match provider identifiers
// inside the selected store so none of them appear in output or result rows.
const feeSql = 'SELECT 1 AS collected ' + booking + `
  JOIN workspaces w ON w.id=m.workspace_id
  ${scope}
    AND m.id=? AND m.stripe_payment_intent_id=? AND w.stripe_customer_id=?
    AND a.booked_at=? AND unixepoch(m.invoiced_at)>=? AND julianday(m.invoiced_at)<=julianday(?)
    AND NOT EXISTS (SELECT 1 FROM deposits WHERE stripe_payment_intent_id=m.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM workspace_usage_ledger WHERE stripe_payment_intent_id=m.stripe_payment_intent_id)`;

// Prepare, never execute, the real F25 statement on a disposable local schema.
// SQLite includes the exclusions for deposits, invoice payments and other fees.
function feeRequirements() {
  using schema = new DatabaseSync(':memory:');
  schema.exec(read(platform + '/schema.sql'));
  const columns = new Map();
  schema.setAuthorizer((action, table, column) => {
    if (action === constants.SQLITE_READ) {
      if (!columns.has(table)) columns.set(table, new Set());
      if (column) columns.get(table).add(column);
    }
    return constants.SQLITE_OK;
  });
  schema.prepare(feeSql);
  return Object.fromEntries([...columns].map(([table, names]) => [table, [...names].sort()]));
}

// Return only required names, never DDL, defaults or rows from any tenant.
// A null column distinguishes an existing table with no matching columns.
const schemaSql = `SELECT required.key AS table_name, col.name AS column_name
  FROM json_each(?) required
  JOIN sqlite_master s ON s.type='table' AND s.name=required.key
  LEFT JOIN pragma_table_info(required.key) col ON col.name IN (SELECT value FROM json_each(required.value))`;

function databaseIssue(db, invoice) {
  if (process.env.VERIFY_D1_ID) return fail('dl-leads database overrides cannot prove the pilot');
  if (!db) return skip('select the approved GreenPut D1 explicitly');
  const binding = file => read(platform + '/apps/api/' + file).match(/^database_id = "([\da-f-]+)"/m)?.[1];
  const prod = binding('wrangler.toml');
  const stage = binding('wrangler.staging.toml');
  if (!prod || !stage || prod === stage || db !== (invoice ? prod : stage)) return fail('wrong GreenPut environment');
}

// Explicit database selection also applies when using this metadata check alone.
export async function checkStageFeeSchema({ db, check = d1check } = {}) {
  try {
    const issue = check === d1check && databaseIssue(db, false);
    if (issue) return issue;
    const required = feeRequirements();
    if (!Object.keys(required).length) return fail('empty F25 schema requirements');
    return await check(schemaSql, rows => {
      const tables = [], columns = [];
      for (const [table, names] of Object.entries(required)) {
        const present = new Set(rows.filter(row => row.table_name === table).map(row => row.column_name));
        if (!present.size) tables.push(table);
        else for (const name of names) if (!present.has(name)) columns.push(table + '.' + name);
      }
      const missing = [];
      if (tables.length) missing.push('tables ' + tables.sort().join(', '));
      if (columns.length) missing.push('columns ' + columns.sort().join(', '));
      return missing.length ? fail('F25 staging schema missing ' + missing.join('; ')) : pass('F25 staging schema ready');
    }, [JSON.stringify(required)], db);
  } catch {
    return fail('could not verify the F25 staging schema');
  }
}

// A staff mark alone is insufficient. Independently verified offline receipts
// require their own review, never manufacture a Stripe payment for them.
const provider = `
    AND p.id=? AND p.status='succeeded' AND lower(p.currency)='usd'
    AND p.amount=? AND p.amount=j.total AND julianday(p.created_at)>=julianday(j.invoiced_at)
    AND length(trim(p.receipt_url))>0 AND length(trim(p.stripe_payment_intent_id))>0
    AND NOT EXISTS (SELECT 1 FROM lead_meter_events WHERE stripe_payment_intent_id=p.stripe_payment_intent_id)
    AND NOT EXISTS (SELECT 1 FROM payments other WHERE other.job_id=j.id AND other.id<>p.id
      AND other.status<>'failed')`;

const invoiceSql = offline => `SELECT q.quote_low, q.quote_high, j.total AS invoice_cents, j.invoiced_at,
    b.contractor_id, a.booked_at, j.actual_end,
    ${invoiceLines} AS lines,
    (SELECT json_group_array(json_array(co.id,co.price_delta,co.decided_at,co.total_before) ORDER BY co.decided_at,co.id)
       FROM change_orders co WHERE co.job_id=j.id AND co.workspace_id=j.workspace_id AND co.status='approved') AS changes
  ${booking}
  ${offline ? '' : 'JOIN payments p ON p.job_id=j.id AND p.workspace_id=j.workspace_id AND p.customer_id=j.customer_id'}
  ${scope}
    AND j.status IN ('invoiced','paid') AND julianday(j.actual_end)>=julianday(a.booked_at)
    AND julianday(j.invoiced_at)>=julianday(j.actual_end)
    ${offline ? "AND NOT EXISTS (SELECT 1 FROM payments WHERE job_id=j.id AND status<>'failed')" : provider}`;

function privateReceipt(file) {
  if (!isAbsolute(file) || !file.endsWith('.json')) return null;
  const path = realpathSync(file);
  const rel = relative(realpathSync(ROOT), path);
  if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) return null;
  const info = statSync(path);
  if (!info.isFile() || info.size > 16384) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

const validTime = at => typeof at === 'string' && Number.isFinite(Date.parse(at))
  && new Date(at).toISOString() === at && Date.parse(at) <= Date.now();
const reference = id => typeof id === 'string' && /^[\w-]{1,128}$/.test(id);

// Compare a minimal, independently obtained test-mode Stripe projection to
// chargeOrConfirm's metadata. Provenance still requires independent review.
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));

function matchesFee(proof, [workspace, lead, at, job, revision, fee]) {
  if (!exact(proof, ['source', 'environment', 'reviewId', 'reviewedAt', 'platformCreatedAt',
    'jobId', 'revisionId', 'bookedAt', 'refundedCents', 'intent'])) return false;
  const pi = proof.intent;
  if (!exact(pi, ['object', 'id', 'livemode', 'status', 'customer', 'amount', 'amount_received',
    'currency', 'created', 'metadata'])) return false;
  const meta = pi.metadata;
  return proof.source === 'hipowerinc' && proof.environment === 'staging' && reference(proof.reviewId)
    && proof.platformCreatedAt === at && proof.jobId === job && proof.revisionId === revision
    && validTime(proof.bookedAt) && validTime(proof.reviewedAt) && at <= proof.bookedAt
    && proof.bookedAt <= proof.reviewedAt && proof.refundedCents === 0
    && pi.object === 'payment_intent' && pi.livemode === false && pi.status === 'succeeded'
    && typeof pi.id === 'string' && /^pi_[a-zA-Z0-9]{1,128}$/.test(pi.id)
    && typeof pi.customer === 'string' && /^cus_[a-zA-Z0-9]{1,128}$/.test(pi.customer)
    && pi.currency === 'usd' && pi.amount === fee && pi.amount_received === fee
    && Number.isSafeInteger(pi.created) && pi.created >= Math.floor(Date.parse(proof.bookedAt) / 1000)
    && pi.created <= Math.floor(Date.parse(proof.reviewedAt) / 1000)
    && exact(meta, ['kind', 'workspace_id', 'lead_id', 'meter_event_id'])
    && meta.kind === 'lead_fee' && meta.workspace_id === workspace && meta.lead_id === lead
    && reference(meta.meter_event_id);
}

// Compare a separately reviewed, redacted F26 receipt. Its provenance,
// permissions and real customer outcome must be reviewed independently.
function matchesReview(proof, [workspace, lead, at, job, revision, fee, payment, gross]) {
  return proof?.source === 'hipowerinc' && proof.environment === 'production'
    && reference(proof.reviewId)
    && [proof.leadId, proof.receiverId, proof.routeEventId, proof.routingRuleId, proof.notificationEventId]
      .every(id => Number.isSafeInteger(id) && id > 0)
    && proof.routeEventId < proof.notificationEventId
    && validTime(proof.createdAt) && proof.createdAt <= at && reference(proof.attribution)
    && proof.workspaceId === workspace && proof.platformLeadId === lead && proof.jobId === job
    && proof.revisionId === revision && proof.feeCents === fee && proof.paymentId === payment
    && ['provider', 'verified-offline'].includes(proof.method) && proof.currency === 'usd'
    && proof.grossCents === gross && Number.isSafeInteger(proof.netCents) && proof.netCents > 0
    && Number.isSafeInteger(proof.processingCents) && proof.processingCents >= 0
    && proof.refundedCents === 0 && gross - proof.processingCents === proof.netCents
    && validTime(proof.settledAt) && Array.isArray(proof.changes);
}

function reconcileRows(rows, proof) {
  if (rows.length !== 1) return fail('expected one matching GreenPut receipt');
  const row = rows[0];
  const { amount, subtotal, issuedAt } = invoiceAmounts(row);
  const quoted = estimatedValueCents({ low: row.quote_low, high: row.quote_high });
  const changes = JSON.parse(row.changes);
  if (changes.length !== proof.changes.length || row.contractor_id !== proof.receiverId ||
      row.booked_at !== proof.bookedAt || row.actual_end !== proof.completedAt ||
      !issuedAt || proof.settledAt < issuedAt) return fail('review does not match receiver or job timeline');
  let agreed = quoted;
  for (const [index, [id, delta, decided, before]] of changes.entries()) {
    const approval = proof.changes[index];
    if (approval?.id !== id || !reference(approval.consentId) || approval.deltaCents !== delta ||
        before !== agreed || !['homeowner', 'staff-recorded'].includes(approval.provenance) ||
        !Number.isSafeInteger(delta) || !Number.isSafeInteger(agreed + delta) ||
        !validTime(approval.approvedAt) || !validTime(decided) || approval.approvedAt < row.booked_at ||
        approval.approvedAt > decided || decided > issuedAt) return fail('missing exact change approval');
    agreed += delta;
  }
  if (!Number.isSafeInteger(quoted) || !amount || amount !== subtotal || amount !== agreed || amount !== proof.grossCents) {
    return fail('invoice does not reconcile with booked quote, changes and lines');
  }
  return pass('payment and invoice match the independent review');
}

async function checkAcquisition(proof, query) {
  const lead = ['--lead-id=' + proof.leadId, '--created-at=' + proof.createdAt];
  const intake = await checkPilotLead(lead, async (sql, judge, params) => {
    const result = await query(sql, params);
    if (result.skipped) return skip('F23 read unavailable');
    if (result.error) return fail('F23 read failed');
    return judge(result.rows);
  });
  if (intake.status !== 'PASS') return intake;
  return checkRouting([...lead, '--receiver-id=' + proof.receiverId, '--operator-receipt=review'],
    query, () => proof);
}

export async function checkPilotSettlement(args = [], {
  invoice = false, check = d1check, readReceipt = privateReceipt, leads = check === d1check ? d1 : null,
} = {}) {
  if (!Array.isArray(args) || Array.from(args).some(arg => typeof arg !== 'string')) return fail('invalid receipt arguments');
  if (args.some(arg => arg.startsWith('--live'))) return fail('read-only verifier');
  if (!args.length) return skip('no independent GreenPut booking receipt supplied');
  const prefix = invoice ? '--settlement-receipt=' : '--fee-receipt=';
  const files = args.filter(arg => arg.startsWith(prefix));
  if (invoice && !files.length) return skip('independent F26 payment and receipt review missing');
  const keys = ['workspace-id', 'platform-lead-id', 'created-at', 'job-id', 'revision-id', 'fee-cents'];
  if (invoice) keys.push('payment-id', 'invoice-cents');
  const params = [];
  for (const key of keys) {
    const found = args.filter(arg => arg.startsWith('--' + key + '='));
    const raw = found[0]?.slice(key.length + 3);
    const cents = key.endsWith('-cents');
    const valid = cents ? /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw))
      : key === 'created-at' ? validTime(raw) : reference(raw);
    if (found.length !== 1 || !valid) return fail('missing, ambiguous or invalid ' + key);
    params.push(cents ? Number(raw) : raw);
  }
  if (args.length !== keys.length + files.length || files.length > 1 || files[0] === prefix) return fail('unexpected receipt fields');
  if (!files.length) return skip('independent F25 test-mode provider receipt missing');
  const db = process.env.VERIFY_GREENPUT_D1_ID;
  if (check === d1check) {
    const issue = databaseIssue(db, invoice);
    if (issue) return issue;
  }
  try {
    const proof = readReceipt(files[0].slice(prefix.length));
    if (!invoice) {
      if (!matchesFee(proof, params)) return fail('invalid or mismatched F25 test-mode receipt');
      const schema = await checkStageFeeSchema({ db, check });
      if (schema.status !== 'PASS') return schema;
      const pi = proof.intent;
      const bound = [...params, pi.metadata.meter_event_id, pi.id, pi.customer, proof.bookedAt, pi.created, proof.reviewedAt];
      return await check(feeSql, rows => rows.length === 1 && rows[0].collected === 1
        ? pass('one receiver fee matches the reviewed test-mode PaymentIntent')
        : fail('expected one matching GreenPut fee receipt'), bound, db);
    }
    if (!matchesReview(proof, params)) return fail('invalid or mismatched settlement review');
    const routed = await checkAcquisition(proof, leads);
    if (routed.status !== 'PASS') return routed;
    const offline = proof.method === 'verified-offline';
    return await check(invoiceSql(offline), rows => reconcileRows(rows, proof), offline ? params.slice(0, 6) : params, db);
  } catch {
    return fail('could not reconcile the scoped receipt');
  }
}

const platform = 'apps/greenput-platform/workspace';
export function runPilotSuite(name) {
  const runner = 'node_modules/vitest/vitest.mjs';
  if (!exists(platform + '/' + runner)) return skip('install the nested GreenPut workspace for the isolated tests');
  const fees = name === 'fees';
  const files = fees ? ['lead-fee-booking.spec.ts', 'lead-fee-billing.spec.ts', 'lead-meter.spec.ts'] : ['commercial-journey.spec.mjs'];
  const config = fees ? 'apps/api/vitest.config.ts' : '../../../services/tenant-site/test/commerce.config.mjs';
  using temp = mkdtempDisposableSync(join(tmpdir(), 'pilot-settlement-'));
  const output = join(temp.path, 'results.json');
  // Never forward D1 credentials, provider settings or opt-in browser flags to the tests.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(path|home|userprofile|systemroot|temp|tmp|tmpdir|localappdata)$/i.test(key)));
  const run = spawnSync(process.execPath,
    [runner, 'run', '--config', config, '--reporter=json', '--outputFile', output, ...files],
    { cwd: join(ROOT, platform), env, timeout: 180000 });
  if (run.status !== 0) return fail('isolated GreenPut tests failed to run or failed assertions');
  let results;
  try { results = JSON.parse(readFileSync(output, 'utf8')); } catch { return fail('invalid Vitest report'); }
  const suites = results.testResults;
  if (!results.success || !Array.isArray(suites) || suites.length !== files.length ||
      files.some(file => !suites.some(s => s.name.endsWith(file) && s.status === 'passed'
        && s.assertionResults.length && s.assertionResults.every(test => test.status === 'passed')))) {
    return fail('missing, failed or skipped GreenPut tests');
  }
  return pass(results.numPassedTests + ' isolated tests passed');
}
