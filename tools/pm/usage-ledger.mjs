#!/usr/bin/env node
// PM: model-usage ledger (greenput T29, brief F27). Records which model ran each agent run for an epic, so the
// share of runs on the default model (gemma4) can be measured. Append-only JSONL, PII- and secret-free, fail closed:
// an entry with a raw email, phone number, credential, free-text field (prompt, response, body, ...) or any field
// outside the allow-list is rejected and nothing is written. The default ledger path ends in .local (gitignored).
//
//   node tools/pm/usage-ledger.mjs record --epic E13 --card T29 --agent sem --run-id r1 [--model gemma4]
//        [--input-tokens N] [--output-tokens N] [--cost-usd X] [--non-default-reason "..."] [--file PATH]
//   node tools/pm/usage-ledger.mjs summary [--file PATH] [--json]
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Default model for agent work (AGENTS.md: "Default to gemma4:12b locally on Tower Ollama"). */
export const DEFAULT_MODEL = 'gemma4';
/** Local, never-committed ledger (matches .gitignore *.local). Override with --file or USAGE_LEDGER_FILE. */
export const DEFAULT_LEDGER_PATH = path.join(HERE, 'usage-ledger.jsonl.local');

export const LEDGER_FIELDS = Object.freeze(['ts', 'epic', 'card', 'agent', 'model', 'inputTokens', 'outputTokens', 'costUsd', 'runId', 'nonDefaultReason']);
export const REQUIRED_FIELDS = Object.freeze(['epic', 'card', 'agent', 'runId']);
/** Free-text or contact fields that must never reach the ledger. */
export const FORBIDDEN_FIELDS = Object.freeze(['prompt', 'response', 'body', 'email', 'phone', 'name', 'secret', 'token', 'password', 'messages', 'content', 'text', 'output', 'input', 'apiKey', 'api_key', 'authorization']);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,79}$/;
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,119}$/;
const REASON_RE = /^[A-Za-z0-9][A-Za-z0-9 ._:/+(),'-]{0,199}$/;

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RES = [
  /\+\d[\d\s().-]{7,}\d/,                  // +1 202 555 0143, +442071234567
  /\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/, // (202) 555-0143, 202-555-0143, 202.555.0143
  /\b\d{10,11}\b/,                          // 2025550143
];
const SECRET_RES = [
  /\bsk-[A-Za-z0-9_-]{6,}/, /\bsk_(live|test)_/, /\brk_(live|test)_/, /\bwhsec_/,
  /\bgh[pousr]_[A-Za-z0-9]{10,}/, /\bgithub_pat_/,
  /\bxox[abprs]-/, /\bAKIA[0-9A-Z]{12,}/, /\bASIA[0-9A-Z]{12,}/,
  /\bBearer\s+\S+/i, /\bdp\.(st|pt|ct|sa|said)\./, /\bdp\.[a-z]{2}\./,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // PEM keys, JWTs
  /\b(api[_-]?key|password|passwd|secret|token)\s*[:=]\s*\S+/i,
];

export class UsageLedgerError extends Error {
  constructor(code, detail = '') {
    super('usage-ledger rejected entry: ' + code + (detail ? ' (' + detail + ')' : ''));
    this.name = 'UsageLedgerError';
    this.code = code;
  }
}

/** True for gemma4 and its tags (gemma4:12b, ollama/gemma4:12b). */
export function isDefaultModel(model) {
  return typeof model === 'string' && /(^|\/)gemma4(:[A-Za-z0-9._-]+)?$/i.test(model.trim());
}

/** Classify a string: 'email' | 'phone' | 'secret' | null. */
export function sensitiveKind(value) {
  const s = String(value ?? '');
  if (SECRET_RES.some((re) => re.test(s))) return 'secret';
  if (EMAIL_RE.test(s)) return 'email';
  if (PHONE_RES.some((re) => re.test(s))) return 'phone';
  return null;
}

function scanValue(key, v, depth = 0) {
  if (v == null) return;
  if (depth > 3) throw new UsageLedgerError('nested-value', key);
  if (typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_FIELDS.some((f) => f.toLowerCase() === k.toLowerCase())) throw new UsageLedgerError('forbidden-field', key + '.' + k);
      scanValue(key, x, depth + 1);
    }
    return;
  }
  const kind = sensitiveKind(v);
  if (kind) throw new UsageLedgerError(kind + '-not-allowed', key); // never echo the value itself
}

/**
 * Validate and normalise one entry. Throws UsageLedgerError (fail closed) on anything unexpected.
 * Model defaults to gemma4; a non-gemma4 model needs nonDefaultReason (the brief must justify a higher tier).
 */
