// Dogfooding scorecard maths (duganlabs T27, brief F25). Pure and PII-free: rows carry counters and latencies only.
// Rates are null (shown as "no data") until there is something to divide by, never 0 by default.
const ALLOWED = new Set(['domain', 'sent', 'pending', 'confirmed', 'unsubscribed', 'suppressed', 'hardBounces', 'softBounces', 'complaints', 'flowErrors', 'intakeMs', 'unsubscribeMs', 'migrated', 'firstSendAt', 'unsubscribeFailures']);

export function percentile(values, p) {
  if (!Array.isArray(values) || values.some((v) => !Number.isFinite(v) || v < 0)) throw new TypeError('percentile: numbers >= 0 only');
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

const rate = (n, d) => (d > 0 ? n / d : null);
const count = (v, k, d) => {
  if (v === undefined) return 0;
  if (!Number.isInteger(v) || v < 0) throw new TypeError('scorecard: ' + d + '.' + k + ' must be an integer >= 0');
  return v;
};

/** rows: one per domain. Returns { domains: [...], totals, migratedDomains }. Unknown keys (an email, a name) are rejected. */
export function buildScorecard(rows) {
  if (!Array.isArray(rows)) throw new TypeError('scorecard: rows must be an array');
  const domains = rows.map((r) => {
    for (const k of Object.keys(r ?? {})) if (!ALLOWED.has(k)) throw new TypeError('scorecard: unexpected field ' + k + ' (counters only, no personal data)');
    if (typeof r.domain !== 'string' || !r.domain) throw new TypeError('scorecard: every row needs a domain');
    const d = r.domain;
    const c = Object.fromEntries(['sent', 'pending', 'confirmed', 'unsubscribed', 'suppressed', 'hardBounces', 'softBounces', 'complaints', 'flowErrors'].map((k) => [k, count(r[k], k, d)]));
    return {
      domain: d,
      migrated: r.migrated === true,
      ...c,
      confirmationRate: rate(c.confirmed, c.confirmed + c.pending),
      bounceRate: rate(c.hardBounces, c.sent),
      complaintRate: rate(c.complaints, c.sent),
      p95IntakeMs: percentile(r.intakeMs ?? [], 95),
      p95UnsubscribeMs: percentile(r.unsubscribeMs ?? [], 95),
    };
  });
  const sum = (k) => domains.reduce((a, d) => a + d[k], 0);
  const sent = sum('sent'), confirmed = sum('confirmed'), pending = sum('pending');
  return {
    domains,
    totals: { sent, confirmed, pending, confirmationRate: rate(confirmed, confirmed + pending), bounceRate: rate(sum('hardBounces'), sent), complaintRate: rate(sum('complaints'), sent), flowErrors: sum('flowErrors') },
    migratedDomains: domains.filter((d) => d.migrated).length,
  };
}
