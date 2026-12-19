// duganlabs T18 / brief F16: read-only usage-meter collector.
//
// Five meters (F16 "What needs connecting"): GitHub Actions minutes, Nx Cloud credits, the daily
// Grok Bot pool snapshot, local Ollama / Hermes usage, and OpenRouter key usage / credits.
// Sources are local snapshot files (fixtures or exported readings) and, only when the caller opts in
// with allowNetwork, read-only GET requests to metadata endpoints. Anything missing, unreadable,
// malformed or lacking a usable credential yields status "unknown" with a machine-readable reason.
// Numbers are never guessed or defaulted, and no request here can spend money.
import { readFileSync, statSync } from 'node:fs';
import { redact } from './redact.js';

export const SCHEMA = 'duganlabs.usage-report/v1';
export const UNATTRIBUTED = 'unattributed';

/** Credential NAMES only (values live in Doppler duganlabs and reach the process through env). */
export const CREDENTIAL_ENV = Object.freeze({
  github_actions_minutes: ['GH_TOKEN', 'GITHUB_TOKEN'],
  openrouter_key_credits: ['OPENROUTER_API_KEY'],
});

export const METERS = Object.freeze([
  { id: 'github_actions_minutes', label: 'GitHub billing, private-repo Actions minutes', unit: 'minutes', cadence: 'weekly', source: 'GitHub billing usage API (org DuganLabs), read-only GET, or a saved response file' },
  { id: 'nx_cloud_credits', label: 'Nx Cloud credit use', unit: 'credits', cadence: 'weekly', source: 'saved Nx Cloud usage export (existing Mini login only; no new token)' },
  { id: 'grok_bot_pool', label: 'Daily Grok Bot usage snapshot (weekly pool)', unit: 'percent', cadence: 'about twice a day', source: 'Grok Bot usage snapshot JSON file (pool percent and bot split)' },
  { id: 'local_ollama_hermes', label: 'Local Ollama / Hermes usage', unit: 'tokens', cadence: 'weekly', source: 'Hermes aggregate usage JSON file from the Mini or Tower' },
  { id: 'openrouter_key_credits', label: 'OpenRouter key usage and credits', unit: 'usd', cadence: 'daily', source: 'OpenRouter GET /api/v1/key and GET /api/v1/credits, or saved response files' },
]);

export const REASONS = Object.freeze([
  'not_configured', 'file_not_found', 'file_unreadable', 'malformed_source',
  'credential_missing', 'credential_malformed', 'request_failed', 'http_error', 'no_snapshots',
]);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const round = (n) => Math.round(n * 1e6) / 1e6;

class Unknown extends Error {
  constructor(reason, detail) { super(detail ?? reason); this.reason = reason; this.detail = detail ?? null; }
}

function unknownMeter(def, reason, detail = null) {
  return { id: def.id, label: def.label, status: 'unknown', reason, detail, unit: def.unit, value: null, metrics: {}, period: null, capturedAt: null, source: def.source, byAgent: [] };
}
function measuredMeter(def, { value, metrics = {}, unit = def.unit, period = null, capturedAt = null, byAgent = [] }) {
  return { id: def.id, label: def.label, status: 'measured', reason: null, detail: null, unit, value, metrics, period, capturedAt, source: def.source, byAgent };
}

/** Read and parse a JSON source file; throws Unknown with a reason. */
function readJson(path) {
  let st;
  try { st = statSync(path); } catch { throw new Unknown('file_not_found'); }
  if (!st.isFile()) throw new Unknown('file_unreadable', 'not a regular file');
  let text;
  try { text = readFileSync(path, 'utf8'); } catch { throw new Unknown('file_unreadable'); }
  try { return JSON.parse(text); } catch { throw new Unknown('malformed_source', 'invalid JSON'); }
}

/** Credential state: { state: 'ok'|'missing'|'malformed', name, value }. Never returns the value to reports. */
export function credentialState(envVars, names) {
  let sawMalformed = false;
  for (const name of names) {
    const raw = envVars?.[name];
    if (typeof raw !== 'string' || raw.trim() === '') continue;
    const v = raw.trim();
    if (/\s/.test(v) || v.length < 8) { sawMalformed = true; continue; }
    return { state: 'ok', name, value: v };
  }
  return { state: sawMalformed ? 'malformed' : 'missing', name: null, value: null };
}

/** Agent label: trimmed string, redacted; empty becomes "unattributed". */
function agentName(v, envVars) {
  if (typeof v !== 'string' || v.trim() === '') return UNATTRIBUTED;
  return redact(v.trim(), envVars).slice(0, 80);
}

