// duganlabs T27 (brief F25): the dogfooding scorecard at private.duganlabs.com/scorecard.
// Pure model (buildDogfoodReport) plus an upstream wrapper for createPrivateGate (withScorecard). The gate has already
// checked the owner passkey session (fail closed, 302 to /login) before the wrapper runs, so nothing here is public.
// Read-only: GET and HEAD only.
//
// Data: dl-leads GET /scorecard through the LEADS service binding (greenput T32, #330): one row per domain with counters
// and latencies only. Every row is reduced to the known counter fields before use, so no address, name, hash or free text
// can reach the page even if the upstream answer changes. Numbers are never invented: a metric without data says so.
//
//   GET /scorecard       HTML scorecard
//   GET /scorecard.json  the same model as JSON (weekly roll-up for Chief / SEM)
//   GET /scorecard.md    the weekly roll-up as Markdown
import { ownerPage } from '@duganlabs/basenative/render';
import { bnMetricReport } from '@duganlabs/basenative/evidence';
import { withBrand } from '@duganlabs/basenative/brand';
import { buildScorecard, percentile } from '@duganlabs/greenput/scorecard';
import { GATE } from '@duganlabs/greenput/gate';
import { ownerViews } from './navigation.js';

export const SCORECARD_PATH = '/scorecard';
export { SCORECARD_LINK } from './navigation.js';
export const FLOW_TYPES = ['email-subscribe'];

const SECURITY = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
  'cache-control': 'private, no-store',
  'x-robots-tag': 'noindex, nofollow',
};
const COUNTS = ['sent', 'pending', 'confirmed', 'unsubscribed', 'suppressed', 'hardBounces', 'softBounces', 'complaints', 'flowErrors'];
const DOMAIN = /^[a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9][a-z0-9-]{0,62})*$/;
const WEEK = 7 * 86400000;
const DAY = 86400000;
const nonceOf = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
const PT_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const ptTime = (iso) => PT_TIME.format(new Date(iso)).replace(/\s/g, ' ') + ' PT';

const isCount = (v) => Number.isInteger(v) && v >= 0;
const samples = (v) => (Array.isArray(v) ? v.filter((x) => Number.isInteger(x) && x >= 0) : []);

/**
 * Reduce whatever dl-leads answered to counter rows only. Unknown fields are dropped; a row whose domain is not a plain
 * hostname or source tag, or whose counters are not integers >= 0, is dropped and counted. Returns null if not an array.
 */
export function sanitizeRows(input, migrated = new Set()) {
  if (!Array.isArray(input)) return null;
  const rows = [];
  let dropped = 0;
  for (const r of input) {
    if (!r || typeof r !== 'object' || typeof r.domain !== 'string' || !DOMAIN.test(r.domain) || COUNTS.some((k) => r[k] !== undefined && !isCount(r[k]))) { dropped++; continue; }
    const row = { domain: r.domain, migrated: migrated.has(r.domain) };
    for (const k of COUNTS) row[k] = r[k] ?? 0;
    row.intakeMs = samples(r.intakeMs);
    row.unsubscribeMs = samples(r.unsubscribeMs);
    // Optional gate inputs (greenput T418923): kept only when dl-leads records them.
    if (typeof r.firstSendAt === 'string' && !Number.isNaN(Date.parse(r.firstSendAt))) row.firstSendAt = r.firstSendAt;
    if (isCount(r.unsubscribeFailures)) row.unsubscribeFailures = r.unsubscribeFailures;
    rows.push(row);
  }
  return { rows, dropped };
}

const pct = (x) => (x === null || x === undefined ? 'no data' : (x * 100).toFixed(x > 0 && x < 0.001 ? 3 : 2).replace(/\.?0+$/, '') + '%');
const ms = (x) => (x === null || x === undefined ? 'no data' : x + ' ms');

/** Delivery rate: sends not recorded as a hard bounce, over sends. Null without sends. */
const deliveryRate = (sent, hard) => (sent > 0 ? Math.max(0, sent - hard) / sent : null);

