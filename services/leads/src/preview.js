// Pure invoice preview over usage_ledger rows (no Stripe, no I/O). Used by scripts/invoice-preview.mjs.
export function previewLines(rows) {
  const by = new Map();
  for (const r of rows) {
    const key = `${r.kind}|${r.unit_amount_cents}`;
    const cur = by.get(key) ?? { kind: r.kind, description: r.kind === 'lead_fee' ? 'Lead fee' : r.kind === 'lead_fee_reversal' ? 'Lead fee reversal' : (r.description || r.kind), unit_amount_cents: r.unit_amount_cents, qty: 0 };
    cur.qty += r.qty;
    by.set(key, cur);
  }
  const lines = [...by.values()].map((l) => ({ ...l, amount_cents: l.qty * l.unit_amount_cents })).sort((a, b) => a.kind.localeCompare(b.kind));
  return { lines, total_cents: lines.reduce((s, l) => s + l.amount_cents, 0) };
}

const usd = (c) => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toFixed(2)}`;
export function renderPreview(tenant, period, { lines, total_cents }, pending) {
  const out = [`Invoice preview: ${tenant}, ${period} (UTC). Read-only; nothing is sent to Stripe.`];
  if (!lines.length) out.push('  (no ledger rows)');
  for (const l of lines) out.push(`  ${String(l.qty).padStart(3)} x ${usd(l.unit_amount_cents).padStart(7)}  ${l.description.padEnd(34)} ${usd(l.amount_cents).padStart(9)}`);
  out.push(`  ${'TOTAL'.padEnd(55)} ${usd(total_cents).padStart(9)}`);
  if (pending != null) out.push(`  ${pending} ledger row(s) not yet pushed to Stripe.`);
  return out.join('\n');
}