function agentRows(list, pick, envVars) {
  if (!Array.isArray(list)) return [];
  return list.map((row) => {
    if (!isObj(row)) throw new Unknown('malformed_source', 'agent row is not an object');
    const out = { agent: agentName(row.agent ?? row.name ?? row.bot, envVars) };
    for (const [key, src] of Object.entries(pick)) {
      const v = row[src];
      if (v === undefined || v === null) { out[key] = null; continue; }
      if (!isNum(v) || v < 0) throw new Unknown('malformed_source', 'agent ' + key + ' is not a non-negative number');
      out[key] = v;
    }
    return out;
  });
}

const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

// ---- meter parsers -------------------------------------------------------------------------

function parseGitHub(def, data, envVars) {
  if (!isObj(data)) throw new Unknown('malformed_source', 'expected an object');
  let minutes = null;
  let byAgent = [];
  if (Array.isArray(data.usageItems)) {
    const items = data.usageItems.filter((i) => isObj(i) && String(i.product ?? '').toLowerCase() === 'actions');
    minutes = 0;
    for (const i of items) {
      if (!isNum(i.quantity) || i.quantity < 0) throw new Unknown('malformed_source', 'usageItems quantity is not a non-negative number');
      if (i.unitType !== undefined && !/minute/i.test(String(i.unitType))) throw new Unknown('malformed_source', 'usageItems unitType is not minutes');
      minutes += i.quantity;
    }
    if (Array.isArray(data.byAgent)) byAgent = agentRows(data.byAgent, { value: 'minutes' }, envVars);
  } else if (isNum(data.minutes) && data.minutes >= 0) {
    minutes = data.minutes;
    if (Array.isArray(data.byAgent)) byAgent = agentRows(data.byAgent, { value: 'minutes' }, envVars);
  } else {
    throw new Unknown('malformed_source', 'no minutes or usageItems');
  }
  return measuredMeter(def, { value: round(minutes), period: str(data.period), capturedAt: str(data.capturedAt), byAgent: byAgent.map((a) => ({ ...a, unit: def.unit })) });
}

function parseNx(def, data, envVars) {
  if (!isObj(data) || !isNum(data.creditsUsed) || data.creditsUsed < 0) throw new Unknown('malformed_source', 'no non-negative creditsUsed');
  const metrics = {};
  for (const k of ['creditsIncluded', 'creditsRemaining']) if (isNum(data[k])) metrics[k] = data[k];
  const byAgent = agentRows(data.byAgent, { value: 'credits' }, envVars).map((a) => ({ ...a, unit: def.unit }));
  return measuredMeter(def, { value: data.creditsUsed, metrics, period: str(data.period), capturedAt: str(data.capturedAt), byAgent });
}

function grokSnapshots(data) {
  if (Array.isArray(data)) return data;
  if (isObj(data) && Array.isArray(data.snapshots)) return data.snapshots;
  if (isObj(data)) return [data];
  throw new Unknown('malformed_source', 'expected a snapshot, a list, or { snapshots: [...] }');
}

function parseGrok(def, data, envVars) {
  const snaps = grokSnapshots(data);
  if (snaps.length === 0) throw new Unknown('no_snapshots');
  for (const s of snaps) {
    if (!isObj(s) || !str(s.capturedAt) || Number.isNaN(Date.parse(s.capturedAt))) throw new Unknown('malformed_source', 'snapshot without a valid capturedAt');
    if (!isNum(s.poolPercent) || s.poolPercent < 0 || s.poolPercent > 100) throw new Unknown('malformed_source', 'snapshot poolPercent must be 0..100');
  }
  const sorted = [...snaps].sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt));
  const latest = sorted[sorted.length - 1];
  const split = latest.byAgent ?? latest.bots;
  const byAgent = agentRows(split, { sharePercent: 'sharePercent', poolPercent: 'poolPercent' }, envVars).map((a) => ({ ...a, unit: 'percent' }));
  const metrics = { snapshots: sorted.length };
  if (isNum(latest.unattributedPercent)) metrics.unattributedPercent = latest.unattributedPercent;
  return measuredMeter(def, {
    value: latest.poolPercent, metrics, capturedAt: new Date(latest.capturedAt).toISOString(),
    period: str(latest.period), byAgent,
  });
}

function localEntries(data) {
  if (Array.isArray(data)) return { entries: data, meta: {} };
  if (isObj(data) && Array.isArray(data.entries)) return { entries: data.entries, meta: data };
  throw new Unknown('malformed_source', 'expected a list of entries or { entries: [...] }');
}

