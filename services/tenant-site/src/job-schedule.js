// T995915. Internal, read-only job records. The workspace comes from the
// trusted operator mapping, never from query parameters or a site revision.
import { bnAccordion, bnGroupedList, bnWorkspace, html, htmlHeaders } from '@duganlabs/basenative';
import { bnRelationship } from '@duganlabs/basenative/relationship';
import { canAccessExperience, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { providerMapped } from './provider-grants.js';
import { appointmentWindow, effectiveDate, instant, recordedAppointment } from './service-time.js';
import { acceptance, billingTime, displayJobNumber, dollars, finishedWork, invoiceAmounts, invoiceLines,
  utcTime, validCents, workRecord } from './work-receipt.js';
import { requestAccountConfigured } from './service-estimates.js';
import { consentFields, consentText, requestReference } from './service-request-store.js';

const host = 'admin.hipowerinc.com';
const path = '/jobs';
const size = 8;
const headers = {
  'cache-control': 'private, no-store, no-transform',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'referrer-policy': 'no-referrer',
};
const fail = status => Response.json({ error: status === 404 ? 'not-found' : 'schedule-unavailable' }, { status, headers });
export function jobScheduleConfigured(env, tenant, registry = TENANT_EXPERIENCES) {
  return env.HIPOWER_JOBS_ENABLED === 'true' && providerMapped(env, tenant, registry);
}

export function jobScheduleAvailable(env, tenant, registry, principal) {
  return jobScheduleConfigured(env, tenant, registry)
    && canAccessExperience(tenant, host, principal) && principal.owner === true
    && principal.subject === env.GREENPUT_OWNER_ID;
}

const jobStates = new Map([
  ['scheduled', 'Scheduled'], ['in_progress', 'In progress'], ['completed', 'Completed'],
  ['invoiced', 'Invoiced'], ['paid', 'Marked paid'], ['cancelled', 'Cancelled'],
]);
const paymentStates = new Map([
  ['pending', 'Pending'], ['processing', 'Processing'], ['succeeded', 'Succeeded'],
  ['failed', 'Failed'], ['refunded', 'Refunded'],
]);

// Hold the active business, operator and rows in a single D1 read. An empty
// authorized page has one NULL row. A denied request has no rows at all.
const authorized = `WITH authorized AS (
      SELECT b.workspace_id,b.tenant_id,b.contractor_id,u.email_verified_at FROM consumer_data_businesses b
      JOIN workspaces w ON w.id=b.workspace_id
      JOIN users u ON u.workspace_id=b.workspace_id AND u.id=?
      WHERE b.workspace_id=? AND b.tenant_id=? AND b.source='hipowerinc' AND b.suspended_at IS NULL
        AND u.role='owner' AND datetime(u.email_verified_at) IS NOT NULL
        AND datetime(u.email_verified_at)<=datetime('now')
    )`;

// Require the original relationship and lead even if two requests belong
// to the same customer. Do not select any profile or grant snapshot values.
const requestLinks = `
  JOIN consumer_data_grants g ON g.id=r.grant_id AND g.workspace_id=a.workspace_id
    AND g.tenant_id=a.tenant_id AND g.contractor_id=a.contractor_id
  JOIN consumer_provider_links link ON link.id=g.link_id AND link.workspace_id=g.workspace_id
    AND link.consumer_id=g.consumer_id AND link.customer_id=r.customer_id
  JOIN pricing_quote_sessions s ON s.id=r.session_id AND s.workspace_id=g.workspace_id
    AND s.fsm_version_id=r.revision_id
  JOIN workspace_service_revisions v ON v.id=r.revision_id AND v.workspace_id=g.workspace_id
  JOIN consent_records d ON d.id=r.consent_id AND d.workspace_id=g.workspace_id AND d.lead_id=s.lead_id`;

// A historical disclosure is distinct from both the lead lifecycle and a
// current grant. This view cannot establish permission to send a message.
const receipt = `'request_id', CASE WHEN g.erased_at IS NULL AND g.mode='grant_keep'
    AND g.purpose='quote' AND substr(r.session_id,1,8)='account_' THEN r.id END,
  'contact', CASE WHEN d.revoked_at IS NOT NULL THEN 'withdrawn'
    WHEN d.source='intake_quote' AND d.purpose='quote-and-schedule' AND d.allow_network_reroute=0
      AND d.fields=? AND d.consent_text=? THEN 'recorded' ELSE 'unknown' END,
  'grant_ended', g.revoked_at IS NOT NULL OR g.expires_at <= (julianday('now')-2440587.5)*86400000`;

async function readPage(db, operator, tenantId, page, sql, args) {
  const { success, error, results } = await db.prepare(authorized + sql)
    .bind(operator.actorId, operator.workspaceId, tenantId, ...args, size + 1, size * (page - 1)).all();
  if (success === false || error || !Array.isArray(results) || results.length > size + 1) {
    throw new Error('Schedule unavailable');
  }
  // SQLite datetime() also accepts relative expressions and rolls invalid
  // days forward. Require recorded UTC evidence from this same read.
  if (!results.length || !effectiveDate(results[0].email_verified_at, Date.now(), true)) return null;
  if (results.length === 1 && results[0].present === 0) return [];
  if (results.some(row => row.present !== 1)) throw new Error('Invalid record');
  return results;
}

async function requests(db, operator, tenantId, page) {
  return readPage(db, operator, tenantId, page, `, selected AS (
      SELECT g.workspace_id,r.id,r.created_at,json_object(${receipt}) AS receipt,
        CASE WHEN v.published_at IS NOT NULL AND json_valid(v.definition_json)
          THEN json_extract(v.definition_json,'$.name') END AS service,
        CASE WHEN l.withdrawn_at IS NOT NULL THEN 'withdrawn'
          WHEN l.accepted_at IS NOT NULL THEN 'accepted' ELSE l.status END AS lead
      FROM authorized a JOIN consumer_service_requests r
      ${requestLinks}
      JOIN customers c ON c.workspace_id=g.workspace_id AND c.id=r.customer_id
      JOIN leads l ON l.workspace_id=g.workspace_id AND l.id=s.lead_id
      WHERE g.job_id IS NULL AND g.erased_at IS NULL AND g.mode='grant_keep' AND g.purpose='quote'
        AND substr(r.session_id,1,8)='account_'
        AND NOT EXISTS (SELECT 1 FROM consumer_service_bookings b WHERE b.request_id=r.id)
      ORDER BY julianday(r.created_at) DESC,r.id LIMIT ? OFFSET ?
    )
    SELECT a.email_verified_at,r.id IS NOT NULL AS present,r.created_at,r.receipt,r.service,r.lead
    FROM authorized a LEFT JOIN selected r ON r.workspace_id=a.workspace_id
    ORDER BY julianday(r.created_at) DESC,r.id`, [consentFields,consentText]);
}

// The customer invoice is the invoiced (or manually marked paid) job.
// Workspace subscription invoices and receiver fees have no place here.
// Select amounts only inside the operator's explicit history review.
const issued = "j.status IN ('invoiced','paid')";
const samePayment = 'p.workspace_id=j.workspace_id AND p.customer_id=j.customer_id AND p.job_id=j.id';
const paymentLimit = 3;
const invoiceEvidence = `
  , j.invoice_cents
  , CASE WHEN ${issued} THEN ${invoiceLines} END AS lines
  , CASE WHEN ${issued} THEN (
      SELECT json_object('linked',count(*),'succeeded',count(*) FILTER (WHERE p.status='succeeded'))
      FROM payments p WHERE ${samePayment}
    ) END AS payment_counts
  , CASE WHEN ${issued} THEN (
      SELECT json_group_array(json_object('cents',cents,'status',status,'created',created_at))
      FROM (
        SELECT CASE WHEN p.currency IN ('usd','USD') AND p.amount BETWEEN 0 AND 9007199254740991
          THEN p.amount END AS cents,p.status,p.created_at
        FROM payments p WHERE ${samePayment}
        ORDER BY julianday(p.created_at) DESC,p.id DESC LIMIT ${paymentLimit}
      )
    ) END AS recent`;

async function schedule(db, operator, tenantId, page, history, showRequests, review, work) {
  const view = history
    ? "j.status IN ('completed','invoiced','paid','cancelled')"
    : "j.status IN ('scheduled','in_progress')";
  const order = history ? 'DESC' : 'ASC';
  const results = await readPage(db, operator, tenantId, page, `, selected AS (
      SELECT j.id,j.workspace_id,j.customer_id,j.job_number,j.status,j.scheduled_start,j.scheduled_end,
        ${review ? `CASE WHEN ${issued} AND j.total BETWEEN 0 AND 9007199254740991 THEN j.total END AS invoice_cents,` : ''}
        j.invoiced_at,j.paid_at,j.assigned_to IS NOT NULL AS assigned,
        ${work ? 'j.actual_start,j.actual_end,' : ''}
        (SELECT json_object('zone',booking.time_zone${work ? ",'booked_at',booking.booked_at" : ''}${showRequests ? ',' + receipt : ''})
          FROM consumer_service_bookings booking
          JOIN consumer_service_requests r ON r.id=booking.request_id AND r.customer_id=j.customer_id
          ${requestLinks}
          WHERE booking.job_id=j.id AND (g.job_id IS NULL OR g.job_id=j.id) AND s.lead_id=l.id
            AND o.customer_id=j.customer_id AND o.converted_to_job_id=j.id
            AND l.converted_to_opportunity_id=o.id) AS receipt
      FROM authorized a JOIN jobs j ON j.workspace_id=a.workspace_id
      JOIN customers c ON c.workspace_id=j.workspace_id AND c.id=j.customer_id
      JOIN opportunities o ON o.workspace_id=j.workspace_id AND o.id=j.opportunity_id
        AND (o.customer_id IS NULL OR o.customer_id=j.customer_id)
      JOIN leads l ON l.workspace_id=j.workspace_id AND l.id=o.lead_id
      JOIN users creator ON creator.workspace_id=j.workspace_id AND creator.id=j.created_by
      LEFT JOIN users tech ON tech.workspace_id=j.workspace_id AND tech.id=j.assigned_to
      WHERE (j.assigned_to IS NULL OR tech.id IS NOT NULL) AND ${view}
      ORDER BY julianday(j.scheduled_start) ${order},j.id LIMIT ? OFFSET ?
    )
    SELECT a.email_verified_at,j.id IS NOT NULL AS present,j.job_number,j.status,j.scheduled_start,j.scheduled_end,
      j.invoiced_at,j.paid_at,j.assigned,j.receipt,
      ${work ? 'j.actual_start,j.actual_end,' : ''}
      (SELECT group_concat(DISTINCT p.status) FROM payments p WHERE ${samePayment}) AS payments
      ${review ? invoiceEvidence : ''}
    FROM authorized a LEFT JOIN selected j ON j.workspace_id=a.workspace_id
    ORDER BY julianday(j.scheduled_start) ${order},j.id`, showRequests ? [consentFields,consentText] : []);
  if (results?.some(row => !jobStates.has(row.status))) throw new Error('Invalid job');
  return results;
}

function display(value, timeOnly = false) {
  const end = value.endsWith(':00.000Z') ? 16 : value.endsWith('.000Z') ? 19 : 23;
  return value.slice(timeOnly ? 11 : 0, end).replace('T', ' ');
}

function appointment(row) {
  const visit = recordedAppointment(row);
  const assignment = row.assigned === 1 ? 'Assigned' : 'No assignment recorded';
  if (!visit) return [{ title: 'Appointment time unknown', detail: assignment }];
  const { startUtc: start, endUtc: end } = visit;
  const utc = display(start) + ' – ' + display(end, start.slice(0, 10) === end.slice(0, 10)) + ' UTC';
  if (!visit.local) return [{ title: utc, detail: visit.duration + ' · ' + assignment }];
  return [
    { title: visit.local, detail: visit.zone + ' · ' + visit.duration + ' · ' + utc },
    { title: assignment },
  ];
}

function billing(row) {
  const invoices = [];
  const invoice = billingTime(row.invoiced_at);
  const marked = billingTime(row.paid_at);
  if (row.invoiced_at) {
    const recorded = row.status === 'invoiced' || row.status === 'paid';
    invoices.push(!recorded ? 'Invoice timestamp unverified'
      : invoice ? 'Invoiced ' + display(invoice) + ' UTC' : 'Invoice time unknown');
  }
  if (row.status === 'paid' && row.paid_at) {
    invoices.push(marked && (!invoice || marked >= invoice)
      ? 'Marked paid ' + display(marked) + ' UTC' : 'Time marked paid unavailable');
  }
  const recorded = typeof row.payments === 'string' ? row.payments.split(',') : [];
  const statuses = recorded.length && recorded.every(s => paymentStates.has(s))
    ? [...paymentStates].filter(([id]) => recorded.includes(id)).map(([, label]) => label).join(', ')
    : 'Unknown';
  return { title: 'Payment records · ' + statuses, detail: invoices.join(' · ') };
}

function paymentEvidence(payment, issuedAt) {
  const status = paymentStates.get(payment.status);
  const at = billingTime(payment.created);
  if (!status || !validCents(payment.cents) || !at || !issuedAt) {
    return { title: 'Payment details unavailable' };
  }
  if (at < issuedAt) return { title: 'Earlier job payment', detail: 'Recorded before this invoice' };
  const refund = payment.status === 'refunded';
  return {
    title: (refund ? 'Original payment ' : '') + dollars(payment.cents) + ' · ' + status,
    detail: 'Recorded ' + utcTime.format(new Date(at)) + (refund ? ' · Refund amount unavailable' : ''),
  };
}

// These are counts of job records, including attempts before issue. They
// cannot identify a duplicate charge or establish an invoice balance.
function paymentReview(row, issuedAt) {
  const unknown = [{ title: 'Payment details unavailable' }];
  let counts, recent;
  try {
    counts = JSON.parse(row.payment_counts);
    recent = JSON.parse(row.recent);
  } catch { return unknown; }
  const { linked, succeeded } = counts ?? {};
  if (!Number.isSafeInteger(linked) || linked < 0 ||
      !Number.isSafeInteger(succeeded) || succeeded < 0 || succeeded > linked ||
      !Array.isArray(recent) || recent.length !== Math.min(linked, paymentLimit) ||
      recent.some(record => !paymentStates.has(record?.status))) return unknown;
  if (row.payments !== null && typeof row.payments !== 'string') return unknown;
  const statuses = row.payments?.split(',') ?? [];
  const seen = recent.filter(record => record.status === 'succeeded').length;
  if (statuses.some(status => !paymentStates.has(status)) ||
      Boolean(linked) !== Boolean(statuses.length) || Boolean(succeeded) !== statuses.includes('succeeded') ||
      recent.some(record => !statuses.includes(record.status)) ||
      seen > succeeded || succeeded - seen > linked - recent.length) return unknown;
  if (!linked) return [{ title: 'No linked payment records' }];
  const items = [];
  if (succeeded > 1) items.push({
    title: succeeded + ' payment records marked Succeeded',
    detail: 'Review each record for this job. They may cover separate payments or predate this invoice.',
  });
  if (!issuedAt) items.push({
    title: 'Payment details unavailable',
    detail: (linked === 1 ? '1 linked payment record' : linked + ' linked payment records') +
      '. A verified issue time is needed to compare payments with this invoice.',
  });
  else {
    if (linked > paymentLimit) items.push({
      title: 'Only the latest ' + paymentLimit + ' payment records are shown',
      detail: linked + ' linked payment records for this job.',
    });
    items.push(...recent.map(record => paymentEvidence(record,issuedAt)));
  }
  return items;
}

function invoiceReview(row, number) {
  const { amount, subtotal, count, issuedAt } = invoiceAmounts(row);
  const items = [{
    title: amount === null ? 'Invoice total unavailable' : 'Invoice total · ' + dollars(amount),
    detail: issuedAt ? 'Issued ' + utcTime.format(new Date(issuedAt)) : 'Invoice issue time unknown',
  }];
  if (subtotal === null) items.push({
    title: 'Subtotal unavailable',
    detail: count ? 'Check line quantities and prices' : 'No line items recorded',
  });
  else items.push({
    title: 'Line subtotal · ' + dollars(subtotal),
    detail: amount === null ? 'Cannot compare totals' : amount !== subtotal ? 'Totals differ. Review the invoice.'
      : (count === 1 ? '1 line matches' : count + ' lines match') + ' the invoice total',
  });
  items.push(...paymentReview(row, issuedAt));
  return html`${bnAccordion({ summary: html`Invoice details · ${number}`, content: html`
    ${bnGroupedList({ items, inset:false, className:'workspace-stack', ariaLabel:'Invoice records for ' + number })}
    <p>Balance, void status and settlement are unverified. GreenPut fees are separate.</p>
  ` })}`;
}

const leads = new Map([
  ['new','New'], ['contacted','Contacted'], ['qualified','Qualified'], ['unqualified','Unqualified'],
  ['converted','Converted'], ['accepted','Accepted'], ['withdrawn','Withdrawn'],
]);

async function requestItem(record) {
  const contact = record.contact === 'withdrawn' ? 'Contact withdrawn'
    : record.contact === 'recorded' ? 'Email consent recorded' : 'Contact permission unknown';
  return { title: await requestReference(record.request_id),
    detail: contact + (record.grant_ended ? ' · Sharing grant ended' : '') };
}

async function requestCard(row) {
  const record = JSON.parse(row.receipt);
  const date = instant(row.created_at);
  const submitted = date && Date.parse(date) <= Date.now() ? 'Requested ' + utcTime.format(new Date(date)) : 'Request date unavailable';
  const service = typeof row.service === 'string' && row.service.trim() && row.service.length <= 120
    ? row.service : 'Service name unavailable';
  return { title: service, description: submitted, items: [
    await requestItem(record), { title: 'Lead status · ' + (leads.get(row.lead) ?? 'Unknown') },
  ] };
}

// A printed number can repeat, with or without its #. Use only information
// visible on this page. Page position distinguishes equal or unknown times
// without exposing internal job identifiers or claiming a persistent reference.
function jobLabels(rows, page) {
  const numbers = rows.map(row => {
    const label = displayJobNumber(row.job_number);
    return label ? 'Job #' + label.replace(/^#/, '') : 'Job number unknown';
  });
  const repeated = (labels, label) => labels.indexOf(label) !== labels.lastIndexOf(label);
  const visits = numbers.map((number, index) => {
    if (!repeated(numbers, number)) return number;
    const start = appointmentWindow(rows[index])?.startUtc;
    return start ? number + ' · ' + display(start) + ' UTC' : number;
  });
  return visits.map((label, index) => repeated(visits, label)
    ? label + ' · Page ' + page + ', row ' + (index + 1) : label);
}

async function job(row, number) {
  const record = row.receipt && JSON.parse(row.receipt);
  return {
    title: number + ' · ' + jobStates.get(row.status),
    ...(row.status === 'paid' ? { description: 'This job status does not confirm a payment.' } : {}),
    items: [
      ...appointment({ ...row, time_zone: record?.zone }),
      ...(record?.request_id ? [await requestItem(record)] : []),
      ...(record?.request_id && Object.hasOwn(record, 'booked_at') && finishedWork(row.status)
        ? [...workRecord({ ...row, booked_at: record.booked_at, time_zone: record.zone }).items, { title: acceptance }] : []),
      billing(row),
      ...(row.lines ? [invoiceReview(row, number)] : []),
    ],
  };
}

function pageLink(view, page) {
  const query = new URLSearchParams();
  if (view) query.set('view', view);
  if (page > 1) query.set('page', page);
  return path + (query.size ? '?' + query : '');
}

function browse(view, page, more, showRequests) {
  const current = view === 'requests'
    ? { title: 'Service requests', description: 'Requests without a linked booking, newest first. Check contact withdrawals separately from lead status.' }
    : view === 'history'
      ? { title: 'Job history', description: 'Completed, invoiced and cancelled jobs, plus jobs marked paid. Latest scheduled start first.' }
      : { title: 'Open jobs', description: 'Scheduled and in-progress jobs. Earliest scheduled start first.' };
  return { ...current,
    items: [
      ...(view ? [{ title: 'View open jobs', href: path }] : []),
      ...(showRequests && view !== 'requests' ? [{ title: 'View service requests', href: pageLink('requests', 1) }] : []),
      ...(view !== 'history' ? [{ title: 'View job history', href: pageLink('history', 1) }] : []),
      ...(page > 1 ? [{ title: 'Previous page', href: pageLink(view, page - 1) }] : []),
      ...(more ? [{ title: 'Next page', href: pageLink(view, page + 1) }] : []),
    ] };
}

export async function jobSchedulePage(request, env, { tenant, registry, principal, entry, manifest, nonce }) {
  const url = new URL(request.url);
  if (url.origin !== 'https://' + host || url.pathname !== path
    || !jobScheduleAvailable(env, tenant, registry, principal)
    || entry?.hostname !== tenant.domain || entry.canonicalOrigin !== 'https://' + tenant.domain
    || entry.role !== 'public_apex' || !entry.customDomainActive || entry.slug !== tenant.siteId
    || !Number.isSafeInteger(entry.tenantId) || entry.tenantId < 1 || entry.config?.tenantId !== entry.tenantId
    || entry.config.status !== 'published' || entry.config.manifest?.siteId !== tenant.siteId
    || manifest?.siteId !== tenant.siteId) return fail(404);
  if (!['GET', 'HEAD'].includes(request.method)) return fail(405);
  const showRequests = requestAccountConfigured(env, registry, tenant);
  const view = url.searchParams.get('view');
  const unbooked = view === 'requests';
  const history = view === 'history';
  const work = history && showRequests && env.HIPOWER_WORK_RECEIPT_ENABLED === 'true';
  const review = history && env.HIPOWER_INVOICE_REVIEW_ENABLED === 'true';
  const page = Number(url.searchParams.get('page') ?? 1);
  if ((view && !history && !(unbooked && showRequests)) || !Number.isSafeInteger(page * size)
    || !Number.isInteger(page) || page < 1 || url.pathname + url.search !== pageLink(view, page)) {
    return fail(404);
  }
  const render = (sections, status = 200) => {
    const html = bnWorkspace({
      manifest, nonce, privateApp: true, title: 'Job schedule', context: 'HiPowerInc · Operations',
      links: [{ href: '/', label: 'Administration' }, { href: '/logout', label: 'Sign out' }],
      ...bnRelationship({ sections, sidebar: unbooked ? [{
        title: 'Reading a request',
        description: 'Match the reference to the customer’s receipt. After booking, the reference moves to the job. Lead status and contact permission are separate.',
      }, {
        title: 'Before any contact',
        description: 'A recorded disclosure is historical. Check current permission separately. This page cannot authorize contact or send messages.',
      }] : [{
        title: 'Reading the schedule',
        description: 'Times use the booking’s saved time zone when available. UTC shows the same visit. The length uses the recorded start and end times. These records do not show availability.',
      }, {
        title: 'Billing records',
        description: 'Payment records show the statuses saved for a job. Multiple payments can have different statuses. A successful payment alone does not establish the remaining balance.',
      }] }),
    });
    return new Response(request.method === 'HEAD' ? null : html, { status, headers: htmlHeaders(nonce, { extra: headers }) });
  };
  try {
    if (!env.GREENPUT_DB?.prepare || env.GREENPUT_DB === env.DB) throw new Error('Missing business store');
    const args = [env.GREENPUT_DB, env.GREENPUT_PROVIDER_OPERATOR, entry.tenantId, page];
    let unavailable = false;
    const rows = unbooked ? await requests(...args) : await schedule(...args, history, showRequests, review, work)
      .catch(error => {
        if (!review) throw error;
        // A missing invoice source must not discard the appointment or
        // withdrawal. Recheck the owner's scope on the fallback read.
        unavailable = true;
        return schedule(...args, history, showRequests, false, work);
      });
    if (!rows) return fail(403);
    // Booking or completing a job can shrink a list while its last page is
    // open. Only a verified empty page can offer the operator a way back.
    if (!rows.length && page > 1) {
      const first = browse(view, 1, false, showRequests);
      return render([{
        title: first.title + ' · Page unavailable',
        description: unbooked
          ? 'There are no requests on this page. Check the first page or look for a booked request in open jobs.'
          : history
            ? 'There are no jobs on this page. Check the first page or look for a reopened job in open jobs.'
            : 'There are no jobs on this page. Check the first page or look for completed and cancelled jobs in history.',
        items: [{ title: 'View ' + first.title.toLowerCase(), href: pageLink(view, 1) }, ...first.items],
      }], 404);
    }
    const navigation = browse(view, page, rows.length > size, showRequests);
    const empty = unbooked ? 'No requests without a linked booking' : history ? 'No matching job history' : 'No matching open jobs';
    const notice = unavailable ? [{ title: 'Invoice review unavailable', description: 'Job history is still available. Try again later.' }] : [];
    const visible = rows.slice(0, size);
    const labels = unbooked ? [] : jobLabels(visible, page);
    const cards = await Promise.all(visible.map((row, i) => unbooked ? requestCard(row) : job(row, labels[i])));
    return render([navigation, ...notice, ...(cards.length ? cards : [{ title: empty }])]);
  } catch {
    if (unbooked) return render([{ title: 'Service requests unavailable', description: 'Try again later.' }], 503);
    return render([{ title: 'Job records unavailable', description: 'The schedule could not be loaded. Try again later.' }], 503);
  }
}