/** Cards tagged "source: dogfood" on the given boards, opened and closed (done or dropped). */
export function dogfoodIssues(boards = []) {
  const out = { opened: 0, closed: 0, items: [] };
  for (const b of boards) {
    for (const c of b?.pm?.project?.backlog ?? []) {
      const tagged = /^dogfood\b/i.test(String(c.props?.source ?? '')) || Object.values(c.props ?? {}).some((v) => /source:\s*dogfood/i.test(String(v))) || /source:\s*dogfood/i.test(c.title ?? '');
      if (!tagged) continue;
      const closed = c.status === 'done' || c.status === 'dropped';
      out.opened++;
      if (closed) out.closed++;
      out.items.push({ board: b.app, id: c.id, title: c.title, status: c.status, closed });
    }
  }
  return out;
}

/**
 * Acceptance gate for one flow type, criterion by criterion (F25):
 *   >= 30 days on >= 3 DuganLabs domains, bounce rate < 2%, complaint rate < 0.1%, 0 unsubscribe failures, 0 Sev-1 incidents.
 * Days come from each domain's firstSendAt, unsubscribe failures from a recorded count, Sev-1 from sev1Incidents (a number
 * supplied by operations). Anything not recorded is "unknown" and can never pass: the gate fails closed.
 * Rates are measured over all sends of the migrated DuganLabs domains.
 */
export function flowGate({ rows, migratedDomains, sev1Incidents = null, unsubscribeFailures = null, now = Date.now(), gate = GATE }) {
  const onFlow = rows.filter((r) => migratedDomains.has(r.domain));
  const sent = onFlow.reduce((a, r) => a + r.sent, 0);
  const hard = onFlow.reduce((a, r) => a + r.hardBounces, 0);
  const complaints = onFlow.reduce((a, r) => a + r.complaints, 0);
  const crit = [];

  const dated = onFlow.filter((r) => r.sent > 0 && r.firstSendAt);
  const daysOf = (r) => Math.max(0, Math.floor((now - Date.parse(r.firstSendAt)) / DAY));
  if (!dated.length) {
    crit.push({ id: 'days', label: gate.minDays + '+ days on ' + gate.minDomains + '+ DuganLabs domains', status: 'unknown', detail: 'first send date per domain is not recorded by dl-leads yet; 0 of ' + gate.minDomains + ' domains can be shown to have ' + gate.minDays + ' days' });
  } else {
    const mature = dated.filter((r) => daysOf(r) >= gate.minDays);
    crit.push({ id: 'days', label: gate.minDays + '+ days on ' + gate.minDomains + '+ DuganLabs domains', status: mature.length >= gate.minDomains ? 'pass' : 'fail', detail: mature.length + ' of ' + gate.minDomains + ' domains at ' + gate.minDays + '+ days (' + dated.map((r) => r.domain + ': ' + daysOf(r) + ' d').join(', ') + ')' });
  }

  const bounce = sent > 0 ? hard / sent : null;
  crit.push({ id: 'bounce', label: 'bounce rate below ' + gate.maxBounceRate * 100 + '%', status: bounce === null ? 'unknown' : bounce < gate.maxBounceRate ? 'pass' : 'fail', detail: bounce === null ? 'no sends recorded yet' : pct(bounce) + ' (' + hard + ' hard bounces / ' + sent + ' sends)' });

  const complaint = sent > 0 ? complaints / sent : null;
  crit.push({ id: 'complaint', label: 'complaint rate below ' + gate.maxComplaintRate * 100 + '%', status: complaint === null ? 'unknown' : complaint < gate.maxComplaintRate ? 'pass' : 'fail', detail: complaint === null ? 'no sends recorded yet' : pct(complaint) + ' (' + complaints + ' complaints / ' + sent + ' sends)' });

  // The flow-wide total from dl-leads (header x-dl-unsubscribe-failures) wins: it includes failures that could not be
  // attributed to a domain and is known even when no domain has a row yet. Otherwise sum the per-domain counts.
  const ufKnown = onFlow.length > 0 && onFlow.every((r) => isCount(r.unsubscribeFailures));
  const uf = isCount(unsubscribeFailures) ? unsubscribeFailures : ufKnown ? onFlow.reduce((a, r) => a + r.unsubscribeFailures, 0) : null;
  crit.push({ id: 'unsubscribe', label: '0 unsubscribe failures', status: uf === null ? 'unknown' : uf === 0 ? 'pass' : 'fail', detail: uf === null ? 'unsubscribe failures are not recorded by dl-leads yet' : uf + ' recorded' });

  const s1 = isCount(sev1Incidents) ? sev1Incidents : null;
  crit.push({ id: 'sev1', label: '0 Sev-1 incidents', status: s1 === null ? 'unknown' : s1 === 0 ? 'pass' : 'fail', detail: s1 === null ? 'no Sev-1 incident record is kept in the repo or dl-leads; confirm from the incident cards before offering the flow' : s1 + ' recorded' });

  return { pass: crit.every((c) => c.status === 'pass'), criteria: crit, domains: onFlow.map((r) => r.domain) };
}

