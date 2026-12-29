// Operational evidence for Experience Intelligence. This source never emits
// session events, exposes a web endpoint, or enters experiment assignment.
// Only one bounded, half-open interval is read. All reduction happens at source.
export const EXPERIENCE_WINDOW = 6 * 60 * 60 * 1000;

export const EXPERIENCE_ERRORS_SQL = `WITH recent AS (
  SELECT path, status_code, message,
    CASE WHEN json_valid(metadata) THEN json_extract(metadata, '$.origin')='client' ELSE 0 END AS browser
  FROM error_logs WHERE created_at >= ? AND created_at < ?
  ORDER BY created_at DESC LIMIT 5001
), buckets AS (
  SELECT CASE
    WHEN browser THEN 'client'
    WHEN path = '/api/auth/webauthn/login/verify'
      AND message = 'User verification required, but user could not be verified' THEN 'passkey'
    WHEN path = '/api/auth' OR path LIKE '/api/auth/%' THEN 'auth'
    WHEN path = '/api/reports' OR path LIKE '/api/reports/%' THEN 'reports'
    WHEN path IN ('/api/leads','/api/intake','/api/public/intake') OR path LIKE '/api/leads/%'
      OR path LIKE '/api/intake/%' OR path LIKE '/api/public/intake/%' THEN 'intake'
    ELSE 'other' END AS area
  FROM recent WHERE browser OR status_code BETWEEN 500 AND 599
)
SELECT area, count(*) AS n FROM buckets GROUP BY area
UNION ALL SELECT 'scanned',count(*) FROM recent`;

// Keep this adapter portable between the authenticated Cloudflare connector
// and the scheduled read-only runner. Never return provider error text.
export async function collectExperienceHealth(request, accountId, from, to) {
  const span = 21600000;
  if (!Number.isSafeInteger(from) || from < 0 || !Number.isSafeInteger(to) || to - from !== span
      || to % span || to > Date.now() || !/^\w+$/.test(accountId)) throw Error('Invalid observation window');
  const root = '/accounts/' + accountId;
  const data = async options => {
    const r = await request(options);
    if (!r?.success || !r.result) throw Error('Source unavailable');
    return r.result;
  };
  const readApi = async () => {
    const db = (await data({ method: 'GET', path: root + '/d1/database', query: { name: 'greenput' } }))
      .filter(x => x.name === 'greenput');
    if (db.length !== 1 || !/^[\da-f-]{36}$/i.test(db[0].uuid)) throw Error();
    const [batch] = await data({ method: 'POST', path: root + '/d1/database/' + db[0].uuid + '/query',
      body: { sql: EXPERIENCE_ERRORS_SQL, params: [new Date(from).toISOString(), new Date(to).toISOString()] } });
    const out = { passkey: 0, auth: 0, reports: 0, intake: 0, client: 0, other: 0, scanned: -1 };
    const seen = new Set();
    for (const row of batch.results) {
      if (!Object.hasOwn(out, row.area) || seen.has(row.area) || !Number.isSafeInteger(row.n) || row.n < 0) throw Error();
      seen.add(row.area);
      out[row.area] = row.n;
    }
    if (out.scanned < 0 || out.scanned > 5000 || Object.values(out).reduce((s,n) => s+n,0) > 2*out.scanned) throw Error();
    delete out.scanned;
    return out;
  };
  const readWorker = async contact => {
    const eq = (key, value) => ({ key, value, type: 'string', operation: 'eq' });
    const filters = [eq('$metadata.type','cf-worker-event'), contact
      ? eq('$workers.event.request.url','https://greenput.com/contact')
      : { key: '$metadata.service', type: 'string', operation: 'in', value: 'dl-leads,gp-tenant-site' }];
    const result = await data({ method: 'POST', path: root + '/workers/observability/telemetry/query',
      body: { queryId: 'experience-' + from + (contact ? '-contact' : '-http'),
        view: 'calculations', chartType: 'aggregate', timeframe: { from, to: to-1 },
        parameters: { calculations: [{ operator: 'count' }], filters, filterCombination: 'and', limit: 100,
          groupBys: [{ value: '$metadata.service', type: 'string' }, { value: '$metadata.statusCode', type: 'number' }] } } });
    const rows = result.calculations[0].aggregates;
    if (!Array.isArray(rows) || rows.length >= 100) throw Error();
    const metric = () => ({ requests: 0, errors: 0, missing: 0, sampled: false, exactFailures: 0 });
    const counts = { sites: metric(), leads: metric() };
    const seen = new Set();
    for (const row of rows) {
      if (row.groups.length !== 2) throw Error();
      const group = key => {
        const matches = row.groups.filter(g => g.key === key);
        if (matches.length !== 1 || !Object.hasOwn(matches[0],'value')) throw Error();
        return matches[0].value;
      };
      const service = group('$metadata.service');
      const status = group('$metadata.statusCode');
      if (service !== 'gp-tenant-site' && (contact || service !== 'dl-leads')) throw Error();
      const key = service + '/' + status;
      if (seen.has(key)) throw Error();
      seen.add(key);
      if (status === 0 || status === null) continue; // non-HTTP work
      if (!Number.isInteger(status) || status < 100 || status > 599 ||
          !Number.isSafeInteger(row.value) || row.value < 0) throw Error();
      const count = service === 'gp-tenant-site' ? counts.sites : counts.leads;
      count.requests += row.value;
      if (status >= 500) count.errors += row.value;
      if (status === 404) count.missing += row.value;
      if (row.sampleInterval !== 1) count.sampled = true;
      else if (contact ? status === 404 : status >= 500) count.exactFailures += row.value;
    }
    return contact ? counts.sites : counts;
  };
  const optional = promise => promise.catch(() => null);
  const [api, http, contact] = await Promise.all([optional(readApi()), optional(readWorker(false)), optional(readWorker(true))]);
  return { from, to, api, sites: http?.sites ?? null, leads: http?.leads ?? null, contact };
}

