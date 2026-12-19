// Schema, coverage, PII/secret and freshness validation for the plan-limits registry (duganlabs/T14, F12).
import { readFileSync } from 'node:fs';

export const UNKNOWN = 'unknown';
export const REQUIRED_FIELDS = ['id', 'service', 'plan', 'limit', 'current_usage', 'source', 'verified_date'];
export const OPTIONAL_FIELDS = ['stop_rule', 'notes', 'stale_after_days'];
// Each required service is matched by a case-insensitive pattern against the entry's service name.
export const REQUIRED_SERVICES = [
  ['Grok Bot', /grok bot/i],
  ['Cursor / Grok Build', /cursor|grok build/i],
  ['Claude Code', /claude code/i],
  ['Nx Cloud', /nx cloud/i],
  ['GitHub Actions', /github actions/i],
  ['Cloudflare Workers', /cloudflare workers/i],
  ['Cloudflare Email Sending', /cloudflare email/i],
  ['Cloudflare Turnstile', /turnstile/i],
];
export const DEFAULT_STALE_AFTER_DAYS = 90;

const PLACEHOLDERS = new Set(['', '-', '--', 'n/a', 'na', 'tbd', 'todo', '?', 'none', 'null', 'undefined', 'pending']);
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Fail-closed scanner: emails, card-like digit runs, credential/token shapes, account ids and secret assignments.
const SENSITIVE = [
  ['email address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ['card-like number', /\b(?:\d[ -]?){12,18}\d\b/],
  ['card detail', /\b(?:card|visa|mastercard|amex)\s+(?:ending|number|no\.?|#)/i],
  ['GitHub token', /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}/],
  ['API key', /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|\bsk-[A-Za-z0-9_-]{16,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-/],
  ['bearer token', /\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/i],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['account id', /\b(?:acct|cus|sub|in|pi|ch)_[A-Za-z0-9]{8,}\b|\baccount[ _-]?id\b/i],
  ['secret assignment', /\b(?:api[_-]?key|secret|token|password|passwd|pwd)\s*[:=]\s*\S+/i],
];

export function isIsoDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function dayNumber(s) {
  return Math.floor(Date.parse(s + 'T00:00:00Z') / 86400000);
}

export function scanSensitive(text) {
  const hits = [];
  for (const [label, re] of SENSITIVE) if (re.test(text)) hits.push(label);
  return hits;
}

export function loadRegistry(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * Validate a parsed registry. Returns { ok, errors, warnings, stale }.
 * asOfDate: ISO date used for the freshness check (defaults to today, UTC).
 * maxAgeDays: overrides every entry's stale_after_days when given.
 * staleFails: when true (default) stale entries are errors; otherwise warnings.
 */
export function validateRegistry(reg, { asOfDate, maxAgeDays, staleFails = true } = {}) {
  const errors = [];
  const warnings = [];
  const stale = [];
  const asOf = asOfDate ?? new Date().toISOString().slice(0, 10);
  if (!isIsoDate(asOf)) errors.push(`as-of date "${asOf}" is not a valid YYYY-MM-DD date`);
  if (!reg || typeof reg !== 'object' || Array.isArray(reg)) {
    return { ok: false, errors: [...errors, 'registry must be a JSON object'], warnings, stale };
  }
  if (!Array.isArray(reg.entries) || reg.entries.length === 0) {
    return { ok: false, errors: [...errors, 'registry.entries must be a non-empty array'], warnings, stale };
  }
  const seen = new Set();
  reg.entries.forEach((e, i) => {
    const where = `entries[${i}]${e && typeof e.id === 'string' ? ' (' + e.id + ')' : ''}`;
    if (!e || typeof e !== 'object' || Array.isArray(e)) {
      errors.push(`${where}: entry must be an object`);
      return;
    }
    for (const k of Object.keys(e)) {
      if (!REQUIRED_FIELDS.includes(k) && !OPTIONAL_FIELDS.includes(k)) errors.push(`${where}: unknown field "${k}"`);
    }
    for (const k of REQUIRED_FIELDS) {
      if (!(k in e)) errors.push(`${where}: missing required field "${k}"`);
      else if (typeof e[k] !== 'string') errors.push(`${where}: "${k}" must be a string`);
      else if (PLACEHOLDERS.has(e[k].trim().toLowerCase()))
        errors.push(`${where}: "${k}" is empty or a placeholder; use an explicit "${UNKNOWN}" when not verified`);
    }
    if (typeof e.id === 'string' && e.id) {
      if (!ID_RE.test(e.id)) errors.push(`${where}: id must be lowercase kebab-case`);
      if (seen.has(e.id)) errors.push(`${where}: duplicate id "${e.id}"`);
      seen.add(e.id);
    }
    if (typeof e.verified_date === 'string') {
      if (!isIsoDate(e.verified_date)) errors.push(`${where}: verified_date "${e.verified_date}" is not a valid YYYY-MM-DD date`);
      else if (isIsoDate(asOf)) {
        if (dayNumber(e.verified_date) > dayNumber(asOf)) errors.push(`${where}: verified_date ${e.verified_date} is after as-of ${asOf}`);
        const limitDays = maxAgeDays ?? (typeof e.stale_after_days === 'number' ? e.stale_after_days : DEFAULT_STALE_AFTER_DAYS);
        const age = dayNumber(asOf) - dayNumber(e.verified_date);
        if (age > limitDays) {
          stale.push(e.id);
          const msg = `${where}: stale, verified ${age} days before ${asOf} (limit ${limitDays}); re-verify or update verified_date`;
          (staleFails ? errors : warnings).push(msg);
        }
      }
    }
    if ('stale_after_days' in e && !(Number.isInteger(e.stale_after_days) && e.stale_after_days > 0))
      errors.push(`${where}: stale_after_days must be a positive integer`);
    for (const k of ['stop_rule', 'notes']) {
      if (k in e && (typeof e[k] !== 'string' || PLACEHOLDERS.has(e[k].trim().toLowerCase())))
        errors.push(`${where}: "${k}" must be a non-empty string when present`);
    }
    for (const [k, v] of Object.entries(e)) {
      if (typeof v !== 'string') continue;
      for (const hit of scanSensitive(v)) errors.push(`${where}: "${k}" looks like a ${hit}; remove personal billing, PII or secret data`);
    }
  });
  for (const [name, re] of REQUIRED_SERVICES) {
    if (!reg.entries.some((e) => e && typeof e.service === 'string' && re.test(e.service)))
      errors.push(`missing required service: ${name}`);
  }
  return { ok: errors.length === 0, errors, warnings, stale };
}
