// Dogfood acceptance gate (duganlabs T27, brief F25). Pure: feed it per-domain counters, get a verdict and the reasons.
// A flow type is offered to customers only after GATE.minDays on at least GATE.minDomains DuganLabs domains with a bounce
// rate below GATE.maxBounceRate, a complaint rate below GATE.maxComplaintRate, no unsubscribe failures and no Sev-1 incident.
export const GATE = Object.freeze({ minDays: 30, minDomains: 3, maxBounceRate: 0.02, maxComplaintRate: 0.001 });

const DAY = 86400000;
const num = (v, k, d) => {
  if (!Number.isFinite(v) || v < 0) throw new TypeError('gate: ' + d + '.' + k + ' must be a number >= 0');
  return v;
};

/**
 * domains: [{ domain, firstSendAt (ISO), sent, hardBounces, complaints, unsubscribeFailures, sev1Incidents }].
 * Returns { pass, qualifying: [domain], domains: [{ domain, days, bounceRate, complaintRate, ok, reasons }] }.
 */
export function evaluateGate(domains, now = Date.now(), gate = GATE) {
  if (!Array.isArray(domains)) throw new TypeError('gate: domains must be an array');
  const out = domains.map((r) => {
    const d = typeof r?.domain === 'string' && r.domain ? r.domain : null;
    if (!d) throw new TypeError('gate: every row needs a domain');
    const t = Date.parse(r.firstSendAt);
    const sent = num(r.sent, 'sent', d), hb = num(r.hardBounces, 'hardBounces', d), cp = num(r.complaints, 'complaints', d);
    const uf = num(r.unsubscribeFailures, 'unsubscribeFailures', d), s1 = num(r.sev1Incidents, 'sev1Incidents', d);
    const days = Number.isNaN(t) ? 0 : Math.max(0, Math.floor((now - t) / DAY));
    const bounceRate = sent > 0 ? hb / sent : null;
    const complaintRate = sent > 0 ? cp / sent : null;
    const reasons = [];
    if (Number.isNaN(t) || sent === 0) reasons.push('no sends yet');
    else if (days < gate.minDays) reasons.push('only ' + days + ' of ' + gate.minDays + ' days');
    if (bounceRate !== null && !(bounceRate < gate.maxBounceRate)) reasons.push('bounce rate at or above ' + gate.maxBounceRate * 100 + '%');
    if (complaintRate !== null && !(complaintRate < gate.maxComplaintRate)) reasons.push('complaint rate at or above ' + gate.maxComplaintRate * 100 + '%');
    if (uf > 0) reasons.push('unsubscribe failures');
    if (s1 > 0) reasons.push('Sev-1 incident');
    return { domain: d, days, bounceRate, complaintRate, ok: reasons.length === 0, reasons };
  });
  const qualifying = out.filter((x) => x.ok).map((x) => x.domain);
  return { pass: qualifying.length >= gate.minDomains, qualifying, domains: out };
}