/**
 * tenants: [{ app, content }] for every DuganLabs site. A domain counts as migrated when its content.json enables
 * signup with double opt-in (the GreenPut email-subscribe flow, brief F24).
 * boards: [{ app, pm }] scanned for "source: dogfood" cards.
 */
export function buildDogfoodReport({ leadsRows, leadsError = null, tenants = [], boards = [], sev1Incidents = null, unsubscribeFailures = null, now = new Date() }) {
  const migrated = new Set(tenants.filter((t) => t?.content?.signup?.enabled === true && t?.content?.signup?.doubleOptIn?.enabled === true && typeof t.content.domain === 'string').map((t) => t.content.domain));
  const clean = leadsRows === null || leadsRows === undefined ? null : sanitizeRows(leadsRows, migrated);
  const error = leadsError ?? (leadsRows !== null && leadsRows !== undefined && clean === null ? 'dl-leads /scorecard did not return a list' : null);
  const rows = clean?.rows ?? [];
  // Every migrated domain is listed, even with no events yet, so an empty domain reads as "no data", not as missing.
  const seen = new Set(rows.map((r) => r.domain));
  // T418923: when dl-leads records unsubscribe failures (flow-wide total present), a migrated domain with no row has 0.
  const recorded = isCount(unsubscribeFailures) || rows.some((r) => isCount(r.unsubscribeFailures)) ? { unsubscribeFailures: 0 } : {};
  const all = [...rows, ...[...migrated].filter((d) => !seen.has(d)).map((d) => ({ domain: d, migrated: true, sent: 0, pending: 0, confirmed: 0, unsubscribed: 0, suppressed: 0, hardBounces: 0, softBounces: 0, complaints: 0, flowErrors: 0, intakeMs: [], unsubscribeMs: [], ...recorded }))].sort((a, b) => a.domain.localeCompare(b.domain));
  const card = buildScorecard(all);
  const domains = card.domains.map((d, i) => ({
    ...d,
    reported: seen.has(d.domain),
    intakeSamples: all[i].intakeMs.length, unsubscribeSamples: all[i].unsubscribeMs.length,
    deliveryRate: deliveryRate(d.sent, d.hardBounces),
    unsubscribeLatencyP95Ms: d.p95UnsubscribeMs,
    unsubscribeFailures: isCount(all[i].unsubscribeFailures) ? all[i].unsubscribeFailures : null,
    firstSendAt: all[i].firstSendAt ?? null,
  }));
  const intake = all.flatMap((r) => r.intakeMs ?? []);
  const unsub = all.flatMap((r) => r.unsubscribeMs ?? []);
  const t = card.totals;
  const gates = FLOW_TYPES.map((flow) => ({ flow, ...flowGate({ rows: all, migratedDomains: migrated, sev1Incidents, unsubscribeFailures, now: now.getTime() }) }));
  return {
    configured: new Set(tenants.map(t=>t?.content?.domain).filter(Boolean)).size,
    generatedAt: now.toISOString(),
    windowStart: new Date(now.getTime() - WEEK).toISOString(),
    source: error ? 'unavailable' : 'dl-leads GET /scorecard (LEADS binding)',
    error,
    droppedRows: clean?.dropped ?? 0,
    domains,
    totals: {
      ...t,
      deliveryRate: deliveryRate(t.sent, domains.reduce((a, d) => a + d.hardBounces, 0)),
      unsubscribed: domains.reduce((a, d) => a + d.unsubscribed, 0),
      p95IntakeMs: percentile(intake, 95),
      p95UnsubscribeMs: percentile(unsub, 95),
      intakeSamples: intake.length, unsubscribeSamples: unsub.length,
      unsubscribeFailures: isCount(unsubscribeFailures) ? unsubscribeFailures : all.length && all.every((r) => isCount(r.unsubscribeFailures)) ? all.reduce((a, r) => a + r.unsubscribeFailures, 0) : null,
    },
    migrated: { count: migrated.size, domains: [...migrated].sort() },
    gates,
    dogfoodIssues: dogfoodIssues(boards),
  };
}

