#!/usr/bin/env node
// One-off: fill the pilot operator's contact details and activate routing. Values come from
// env (run it under `doppler run`), are sent as bound parameters and are never printed.
//   PILOT_NOTIFY_EMAIL, PILOT_NOTIFY_PHONE (E.164, +1XXXXXXXXXX), CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
//   usage: node services/leads/scripts/set-contractor.mjs [--staging] [--tenant hipowerinc] [--name "Pilot operator"]
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const staging = process.argv.includes('--staging');
const tenant = arg('--tenant', 'hipowerinc');
const name = arg('--name', null);
const { PILOT_NOTIFY_EMAIL: email, PILOT_NOTIFY_PHONE: phone, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
if (!email || !phone || !token || !account) { console.error('missing env: PILOT_NOTIFY_EMAIL, PILOT_NOTIFY_PHONE, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID'); process.exit(2); }
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\+1[2-9]\d{9}$/.test(phone)) { console.error('PILOT_NOTIFY_EMAIL or PILOT_NOTIFY_PHONE is malformed'); process.exit(2); }
const db = staging ? '5e540ab4-2957-4974-bf54-040af4d9a461' : '18f13f55-ba7d-4323-ac39-0b67e5703d79';
const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${db}/query`, {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify({
    sql: `UPDATE contractors SET notify_email = ?, notify_phone = ?, name = COALESCE(?, name), active = 1
          WHERE tenant_id = (SELECT id FROM tenants WHERE slug = ?) AND id = (SELECT MIN(id) FROM contractors WHERE tenant_id = (SELECT id FROM tenants WHERE slug = ?))`,
    params: [email, phone, name, tenant, tenant],
  }),
});
const j = await r.json().catch(() => ({}));
if (!r.ok || !j.success) { console.error('D1 update failed', r.status, JSON.stringify(j.errors ?? [])); process.exit(1); }
console.log(`contractor for ${tenant} updated and activated (${staging ? 'staging' : 'production'}); rows changed: ${j.result?.[0]?.meta?.changes ?? '?'}`);
