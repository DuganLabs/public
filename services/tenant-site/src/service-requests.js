// Estimates stay in the private workspace. A separate, authenticated account confirms each
// disclosure and appointment on its own origin. No anonymous writes.
import { bnWorkspace, htmlHeaders } from '@duganlabs/basenative';
import { bnRelationship } from '@duganlabs/basenative/relationship';
import { canAccessExperience } from '@duganlabs/greenput/experiences';
import { requestAccountToken } from '@duganlabs/greenput/governance';
import { readBoundedText, TenantRequestError } from '@duganlabs/greenput/tenant-request';
import { currentOffer, priceLabel, requestAccountConfigured, visitPlan } from './service-estimates.js';
import { recordedAppointment, slotLabel, visitLength } from './service-time.js';
import { acceptance, billingTime, displayJobNumber, dollars, finishedWork, invoiceAmounts, utcTime, workRecord } from './work-receipt.js';
import { availableTimes, checkRequest as check, consentText, existingRequest, permission, requestQuote, reserveTime,
  recordedPayments, recordedWork, requestReference, serviceCustomer, serviceRecords, serviceRequestCounts, stopContact } from './service-request-store.js';

const origin = 'https://account.hipowerinc.com';
const estimates = 'https://admin.hipowerinc.com/services';
const home = '/requests';
const timesPerPage = 8;
const timePage = (path, index) => index === 0 ? path : path + '?page=' + index;
const detail = row => home + '/' + row.id;
const privateHeaders = { 'cache-control':'private, no-store, no-transform',
  'x-robots-tag':'noindex, nofollow, noarchive', 'referrer-policy':'same-origin' };
const redirect = location => new Response(null,{ status:303, headers:{ ...privateHeaders, location } });
const stamp = async (...parts) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(JSON.stringify(parts)))), n => n.toString(16).padStart(2,'0')).join('');
const time = (date, zone = 'UTC') => new Intl.DateTimeFormat('en-US', {
  timeZone:zone, month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit',
  timeZoneName:'shortOffset',
}).format(new Date(date));
const states = { scheduled:'Scheduled', in_progress:'In progress', completed:'Completed', cancelled:'Cancelled',
  invoiced:'Invoiced', paid:'Job marked paid' };
const state = row => row.job_id ? (Object.hasOwn(states,row.status) ? states[row.status] : 'Check appointment status') :
  row.revoked_at ? 'Contact withdrawn' : 'Quote requested';

// Receipt creation timestamps use either D1 datetime('now') or a UTC ISO
// timestamp. Appointment windows instead require explicit offsets.
function recordedTime(raw) {
  if (typeof raw !== 'string') return null;
  const stamp = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw) ? raw.replace(' ','T') + 'Z' : raw;
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(stamp)) return null;
  const date = Date.parse(stamp);
  if (!Number.isFinite(date) || date > Date.now() || new Date(date).toISOString().slice(0,19) !== stamp.slice(0,19)) return null;
  return time(date);
}

function receiptStatus(row) {
  const requested = recordedTime(row.created_at);
  const visit = row.job_id && recordedAppointment(row);
  const appointment = visit
    ? 'Appointment in ' + (visit.zone ?? 'UTC') + ' · ' + (visit.local ?? slotLabel(visit, 'UTC')) + ' · ' + visit.duration
    : row.job_id && 'Appointment time unavailable';
  return [state(row), row.job_id && row.revoked_at && 'Contact withdrawn', appointment,
    requested ? 'Requested ' + requested : 'Request date unavailable'].filter(Boolean).join(' · ');
}

function receiptAppointment(row) {
  const visit = recordedAppointment(row);
  if (!visit) return [{ title: 'Appointment time unavailable' }];
  const items = [{ title: 'Appointment in UTC', detail: slotLabel(visit, 'UTC') }];
  if (visit.local) items.unshift({ title: 'Appointment in ' + visit.zone, detail: visit.local });
  else if (row.time_zone !== 'UTC') items.push({ title: 'Local appointment time unavailable' });
  return [...items, { title: 'Visit length', detail: visit.duration }];
}

function receiptPrice({ quote_low: low, quote_high: high, price_matches }) {
  // The service compiler rounds to cents. Allow floating-point noise from
  // that calculation but never round missing or corrupt evidence into a price.
  const amount = value => {
    if (!Number.isFinite(value) || value <= 0) return false;
    const cents = Math.round(value * 100);
    return Number.isSafeInteger(cents) && Math.abs(value - cents / 100) <= Number.EPSILON * value * 2;
  };
  return price_matches === 1 && amount(low) && amount(high) && high >= low ? priceLabel({ low, high }) : null;
}