export function normalizeUsageEntry(entry, now = new Date()) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new UsageLedgerError('not-an-object');
  for (const k of Object.keys(entry)) {
    if (FORBIDDEN_FIELDS.some((f) => f.toLowerCase() === k.toLowerCase())) throw new UsageLedgerError('forbidden-field', k);
    if (!LEDGER_FIELDS.includes(k)) throw new UsageLedgerError('unexpected-field', k);
  }
  for (const [k, v] of Object.entries(entry)) scanValue(k, v);
  for (const k of REQUIRED_FIELDS) {
    if (typeof entry[k] !== 'string' || !ID_RE.test(entry[k])) throw new UsageLedgerError('invalid-' + k);
  }
  const ts = entry.ts ?? now.toISOString();
  if (typeof ts !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(ts) || Number.isNaN(Date.parse(ts))) throw new UsageLedgerError('invalid-ts');
  const model = entry.model == null || entry.model === '' ? DEFAULT_MODEL : entry.model;
  if (typeof model !== 'string' || !MODEL_RE.test(model)) throw new UsageLedgerError('invalid-model');
  const tokens = (k) => {
    const v = entry[k] ?? 0;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new UsageLedgerError('invalid-' + k);
    return v;
  };
  const costUsd = entry.costUsd ?? 0;
  if (typeof costUsd !== 'number' || !Number.isFinite(costUsd) || costUsd < 0) throw new UsageLedgerError('invalid-costUsd');
  const out = {
    ts: new Date(ts).toISOString(),
    epic: entry.epic, card: entry.card, agent: entry.agent, model,
    inputTokens: tokens('inputTokens'), outputTokens: tokens('outputTokens'), costUsd, runId: entry.runId,
  };
  if (!isDefaultModel(model)) {
    const r = entry.nonDefaultReason;
    if (typeof r !== 'string' || !REASON_RE.test(r.trim())) throw new UsageLedgerError('non-default-model-needs-reason', model);
    out.nonDefaultReason = r.trim();
  } else if (entry.nonDefaultReason != null && entry.nonDefaultReason !== '') {
    if (typeof entry.nonDefaultReason !== 'string' || !REASON_RE.test(entry.nonDefaultReason.trim())) throw new UsageLedgerError('invalid-nonDefaultReason');
    out.nonDefaultReason = entry.nonDefaultReason.trim();
  }
  return out;
}

export function resolveLedgerPath(file) {
  return path.resolve(file || process.env.USAGE_LEDGER_FILE || DEFAULT_LEDGER_PATH);
}

/** Validate, then append one JSON line. Nothing is written when validation throws. */
export function recordUsage(entry, { file } = {}) {
  const rec = normalizeUsageEntry(entry);
  const p = resolveLedgerPath(file);
  mkdirSync(path.dirname(p), { recursive: true });
  appendFileSync(p, JSON.stringify(rec) + '\n', { encoding: 'utf8', mode: 0o600 });
  return rec;
}

/** Read the ledger. A malformed or unsafe line fails closed (throws) rather than being silently skipped. */
export function readUsageLedger(file) {
  const p = resolveLedgerPath(file);
  if (!existsSync(p)) return [];
  const lines = readFileSync(p, 'utf8').split('\n');
  const out = [];
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    let obj;
    try { obj = JSON.parse(line); } catch { throw new UsageLedgerError('malformed-line', 'line ' + (i + 1)); }
    out.push(normalizeUsageEntry(obj));
  });
  return out;
}

const bucket = () => ({ runs: 0, gemma4Runs: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 });
function add(b, e) {
  b.runs++;
  if (isDefaultModel(e.model)) b.gemma4Runs++;
  b.inputTokens += e.inputTokens;
  b.outputTokens += e.outputTokens;
  b.costUsd = Math.round((b.costUsd + e.costUsd) * 1e6) / 1e6;
}
const withShare = (b) => ({ ...b, gemma4Share: b.runs ? Math.round((b.gemma4Runs / b.runs) * 1e4) / 1e4 : 0 });

/** Totals, gemma4 share, tokens and cost, overall and per epic / per model / per epic+model. */
export function summarizeUsageLedger(entries) {
  const total = bucket();
  const byEpic = {}, byModel = {}, byEpicModel = {};
  for (const raw of entries ?? []) {
    const e = normalizeUsageEntry(raw);
    add(total, e);
    add((byEpic[e.epic] ??= bucket()), e);
    add((byModel[e.model] ??= bucket()), e);
    add(((byEpicModel[e.epic] ??= {})[e.model] ??= bucket()), e);
  }
  const mapShares = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, withShare(v)]));
  return {
    ...withShare(total),
    byEpic: mapShares(byEpic),
    byModel: mapShares(byModel),
    byEpicModel: Object.fromEntries(Object.entries(byEpicModel).map(([k, v]) => [k, mapShares(v)])),
  };
}

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      o[k] = v !== undefined ? v : (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true);
    } else o._.push(a);
  }
  return o;
}
const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function main(argv) {
  const a = parseArgs(argv);
  const cmd = a._[0];
  const file = typeof a.file === 'string' ? a.file : undefined;
  try {
    if (cmd === 'record') {
      const entry = {};
      for (const [k, v] of Object.entries(a)) {
        if (k === '_' || k === 'file') continue;
        const key = camel(k);
        entry[key] = ['inputTokens', 'outputTokens', 'costUsd'].includes(key) ? Number(v) : v;
      }
      const rec = recordUsage(entry, { file });
      console.log('recorded ' + rec.runId + ' model=' + rec.model + ' -> ' + resolveLedgerPath(file));
      return 0;
    }
    if (cmd === 'summary' || cmd === 'summarize') {
      const s = summarizeUsageLedger(readUsageLedger(file));
      if (a.json) console.log(JSON.stringify(s, null, 2));
      else {
        console.log('runs=' + s.runs + ' gemma4Share=' + s.gemma4Share + ' tokens=' + (s.inputTokens + s.outputTokens) + ' costUsd=' + s.costUsd);
        for (const [epic, b] of Object.entries(s.byEpic)) console.log('  epic ' + epic + ': runs=' + b.runs + ' gemma4Share=' + b.gemma4Share + ' costUsd=' + b.costUsd);
        for (const [m, b] of Object.entries(s.byModel)) console.log('  model ' + m + ': runs=' + b.runs + ' tokens=' + (b.inputTokens + b.outputTokens) + ' costUsd=' + b.costUsd);
      }
      return 0;
    }
    console.error('usage: usage-ledger.mjs record|summary [--file PATH] ...');
    return 2;
  } catch (e) {
    console.error(e instanceof UsageLedgerError ? e.message : 'usage-ledger error: ' + String(e?.message ?? e));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
