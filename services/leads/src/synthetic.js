// Synthetic signups (the Dec 14 end-to-end proof, tools/synthetic) use the reserved local part "synthetic+", e.g.
// synthetic+e2e-<time>@duganlabs.com. leads has no synthetic column, so the address is the marker. A synthetic lead is
// stored and consented like any other, but it is never routed to a contractor, never gets a booking and is never billed:
// the guards are in index.js (storeLead), routing.js (routeLead) and billing.js (recordFee).
export const isSyntheticEmail = (email) => /^synthetic\+/i.test(String(email ?? '').trim());