function invoiceItems(evidence, ended, row, price) {
  const unavailable = [{ title:'Invoice total unavailable' }];
  if (!ended || !evidence.lines) return unavailable;
  const { amount, subtotal, issuedAt } = invoiceAmounts(evidence);
  if (!issuedAt || issuedAt < ended || amount === null || amount !== subtotal) return unavailable;
  const low = Math.round(row.quote_low * 100);
  const high = Math.round(row.quote_high * 100);
  const detail = !price ? 'Estimate comparison unavailable'
    : amount < low ? dollars(low-amount) + ' below the estimate'
    : amount > high ? dollars(amount-high) + ' above the estimate' : 'Within the estimate';
  const number = displayJobNumber(evidence.invoice_number);
  const items = [];
  if (number && price) items.push({
    title:'Invoice number · ' + number,
    detail:'Issued ' + utcTime.format(new Date(issuedAt)),
  });
  items.push({ title:'Invoice total · ' + dollars(amount), detail });
  return items;
}

async function workSection(env, who, row, price) {
  const evidence = await recordedWork(env,who,row).catch(()=>null);
  if (!evidence) return { title:'Work record unavailable', description:'You can still review the original appointment and contact permission.' };
  const { items, ended } = workRecord(evidence);
  if (evidence.status !== 'completed') items.push(...invoiceItems(evidence,ended,row,price));
  return { title:'Work recorded by HiPowerInc', description:acceptance +
    (evidence.status === 'completed' ? '' : ' The invoice shows the original charge. Check any remaining balance with HiPowerInc.'), items };
}

async function submission(request, cookie) {
  check(request.method === 'POST',405);
  check(cookie && request.headers.get('origin') === origin,403);
  check(request.headers.get('content-type')?.split(';')[0].trim() === 'application/x-www-form-urlencoded',415);
  const form = new URLSearchParams(await readBoundedText(request,1024));
  check(form.get('token') === cookie,403);
  const command = form.get('action');
  const fields = new Map([['request',['agree']],['review',['start']],['book',['start']],['withdraw',[]]]);
  check(fields.has(command),400);
  const required = ['token','action','stamp',...fields.get(command)];
  check(form.size === required.length && required.every(name => form.getAll(name).length === 1),400);
  return Object.fromEntries(form);
}

function timeChoice(slot, zone) {
  // A visit spanning midnight or an offset change has two full timestamps.
  // Keep those intact. Only the single-date format has a shared day.
  const [label, detail] = slotLabel(slot, zone).split(' · ');
  return { label, detail, value: slot.startUtc };
}

function pager(path, page, more, key) {
  const links = [];
  if (page > 0) links.push({ title:'Earlier ' + key, href:path + (page === 1 ? '' : '?page=' + (page-1)) });
  if (more) links.push({ title:'More ' + key, href:path + '?page=' + (page+1) });
  return links;
}

const paymentStates = new Map([
  ['pending','Pending'], ['processing','Processing'], ['succeeded','Succeeded'],
  ['failed','Failed'], ['refunded','Refunded'],
]);

function paymentItem(row) {
  const status = paymentStates.get(row.status);
  // Match the operator's validation of D1 UTC and explicitly zoned records.
  const at = billingTime(row.created_at);
  if (!status || !at || !Number.isSafeInteger(row.amount) || row.amount < 0 || !['usd','USD'].includes(row.currency)) {
    return { title:'Payment details unavailable' };
  }
  const date = time(at);
  const amount = dollars(row.amount);
  if (row.status === 'refunded') {
    return { title:'Original payment ' + amount + ' · ' + status, detail:'Recorded ' + date + ' · Refund amount unavailable' };
  }
  return { title:amount + ' · ' + status, detail:'Recorded ' + date };
}

async function paymentSection(env, who, row, path, number) {
  const rows = await recordedPayments(env,who,row,number-1).catch(()=>null);
  const title = 'Recorded payments';
  check(number === 1 || rows?.length,404);
  if (rows === null) return { title, description:'Payment history is unavailable for this appointment.' };
  if (!rows.length) return { title, description:'No payment records are linked to this appointment.' };
  const items = rows.slice(0,8).map(paymentItem);
  if (number > 1) items.push({ title:'Newer payments', href:number === 2 ? path : path + '?payments=' + (number-1) });
  if (rows.length > 8) items.push({ title:'Older payments', href:path + '?payments=' + (number+1) });
  return { title, description:'Original amounts and the latest status on file for this appointment. Times are in UTC.', items };
}

