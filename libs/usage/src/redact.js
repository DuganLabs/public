// duganlabs T18 / brief F16: redaction for usage reports. Reports carry numbers, agent names and
// machine-readable reasons only; anything that looks like a credential, token or email is replaced.

const SECRET_PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[redacted]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]'],
  [/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]'],
  [/\b(?:gh[pousr]|github_pat)_[A-Za-z0-9_]{8,}/g, '[redacted]'],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[redacted]'],
  [/\bxox[abprs]-[A-Za-z0-9-]+/g, '[redacted]'],
  [/\bdp\.(?:st|pt|ct|sa|scim|audit)\.[A-Za-z0-9._-]+/g, '[redacted]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, '[redacted]'],
  // long opaque hex or base64-ish runs (keys, hashes, tokens)
  [/\b[0-9a-fA-F]{32,}\b/g, '[redacted]'],
  [/\b[A-Za-z0-9+/_-]{40,}={0,2}\b/g, '[redacted]'],
];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Environment variable names whose values are treated as secret if they appear in output. */
export const SECRET_ENV_RE = /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;

/** Replace credential values from envVars, token-like strings and email addresses with [redacted]. */
export function redact(text, envVars = {}) {
  let s = String(text ?? '');
  const values = Object.entries(envVars ?? {})
    .filter(([k, v]) => SECRET_ENV_RE.test(k) && typeof v === 'string' && v.trim().length >= 4)
    .map(([, v]) => v.trim())
    .sort((a, b) => b.length - a.length);
  for (const v of values) s = s.split(v).join('[redacted]');
  for (const [re, rep] of SECRET_PATTERNS) s = s.replace(re, rep);
  return s.replace(EMAIL, '[redacted-email]');
}

/** True when the text still contains something redact() would remove. */
export function hasSensitive(text, envVars = {}) {
  const s = String(text ?? '');
  return redact(s, envVars) !== s;
}

/** Deep-redact every string in a JSON-like value. */
export function redactDeep(value, envVars = {}) {
  if (typeof value === 'string') return redact(value, envVars);
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, envVars));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v, envVars);
    return out;
  }
  return value;
}
