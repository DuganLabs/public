// T22 (greenput F20): PII-free send log. Send and error logs carry counts, status and error codes only: never a recipient
// address, subject, body, confirmation or unsubscribe token, or the postal address. Every field is checked against a fixed
// shape, so free text (which could carry any of those) is dropped rather than logged.

const EVENTS = new Set(['mail-send', 'mail-test']);
const STATUSES = new Set(['sent', 'failed', 'suppressed', 'skipped']);
// Code-shaped only: our own kebab-case reasons, optionally 'mailer: '-prefixed, or provider codes like E_RATE_LIMIT_EXCEEDED.
// Tokens (which carry dots) and addresses never match.
const CODE = /^(?:mailer: )?(?:E_[A-Z0-9_]{1,48}|[a-z][a-z0-9-]{0,39})$/;
const TEMPLATE = /^[a-z0-9-]{1,40}$/;

/** Reduce any mailer error (string or Error) to a short code, or 'send-failed' when it is not code-shaped. */
export function mailErrorCode(err) {
  const raw = typeof err === 'string' ? err : typeof err?.code === 'string' ? err.code : typeof err?.error === 'string' ? err.error : '';
  const v = raw.trim();
  if (!CODE.test(v) || v.includes('@')) return 'send-failed';
  return v;
}

/** Build the safe log record; unknown or free-text fields are dropped. */
export function mailLogRecord({ event = 'mail-send', status, code, count, template } = {}) {
  const rec = { event: EVENTS.has(event) ? event : 'mail-send', status: STATUSES.has(status) ? status : 'failed' };
  if (code !== undefined && code !== null && code !== '') rec.code = mailErrorCode(code);
  if (Number.isInteger(count) && count >= 0) rec.count = count;
  if (typeof template === 'string' && TEMPLATE.test(template)) rec.template = template;
  return rec;
}

/** Log one safe record. sink defaults to console (error stream for failures). */
export function logMailEvent(fields, sink) {
  const rec = mailLogRecord(fields);
  const line = JSON.stringify(rec);
  if (typeof sink === 'function') sink(line);
  else if (rec.status === 'failed') console.error(line);
  else console.log(line);
  return rec;
}