// The universal account can point to an existing receipt history. It cannot
// create a HiPower membership or pass the GreenPut session to the other host.
export async function serviceRequestSummary(env, { registry, identity, siteStore }, connections) {
  const tenant = registry.hipowerinc;
  if (env.HIPOWER_REQUEST_SUMMARY_ENABLED !== 'true' || !requestAccountConfigured(env, registry, tenant)
    || identity.verified !== true || identity.owner !== true || identity.subject !== env.GREENPUT_OWNER_ID) return;
  const workspaceId = env.TENANT_WORKSPACES.hipowerinc;
  if (!connections.some(c => c.source === tenant.siteId && c.workspaceId === workspaceId)) return;
  const entry = await siteStore.getActiveByHostname(tenant.domain);
  if (entry?.hostname !== tenant.domain || entry.role !== 'public_apex' || !entry.customDomainActive
    || entry.canonicalOrigin !== 'https://' + tenant.domain || entry.slug !== tenant.siteId
    || entry.config?.status !== 'published' || entry.config.manifest?.siteId !== tenant.siteId
    || !entry.tenantId || entry.tenantId !== entry.config.tenantId) return;
  const who = await serviceCustomer(env, entry, identity);
  const counts = await serviceRequestCounts(env.GREENPUT_DB, who);
  if (!Number.isSafeInteger(counts?.total) || counts.total < 1 || !Number.isSafeInteger(counts.pending)
    || counts.pending < 0 || counts.pending > counts.total) return;
  return { workspaceId, source: tenant.siteId, href: origin + home, label: 'View HiPower requests', pending: counts.pending };
}