/** Read dl-leads /scorecard through the LEADS binding. Never throws; an error becomes an honest "unavailable". */
export async function fetchLeadsScorecard(env) {
  if (!env?.LEADS || typeof env.LEADS.fetch !== 'function') return { rows: null, error: 'LEADS binding not configured' };
  try {
    const r = await env.LEADS.fetch('https://leads.internal/scorecard', { method: 'GET' });
    if (!r.ok) return { rows: null, error: 'dl-leads /scorecard answered HTTP ' + r.status };
    // T418923: flow-wide gate inputs travel as headers beside the row array. Absent (older dl-leads) means not recorded.
    const hdr = (name) => { const v = r.headers.get(name); return v !== null && /^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : null; };
    return { rows: await r.json(), error: null, sev1Incidents: hdr('x-dl-sev1-incidents'), unsubscribeFailures: hdr('x-dl-unsubscribe-failures') };
  } catch {
    return { rows: null, error: 'dl-leads /scorecard could not be reached' };
  }
}

const STATUS_TEXT = { pass: 'Pass', fail: 'Fail', unknown: 'Not enough data' };

export function scorecardPage(c, m, {nonce, home='/', logout='/logout', navigation}) {
  const t=m.totals;
  const unavailable=Boolean(m.error);
  const any=m.domains.some(d=>d.reported);
  const sum=field=>m.domains.reduce((n,d)=>n+d[field],0);
  const metric=(label,value,detail)=>({label,value:unavailable?'Unavailable':any?value:'No data',detail:unavailable||!any?'':detail});
  const count=n=>n.toLocaleString('en-US');
  const fraction=(n,d)=>count(n)+' / '+count(d);
  const rateDetail=(n,d,unit)=>d?fraction(n,d)+' '+unit+(d===1?'':'s'):'No '+unit+'s';
  const sample=n=>count(n)+(n===1?' sample':' samples');
  const measured=(v,n)=>ms(v)+' · '+sample(n);
  const sending=m.domains.filter(d=>d.sent>0).length;
  const criteria=m.gates.map(g=>{
    const passed=g.criteria.filter(k=>k.status==='pass').length;
    return {
      label:'Acceptance gate',verdict:g.pass?'Passed':'Not passed',
      detail:passed+' of '+g.criteria.length+' checks passed'+(!t.sent||g.criteria.find(k=>k.id==='days')?.status==='pass'?'':' · Rates are preliminary'),
      criteria:g.criteria.map(k=>({
        ...k,label:k.label[0].toUpperCase()+k.label.slice(1),
        result:k.status==='unknown'?'Unknown':k.id==='days' && k.status==='fail'?'Insufficient history':k.status==='pass'?'Pass':'Fail',
        detail:k.status==='unknown'?({days:'No dated sends recorded',unsubscribe:'Failure count unavailable',sev1:'Incident count unavailable'}[k.id]??'No sends recorded'):k.detail.replace(' / 1 sends)', ' / 1 send)'),
      })),
    };
  });
  const content=bnMetricReport({
    nonce,title:'Email subscription scorecard',
    intro:'GreenPut double opt-in · '+ptTime(m.generatedAt)+' · Totals cover all recorded events. Acceptance uses migrated domains only.',
    alerts:[m.error && 'Counters unavailable: '+m.error, m.droppedRows && m.droppedRows+' invalid rows excluded. Totals may be incomplete.'],
    stats:[
      {label:'Migrated domains',value:fraction(m.migrated.count,m.configured),detail:'Double opt-in enabled'},
      metric('Sends',count(t.sent),count(sending)+(sending===1?' domain with sends':' domains with sends')),
      metric('Flow errors',count(t.flowErrors),'Recorded events'),
      metric('Confirmation',pct(t.confirmationRate),rateDetail(t.confirmed,t.confirmed+t.pending,'signup')),
      metric('Delivery',pct(t.deliveryRate),rateDetail(Math.max(0,t.sent-sum('hardBounces')),t.sent,'send')+' without hard bounce'),
      metric('Bounce rate',pct(t.bounceRate),rateDetail(sum('hardBounces'),t.sent,'send')),
      metric('Complaint rate',pct(t.complaintRate),rateDetail(sum('complaints'),t.sent,'send')),
      metric('Intake p95',ms(t.p95IntakeMs),sample(t.intakeSamples)),
      metric('Unsubscribe p95',ms(t.p95UnsubscribeMs),sample(t.unsubscribeSamples)),
    ],
    checks:criteria,
    grid:{title:'Per domain',help:'Open a domain for counts, rate denominators and timing samples.',
      columns:['Domain','Sends','Confirmation','Delivery','Errors'],empty:'No domains reported yet.',
      records:m.domains.map(d=>({
        key:d.domain,
        values:[d.domain,...(unavailable || !d.reported?Array(4).fill(unavailable?'Unavailable':'No data'):[count(d.sent),pct(d.confirmationRate),pct(d.deliveryRate),count(d.flowErrors)])],
        fields:[['Migrated',d.migrated?'Yes':'No'],...(unavailable || !d.reported?[['Observation',unavailable?'Unavailable':'No counters reported']]:[
          ['Confirmed / signups',fraction(d.confirmed,d.confirmed+d.pending)],['Pending',count(d.pending)],
          ['Sends without hard bounce',fraction(Math.max(0,d.sent-d.hardBounces),d.sent)],
          ['Hard bounces',pct(d.bounceRate)+' · '+fraction(d.hardBounces,d.sent)],['Soft bounces',count(d.softBounces)],
          ['Complaints',pct(d.complaintRate)+' · '+fraction(d.complaints,d.sent)],
          ['Unsubscribed',count(d.unsubscribed)],['Unsubscribe failures',d.unsubscribeFailures??'Unknown'],
          ['Intake p95',measured(d.p95IntakeMs,d.intakeSamples)],['Unsubscribe p95',measured(d.unsubscribeLatencyP95Ms,d.unsubscribeSamples)],
          ['First send',d.firstSendAt?ptTime(d.firstSendAt):'Unknown'],
        ])],
      }))},
    notes:{title:'Dogfooding issues',summary:m.dogfoodIssues.opened+' opened · '+m.dogfoodIssues.closed+' closed on GreenPut and BaseNative boards',
      items:m.dogfoodIssues.items.map(i=>({title:i.title,detail:i.board+'/'+i.id+' · '+i.status}))},
    exports:{title:'Weekly roll-up',links:[{label:'JSON',href:'/scorecard.json'},{label:'Markdown',href:'/scorecard.md'}],label:'Read weekly summary'},
    markdown:weeklyMarkdown(m),
  });
  return ownerPage(c,{nonce,paths:{hub:home,logout},navigation,context:'GreenPut · '+m.source,
    path:SCORECARD_PATH,title:'Email subscription scorecard',content});
}