function parseLocal(def, data, envVars) {
  const { entries, meta } = localEntries(data);
  const totals = { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const agents = new Map();
  let sawRequests = false;
  for (const e of entries) {
    if (!isObj(e)) throw new Unknown('malformed_source', 'entry is not an object');
    const p = e.promptTokens ?? e.prompt_eval_count ?? 0;
    const c = e.completionTokens ?? e.eval_count ?? 0;
    if (!isNum(p) || p < 0 || !isNum(c) || c < 0) throw new Unknown('malformed_source', 'token counts must be non-negative numbers');
    let t = e.totalTokens;
    if (t === undefined || t === null) t = p + c;
    if (!isNum(t) || t < 0) throw new Unknown('malformed_source', 'totalTokens must be a non-negative number');
    let r = e.requests;
    if (r === undefined || r === null) r = 1; else sawRequests = true;
    if (!isNum(r) || r < 0) throw new Unknown('malformed_source', 'requests must be a non-negative number');
    totals.requests += r; totals.promptTokens += p; totals.completionTokens += c; totals.totalTokens += t;
    const name = agentName(e.agent ?? e.profile, envVars);
    const a = agents.get(name) ?? { agent: name, unit: 'tokens', value: 0, requests: 0 };
    a.value += t; a.requests += r;
    agents.set(name, a);
  }
  if (!sawRequests && entries.length) totals.requests = entries.length;
  const metrics = { ...totals };
  return measuredMeter(def, { value: totals.totalTokens, metrics, period: str(meta.period), capturedAt: str(meta.capturedAt), byAgent: [...agents.values()] });
}

function parseOpenRouter(def, keyBody, creditsBody, envVars) {
  const k = isObj(keyBody) && isObj(keyBody.data) ? keyBody.data : keyBody;
  if (!isObj(k) || !isNum(k.usage) || k.usage < 0) throw new Unknown('malformed_source', 'key response has no non-negative usage');
  const metrics = { usageUsd: k.usage };
  for (const f of ['usage_daily', 'usage_weekly', 'usage_monthly']) if (isNum(k[f])) metrics[f.replace(/_([a-z])/g, (_, c) => c.toUpperCase()) + 'Usd'] = k[f];
  if (isNum(k.limit)) metrics.limitUsd = k.limit;
  if (isNum(k.limit_remaining)) metrics.limitRemainingUsd = k.limit_remaining;
  if (creditsBody !== undefined && creditsBody !== null) {
    const c = isObj(creditsBody) && isObj(creditsBody.data) ? creditsBody.data : creditsBody;
    if (!isObj(c) || !isNum(c.total_credits) || !isNum(c.total_usage)) throw new Unknown('malformed_source', 'credits response lacks total_credits/total_usage');
    metrics.totalCreditsUsd = c.total_credits;
    metrics.totalUsageUsd = c.total_usage;
    metrics.creditsRemainingUsd = round(c.total_credits - c.total_usage);
  }
  // The key label can identify a person or hold a key fragment; it is deliberately not copied.
  const byAgent = agentRows(isObj(keyBody) ? keyBody.byAgent : undefined, { value: 'usageUsd' }, envVars).map((a) => ({ ...a, unit: 'usd' }));
  return measuredMeter(def, { value: k.usage, metrics, byAgent });
}

// ---- network (read-only GETs, opt-in) --------------------------------------------------------

async function getJson(fetchImpl, url, token, timeoutMs) {
  let res;
  try {
    res = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json', Authorization: 'Bearer ' + token, 'User-Agent': 'duganlabs-usage' }, signal: AbortSignal.timeout(timeoutMs) });
  } catch { throw new Unknown('request_failed'); }
  if (!res || !res.ok) throw new Unknown('http_error', res ? 'HTTP ' + res.status : 'no response');
  try { return await res.json(); } catch { throw new Unknown('malformed_source', 'response is not JSON'); }
}

// ---- collection ------------------------------------------------------------------------------

/**
 * Collect all five meters.
 * options:
 *   files: { github?, nx?, grok?, local?, openrouterKey?, openrouterCredits? }  local JSON sources
 *   allowNetwork: false (default). When true, GitHub and OpenRouter may be read with read-only GETs.
 *   fetchImpl: fetch implementation (tests inject a stub; defaults to globalThis.fetch)
 *   envVars: environment (defaults to process.env)
 *   now: Date used for generatedAt
 */
export async function collectUsage(options = {}) {
  const { files = {}, allowNetwork = false, fetchImpl = globalThis.fetch, envVars = process.env, now = new Date(), timeoutMs = 15000, githubOrg = 'DuganLabs' } = options;
  const [gh, nx, grok, local, orr] = METERS;
  const meters = [];

  const fromFile = (def, path, parse) => {
    try { return parse(def, readJson(path), envVars); }
    catch (e) { if (e instanceof Unknown) return unknownMeter(def, e.reason, e.detail); throw e; }
  };

  // GitHub Actions minutes
  if (files.github) meters.push(fromFile(gh, files.github, parseGitHub));
  else if (!allowNetwork) meters.push(unknownMeter(gh, 'not_configured', 'no --github-actions file and network reads not enabled'));
  else {
    const cred = credentialState(envVars, CREDENTIAL_ENV.github_actions_minutes);
    if (cred.state !== 'ok') meters.push(unknownMeter(gh, 'credential_' + cred.state, 'needs one of ' + CREDENTIAL_ENV.github_actions_minutes.join(', ')));
    else {
      try { meters.push(parseGitHub(gh, await getJson(fetchImpl, 'https://api.github.com/organizations/' + encodeURIComponent(githubOrg) + '/settings/billing/usage', cred.value, timeoutMs), envVars)); }
      catch (e) { if (e instanceof Unknown) meters.push(unknownMeter(gh, e.reason, e.detail)); else throw e; }
    }
  }

  // Nx Cloud credits: file only (no new token or login is created; no public read API is wired).
  meters.push(files.nx ? fromFile(nx, files.nx, parseNx) : unknownMeter(nx, 'not_configured', 'no --nx-cloud file'));

  // Grok Bot pool snapshot: file only.
  meters.push(files.grok ? fromFile(grok, files.grok, parseGrok) : unknownMeter(grok, 'not_configured', 'no --grok-snapshot file'));

  // Local Ollama / Hermes usage: file only.
  meters.push(files.local ? fromFile(local, files.local, parseLocal) : unknownMeter(local, 'not_configured', 'no --local-usage file'));

  // OpenRouter key usage and credits
  if (files.openrouterKey) {
    try {
      const credits = files.openrouterCredits ? readJson(files.openrouterCredits) : null;
      meters.push(parseOpenRouter(orr, readJson(files.openrouterKey), credits, envVars));
    } catch (e) { if (e instanceof Unknown) meters.push(unknownMeter(orr, e.reason, e.detail)); else throw e; }
  } else if (!allowNetwork) meters.push(unknownMeter(orr, 'not_configured', 'no --openrouter-key file and network reads not enabled'));
  else {
    const cred = credentialState(envVars, CREDENTIAL_ENV.openrouter_key_credits);
    if (cred.state !== 'ok') meters.push(unknownMeter(orr, 'credential_' + cred.state, 'needs ' + CREDENTIAL_ENV.openrouter_key_credits.join(', ')));
    else {
      try {
        const keyBody = await getJson(fetchImpl, 'https://openrouter.ai/api/v1/key', cred.value, timeoutMs);
        let credits = null;
        try { credits = await getJson(fetchImpl, 'https://openrouter.ai/api/v1/credits', cred.value, timeoutMs); } catch { credits = null; }
        meters.push(parseOpenRouter(orr, keyBody, credits, envVars));
      } catch (e) { if (e instanceof Unknown) meters.push(unknownMeter(orr, e.reason, e.detail)); else throw e; }
    }
  }

  return buildReport(meters, now);
}

/** Assemble the normalized report, including the flat per-agent attribution list. */
export function buildReport(meters, now = new Date()) {
  const attribution = [];
  for (const m of meters) {
    if (m.status !== 'measured') { attribution.push({ agent: null, meter: m.id, status: 'unknown', reason: m.reason, value: null, unit: m.unit }); continue; }
    if (!m.byAgent.length) { attribution.push({ agent: UNATTRIBUTED, meter: m.id, status: 'measured', reason: 'no_agent_split_in_source', value: m.value, unit: m.unit }); continue; }
    for (const a of m.byAgent) {
      const value = a.value ?? a.poolPercent ?? a.sharePercent ?? null;
      attribution.push({ agent: a.agent, meter: m.id, status: value === null ? 'unknown' : 'measured', reason: value === null ? 'agent_value_missing' : null, value, unit: a.unit ?? m.unit, ...(a.sharePercent !== undefined ? { sharePercent: a.sharePercent } : {}), ...(a.requests !== undefined ? { requests: a.requests } : {}) });
    }
  }
  return {
    schema: SCHEMA,
    generatedAt: new Date(now).toISOString(),
    readOnly: true,
    zeroSpend: true,
    meters,
    attribution,
    summary: { measured: meters.filter((m) => m.status === 'measured').length, unknown: meters.filter((m) => m.status === 'unknown').length },
  };
}