export async function serviceRequestsPage(request, env, scope) {
  const { tenant,registry,identity,entry,manifest,nonce } = scope;
  const url = new URL(request.url);
  const path = url.pathname;
  const read = ['GET','HEAD'].includes(request.method);
  const headers = new Headers(htmlHeaders(nonce,{extra:privateHeaders}));
  const csrf = requestAccountToken(request);
  const token = csrf || crypto.randomUUID().replaceAll('-','');
  let schedulingRequest;
  function page(title, sections, { status=200, error, sidebar }={}) {
    if (!csrf && read) headers.set('set-cookie','__Host-account-form=' + token + '; HttpOnly; Secure; SameSite=Strict; Path=/');
    return new Response(request.method === 'HEAD' ? null : bnWorkspace({
      manifest, nonce, privateApp: true, context:'HiPowerInc · Your account', title, error,
      links:[...(path !== home ? [{href:home,label:'All requests'}] : []),
        {href:'/',label:'Account'}, {href:'/logout',label:'Sign out'}],
      ...bnRelationship({sections,sidebar,token,action:path}),
    }), {status,headers});
  }
  try {
    check(url.origin === origin && requestAccountConfigured(env,registry,tenant) && entry.slug === tenant.siteId
      && entry.tenantId === entry.config.tenantId && canAccessExperience(tenant,url.hostname,identity)
      && identity.owner && identity.subject === env.GREENPUT_OWNER_ID,403);
    const review = /^\/requests\/estimate\/([a-z][a-z0-9-]{0,63})\/([a-f0-9]{64})$/.exec(path);
    const requestId = /^\/requests\/([a-f0-9-]{36})$/.exec(path)?.[1];
    check(review || requestId || path === home,404);
    const payments = env.HIPOWER_PAYMENT_HISTORY_ENABLED === 'true';
    const paymentPage = read && requestId && payments && /^\?payments=(?:[2-9]|[1-9]\d{1,3})$/.test(url.search);
    check(!url.search || paymentPage || (read && !review && /^\?page=[1-9]\d{0,3}$/.test(url.search)),404);
    const offset = Number(url.searchParams.get('page') ?? 0);
    const form = read ? null : await submission(request,csrf);
    const who = await serviceCustomer(env,entry,identity);
    const db = env.GREENPUT_DB;
    const proof = (...data) => stamp(token,who.consumer_id,who.email_verified_at,who.link_id,who.customer_id,who.workspace_id,path,...data);
    if (path === home) {
      check(read,405);
      const rows = await serviceRecords(db,who,null,offset);
      check(!offset || rows.length,404);
      return page('Service requests',[{
        title:'Request history', description:rows.length ? 'Open a request to check the quote, appointment or contact permission.'
          : 'You have no requests. Start with an estimate to see whether online scheduling is available.',
        items:[...rows.slice(0,8).map(row => ({title:row.name,detail:receiptStatus(row),href:detail(row)})),
          ...pager(path,offset,rows.length > 8,'requests')],
      },{title:'New request',items:[{title:'Check an estimate',href:estimates}]}]);
    }
    if (review) {
      const offer = await currentOffer(env,entry,review[1]);
      check(offer?.token === review[2]);
      const grant = await permission(env,who,offer);
      const signature = grant && await proof(grant.id,grant.version,consentText);
      if (form) {
        check(form.action === 'request' && form.agree === 'yes',400);
        check(grant && form.stamp === signature);
        const id = await requestQuote(env,entry,who,offer,grant);
        return redirect(home+'/'+id);
      }
      const existing = grant && await existingRequest(db,who,offer,grant);
      if (existing) return page('Existing request',[{
        title:existing.name,
        description:receiptStatus(existing),
        items:[{title:'View existing request',href:detail(existing)}],
      }]);
      const choice = grant ? {
        title:'Send your request',
        description:grant.explanation + ' Access ends ' + time(grant.expires_at) + '. Saved profile details are covered through ' + time(grant.retain_until) + '.',
        forms:[{title:'Permission to contact you',description:consentText,values:{stamp:signature},
          acknowledge:'These answers are correct and I agree to this use.',command:'request',button:'Send request'}],
      } : {
        title:'Review sharing permissions',
        description:'This service requires a current Grant & Keep permission for your first name and verified email for a quote. Review the terms in your account, then return here.',
        items:[{title:'Review permissions',href:'/?estimate='+review[1]+'/'+review[2]}],
      };
      return page('Review your estimate',[{
        title:offer.definition.name, description:offer.definition.description,
        items:[{title:'Estimated price',detail:priceLabel(offer.preview)},
          {title:'Visit duration',detail:visitPlan(offer)},
          ...offer.definition.qualification.map(q=>({title:q.question,detail:q.qualifiesWhen === 'yes' ? 'Yes' : 'No'}))],
      },choice],{sidebar:[{title:'What happens next',
        description:'Sending the request creates a quote and shares the details listed here with HiPowerInc. You choose and confirm a time separately. No payment is collected.',
        items:[{title:'Change answers',href:estimates+'/'+offer.definition.slug}]}]});
    }
    const [row] = await serviceRecords(db,who,requestId);
    check(row,404);
    const showPayments = payments && row.job_id && row.revoked_at === null;
    check(!paymentPage || showPayments,404);
    // A saved page of times can outlive booking or withdrawal in another
    // tab. Resolve it only after checking this customer's exact request.
    if (read && offset && (row.job_id || row.revoked_at)) return redirect(path);
    if (form?.action === 'book' || form?.action === 'review') schedulingRequest = row;
    const withdraw = await proof('withdraw',row.grant_id,row.id);
    if (form?.action === 'withdraw') {
      check(form.stamp === withdraw);
      await stopContact(db,who,row);
      return redirect(path);
    }
    const sidebar = [{title:'Contact permission',
      description:row.revoked_at ? 'You withdrew permission for this request. Existing appointments and business records are unchanged.' : row.consent_text,
      forms: row.revoked_at ? [] : [{title:'Stop contact about this request',description:'This also closes online booking for this quote. It does not cancel an appointment or change other account permissions.',
        values:{stamp:withdraw},command:'withdraw',button:'Withdraw permission',variant:'ghost'}],
    }];
    const price = receiptPrice(row);
    const requested = recordedTime(row.created_at);
    const summary = {title:row.name,items:[
      price ? {title:'Estimated price',detail:price} : {title:'Estimated price unavailable'},
      requested ? {title:'Requested',detail:requested} : {title:'Request date unavailable'},
      {title:await requestReference(row.id)},
    ]};
    if (row.job_id || row.revoked_at) {
      if (row.job_id && form?.action === 'book') return redirect(path);
      check(read);
      if (row.job_id) summary.items.unshift(...receiptAppointment(row));
      if (row.status === 'paid') summary.description = 'This job status does not confirm a payment.';
      const sections = [summary];
      if (env.HIPOWER_WORK_RECEIPT_ENABLED === 'true' && row.job_id && row.revoked_at === null && finishedWork(row.status)) {
        sections.push(await workSection(env,who,row,price));
      }
      if (showPayments) sections.push(await paymentSection(env,who,row,path,Number(url.searchParams.get('payments') ?? 1)));
      return page(state(row),sections,{sidebar});
    }
    const offer = price && await currentOffer(env,entry,row.slug).catch(()=>null);
    if (offer && offer.definition.slug === row.slug && offer.revisionId !== row.revision_id) {
      // Keep the old quote and its contact controls intact. Start at the
      // private questions, without carrying answers or a request reference.
      check(read);
      return page('Your request',[summary,{
        title:'This offer has changed',
        description:'You can no longer book this estimate. Answer the questions again to review the current price and visit length before sending a new request.',
        items:[{title:'Start a new estimate',href:estimates+'/'+offer.definition.slug}],
      }],{sidebar});
    }
    const refresh = {title:'Check availability again',href:detail(row)};
    const times = offer && await availableTimes(env,who,row,offer,form?.action === 'book' ? form.start : null).catch(()=>null);
    if (!times) {
      check(read);
      return page('Your request',[summary,{title:'Scheduling unavailable',
        description:'The service, schedule or permission may have changed. Your request is still on file. No appointment has been made.',
        items:[refresh]}],{sidebar});
    }
    const mark = await proof(row.grant_id,offer.token,times.timezone,times.durationMinutes);
    if (form) {
      const index = times.slots.findIndex(slot=>slot.startUtc===form.start);
      const chosen = times.slots[index];
      check(chosen);
      const confirmed = await proof(mark,chosen.startUtc,chosen.endUtc);
      if (form.action === 'book') {
        check(form.stamp === confirmed);
        await reserveTime(env,entry,who,row,offer,times,chosen.startUtc);
        return redirect(path);
      }
      check(form.action === 'review' && form.stamp === mark);
      return page('Confirm appointment',[summary,{
        title:'Appointment in '+times.timezone,description:slotLabel(chosen,times.timezone),
        forms:[{title:'Book this time?',description:'The time is not held until you confirm. No payment is taken on this page.',
          values:{stamp:confirmed,start:chosen.startUtc},command:'book',button:'Book appointment'}],
        items:[{title:'Visit length',detail:visitLength(chosen)},{title:'Choose another time',href:timePage(path,Math.floor(index/timesPerPage))}],
      }],{sidebar});
    }
    const slots = times.slots.slice(offset*timesPerPage,(offset+1)*timesPerPage);
    if (offset && !slots.length) return page('Your request',[summary,{title:'Times unavailable',
      description:'This page has no appointment times. Check the latest options for this request.',items:[refresh]}],
      {status:404,sidebar});
    return page('Your request',[summary,{
      title:'Choose a time',description:slots.length ? 'Appointments are shown in '+times.timezone+'. You can review your choice before booking.'
        : 'No appointments are currently available. Check back later.',
      formsFirst:true,
      items:slots.length ? pager(path,offset,times.slots.length>(offset+1)*timesPerPage,'times') : [refresh],
      forms:slots.length ? [{title:'Available appointments',description:times.durationMinutes+' minutes per visit · Page '+(offset+1),
        values:{stamp:mark},name:'start',choices:slots.map(s=>timeChoice(s,times.timezone)),
        command:'review',button:'Review time'}] : [],
    }],{sidebar});
  } catch (error) {
    const status = error instanceof TenantRequestError ? error.status : [403,429].includes(error?.status) ? error.status : 503;
    if ([400,403,404,405,413,415].includes(status)) return new Response(null,{status,headers});
    const next = schedulingRequest ? [{title:'Reopen this request',href:detail(schedulingRequest)}]
      : [{title:'View requests',href:home},{title:'Check the latest estimate',href:estimates}];
    const conflict = schedulingRequest?.revoked_at
      ? 'Contact permission was withdrawn. Online booking is closed for this request.'
      : schedulingRequest?.job_id ? 'This request already has an appointment record. Reopen it to check the current status.'
      : 'The appointment, service or permission changed. Review the latest details before continuing.';
    return page('Check your request',[{title:'Next steps',items:next}],{status,error:status === 409 ? conflict
      : status === 429 ? 'Too many requests. Please try again later.' : 'We could not verify this request. Check your requests before trying again.'});
  }
}
