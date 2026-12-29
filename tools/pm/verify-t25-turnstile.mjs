#!/usr/bin/env node
// PM: verify greenput T25 (brief F23): live Turnstile + first real hipowerinc lead in D1. Fail closed.
// Read-only by default: it never POSTs /api/lead unless --live is given, and --live sends only a
// synthetic+ address with a deliberately invalid Turnstile token (no bypass), which must be rejected.
//   node tools/pm/verify-t25-turnstile.mjs --lead-id=<id> --created-at=<UTC ISO timestamp> --intake-receipt=<absolute private JSON path> [--live]
// No arguments stays offline. See pilot-intake.mjs for the reviewed F23 mapping.
// Select the production GreenPut store explicitly via VERIFY_GREENPUT_D1_ID.
//   D1 checks need read credentials: doppler run -p duganlabs -c repository -- node tools/pm/verify-t25-turnstile.mjs
import { createReport, pass, fail, skip, read, runTests, d1check, get } from './verify-lib.mjs';
import { checkPilotIntake } from './pilot-intake.mjs';

const SITE = 'hipowerinc.com';
const TEST_KEYS = /^[123]x0{4,}/; // Cloudflare Turnstile dummy keys
const live = process.argv.includes('--live');
const reference = process.argv.slice(2).filter(arg => arg !== '--live');
const rep = createReport('T25 (F23)');
console.log('T25 Verification: live Turnstile and first real hipowerinc lead in D1\n');

const prodKey = () => (read('services/tenant-site/wrangler.toml').split(/^\[env\./m)[0].match(/^TURNSTILE_SITE_KEY\s*=\s*"([^"]+)"/m) ?? [])[1] ?? '';

await rep.check('AC1a hipowerinc.com serves the lead form with the live (non-test) Turnstile sitekey from wrangler.toml', async () => {
  if (!live && !reference.length) return skip('no pilot reference or live form check requested');
  const key = prodKey();
  if (!key) return fail('no production TURNSTILE_SITE_KEY in services/tenant-site/wrangler.toml');
  if (TEST_KEYS.test(key)) return fail('sitekey is a Turnstile test key');
  const r = await get('https://' + SITE + '/');
  if (!r) return skip('could not reach https://' + SITE + '/');
  if (r.status !== 200) return fail('HTTP ' + r.status);
  const html = await r.text();
  if (!/id="lead"/.test(html)) return fail('no form#lead on the apex');
  const m = html.match(/data-sitekey="([^"]+)"/);
  if (!m) return fail('no Turnstile widget on the apex');
  return m[1] === key ? pass('widget sitekey matches the configured live key') : fail('widget sitekey differs from wrangler.toml');
});

await rep.check('AC1b the Worker verifies the token server-side before writing (code + unit tests)', async () => {
  const src = read('services/leads/src/index.js');
  const v = src.indexOf('verifyTurnstile(env, b.token');
  const ins = src.indexOf('INSERT INTO leads');
  if (v < 0 || ins < 0 || v > ins) return fail('token verification is not before the leads insert');
  const failBlock = src.match(/if \(!human\) \{[\s\S]*?\r?\n  \}/)?.[0] ?? '';
  if (!/return json\(\{ error: 'verify' \}, 400\)/.test(failBlock)) return fail('failed verification does not reject with 400');
  return runTests(['services/leads/test/leads.test.mjs']);
});

await rep.check('AC2 a missing or failed token is rejected and never written (apex tests, real site + dl-leads Workers, stubbed D1)', async () =>
  runTests(['libs/greenput/test/apex-signup.test.mjs']));

if (live) {
  await rep.check('AC2-live dummy-token POST with a synthetic+ address is rejected and writes nothing', async () => {
    const body = new URLSearchParams({ email: 'synthetic+verify-t25@duganlabs.com', consent: 'yes', 'cf-turnstile-response': 'synthetic-invalid-token' });
    const r = await get('https://' + SITE + '/api/lead', { method: 'POST', body, headers: { accept: 'application/json' } });
    if (!r) return skip('could not reach the endpoint');
    return r.status === 400 ? pass('HTTP 400') : fail('expected 400, got ' + r.status);
  });
}

const intake = await checkPilotIntake(reference);
await rep.check('AC3 and AC4 the verified, consented request and both Turnstile columns match', async () => {
  if (intake.lead.status !== 'PASS') return intake.lead;
  return d1check('PRAGMA table_info(leads)', (rows) => {
    const cols = rows.map((c) => c.name);
    return cols.includes('turnstile') && cols.includes('turnstile_verified_at')
      ? pass('result and verification time columns present')
      : fail('missing Turnstile result or verification time column');
  });
});

await rep.check('AC5 Turnstile secrets are declared in the Doppler-synced manifest and no secret literal is committed', async () => {
  const man = read('tools/secrets/manifest.json');
  if (!man.includes('TURNSTILE_SECRETS') && !man.includes('TURNSTILE_SECRET_KEY')) return fail('Turnstile secret names missing from tools/secrets/manifest.json');
  for (const f of ['services/leads/wrangler.toml', 'services/tenant-site/wrangler.toml']) if (/^\s*TURNSTILE_SECRET/m.test(read(f))) return fail('secret set in ' + f);
  return pass('secret names only');
});

await rep.check('AC6 the reviewed first-party source and exact published service match the intake and quote',
  () => intake.service);

process.exit(rep.finish());