/** Weekly roll-up as Markdown, counters only. */
export function weeklyMarkdown(m) {
  const t = m.totals;
  if(m.error) return ['# Dogfooding weekly roll-up','Generated: '+m.generatedAt,'Counters unavailable: '+m.error,'Acceptance gate not passed.'].join('\n')+'\n';
  const lines = [
    '# Dogfooding weekly roll-up',
    '',
    'Generated: ' + m.generatedAt + ' (all recorded events to date). Source: ' + m.source + '.',
    ...(m.error ? ['Counters unavailable: ' + m.error] : []),
    '',
    '## Totals',
    '- Sends: ' + t.sent,
    '- Confirmation rate: ' + pct(t.confirmationRate),
    '- Delivery rate: ' + pct(t.deliveryRate),
    '- Bounce rate: ' + pct(t.bounceRate),
    '- Complaint rate: ' + pct(t.complaintRate),
    '- Unsubscribe latency p95: ' + ms(t.p95UnsubscribeMs) + ' (' + t.unsubscribeSamples + ' samples); unsubscribe failures: ' + (isCount(t.unsubscribeFailures) ? t.unsubscribeFailures : 'not recorded'),
    '- Flow errors: ' + t.flowErrors,
    '- Intake latency p95: ' + ms(t.p95IntakeMs),
    '- Migrated domains: ' + m.migrated.count + ' (' + (m.migrated.domains.join(', ') || 'none') + ')',
    '',
    '## Acceptance gate',
    ...m.gates.flatMap((g) => ['- ' + g.flow + ': ' + (g.pass ? 'PASS' : 'NOT PASSED'), ...g.criteria.map((k) => '  - ' + STATUS_TEXT[k.status] + ': ' + k.label + ' (' + k.detail + ')')]),
    '',
    '## Per domain',
    '| Domain | Sent | Confirm % | Delivery % | Bounce % | Complaint % | Unsub p95 | Flow errors | Intake p95 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...m.domains.map((d) => '| ' + [d.domain, d.sent, pct(d.confirmationRate), pct(d.deliveryRate), pct(d.bounceRate), pct(d.complaintRate), ms(d.unsubscribeLatencyP95Ms), d.flowErrors, ms(d.p95IntakeMs)].join(' | ') + ' |'),
    '',
    '## Dogfood-found issues',
    '- Opened: ' + m.dogfoodIssues.opened + ', closed: ' + m.dogfoodIssues.closed,
  ];
  return lines.join('\n') + '\n';
}