const areas = ['passkey','auth','reports','intake','client','other'];
const surfaces = ['sites','leads','contact'];
const closed = (o, keys) => o && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o,k));
const count = n => Number.isSafeInteger(n) && n >= 0;

// Counts describe requests or recorded errors, never people, conversion,
// attribution or a rollout decision. This path cannot assign a variant.
export function evaluateExperienceHealth(window) {
  if (!closed(window,['from','to','api',...surfaces]) || !count(window.from) || !count(window.to)
      || window.to - window.from !== EXPERIENCE_WINDOW || window.to % EXPERIENCE_WINDOW) throw Error('Invalid window');
  const missing = [], quiet = [], sampled = [], learning = [];
  const observe = (opportunity, events, reproduction, exact = events) => {
    if (!events) return;
    learning.push({ opportunity, events, estimated: exact < events, reproduction, decision: exact >= 3 ? 'investigate' : 'watch' });
  };
  if (window.api == null) missing.push('api');
  else {
    if (!closed(window.api,areas) || !areas.every(k => count(window.api[k]))) throw Error('Invalid API aggregate');
    for (const key of areas) observe(key, window.api[key], {
      passkey:'passkey-button-and-autofill', auth:'sign-in-and-recovery', reports:'report-period-and-chart',
      intake:'request-validation-and-recovery', client:'browser-console-and-events', other:'server-triage',
    }[key]);
  }
  for (const key of surfaces) {
    const m = window[key];
    if (m == null) { missing.push(key); continue; }
    if (!closed(m,['requests','errors','missing','sampled','exactFailures']) || typeof m.sampled !== 'boolean' ||
        ![m.requests,m.errors,m.missing,m.exactFailures].every(count) || m.errors+m.missing>m.requests) throw Error('Invalid Worker aggregate');
    const failures = key === 'contact' ? m.missing : m.errors;
    if (m.exactFailures > failures || (!m.sampled && m.exactFailures !== failures)) throw Error('Invalid sample');
    if (m.sampled) sampled.push(key);
    if (!m.requests) quiet.push(key);
    if (key === 'contact') observe('public-contact',m.missing,'contact-page-and-policy-links',m.exactFailures);
    else observe(key,m.errors,key === 'sites'?'public-host-matrix':'request-and-confirmation',m.exactFailures);
  }
  return { mode:'operational', from:window.from, to:window.to, missing, quiet, sampled, learning,
    customerImpact:'unmeasured', publication:'disabled' };
}
