#!/usr/bin/env node
// Read-only invoice preview from usage_ledger: prints the lines and the total. Runs one SELECT through the
// Cloudflare D1 query API; it never talks to Stripe and writes nothing.
//   env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID (e.g. under `doppler run`)
//   usage: node services/leads/scripts/invoice-preview.mjs --tenant hipowerinc [--period YYYY-MM] [--staging]
import { previewLines, renderPreview } from '../src/preview.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const tenant = arg('--tenant');
const period = arg('--period', new Date().toISOString().slice(0, 7));
const staging = process.argv.includes('--staging');
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
if (!tenant || !token || !account) { console.error('missing env or args: --tenant, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID'); process.exit(2); }
if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) { console.error('--period must be YYYY-MM'); process.exit(2); }
const db = staging ? '5e540ab4-2957-4974-bf54-040af4d9a461' : '18f13f55-ba7d-4323-ac39-0b67e5703d79';
const query = async (sql, params) => {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${db}/query`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ sql, params }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) { console.error('D1 query failed', r.status); process.exit(1); }
  return j.result?.[0]?.results ?? [];
};
const rows = await query(
  `SELECT l.kind, l.qty, l.unit_amount_cents, l.description, l.stripe_item_id FROM usage_ledger l JOIN tenants t ON t.id = l.tenant_id
   WHERE t.slug = ? AND substr(l.at, 1, 7) = ? ORDER BY l.id`, [tenant, period]);
console.log(renderPreview(tenant, period, previewLines(rows), rows.filter((r) => !r.stripe_item_id).length));