/**
 * Wrap an upstream (portfolioUpstream) so /scorecard, /scorecard.json and /scorecard.md are answered here and everything
 * else goes to next. Runs only after createPrivateGate has accepted the owner session.
 */
export function withScorecard(next, { content, tenants = [], boards = [], sev1Incidents = null, now = () => new Date() }) {
  if (typeof next !== 'function' || !content) throw new Error('withScorecard needs next and { content }');
  const c = withBrand(content);
  return async (request, env, who = {}) => {
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    if (path !== SCORECARD_PATH && path !== SCORECARD_PATH + '.json' && path !== SCORECARD_PATH + '.md') return next(request, env, who);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY } });
    const { rows, error, sev1Incidents: recordedSev1, unsubscribeFailures } = await fetchLeadsScorecard(env);
    // An explicit sev1Incidents option (operations) wins; otherwise the count dl-leads recorded.
    const model = buildDogfoodReport({ leadsRows: rows, leadsError: error, tenants, boards, sev1Incidents: sev1Incidents ?? recordedSev1 ?? null, unsubscribeFailures: unsubscribeFailures ?? null, now: now() });
    const head = request.method === 'HEAD';
    if (path === SCORECARD_PATH + '.json') return new Response(head ? null : JSON.stringify(model), { headers: { 'content-type': 'application/json; charset=utf-8', ...SECURITY } });
    if (path === SCORECARD_PATH + '.md') return new Response(head ? null : weeklyMarkdown(model), { headers: { 'content-type': 'text/markdown; charset=utf-8', ...SECURITY } });
    const nonce = nonceOf();
    return new Response(head ? null : scorecardPage(c, model, { nonce, navigation:ownerViews({url:new URL(request.url),who}) }), {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': ["default-src 'none'", "script-src 'nonce-" + nonce + "'", "style-src 'nonce-" + nonce + "'", "img-src 'self' data:", "font-src 'self'", "connect-src 'self'", "frame-src 'none'", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'"].join('; '),
        ...SECURITY,
      },
    });
  };
}
