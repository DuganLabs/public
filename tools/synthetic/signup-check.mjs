#!/usr/bin/env node
// Synthetic signup check for every public DuganLabs lead form (no Turnstile bypass).
//
//   node tools/synthetic/signup-check.mjs --list            # JSON list of domains with a form
//   node tools/synthetic/signup-check.mjs --site <domain>   # live form + CSP + POST path
//   node tools/synthetic/signup-check.mjs --config          # dl-leads secrets + Turnstile keys
//
// --site: GET https://<domain>/ must serve form#lead (action /api/lead) with the sitekey from
// the app's wrangler.toml, and a CSP that lets Turnstile load (script-src + frame-src
// https://challenges.cloudflare.com). A POST with a dummy token must come back
// 400 {"error":"verify"}: that proves site Worker -> LEADS binding -> dl-leads -> siteverify
// all answered. A 404/5xx/"server" means the path is broken. No row is ever written.
//
// --config: dl-leads must have the TURNSTILE_SECRETS and IP_SALT secret names (Cloudflare
// API, names only), and DL_LEADS_TURNSTILE_SECRETS (Doppler duganlabs/repository -> GitHub)
// must hold a secret for every live sitekey that siteverify accepts as a real secret
// (a dummy token gets invalid-input-response, not invalid-input-secret). Values are
// never printed. Exit code 1 on any failure.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONSENT_VERSION } from '../../libs/coming-soon/src/content.js';

const ROOT = new URL('../../', import.meta.url).pathname;
const TS = 'https://challenges.cloudflare.com';
const failures = [];
const fail = (msg) => { failures.push(msg); console.log(`::error::${msg}`); };
const ok = (msg) => console.log(`ok  ${msg}`);

export function sites() {
  const out = [];
  for (const app of readdirSync(join(ROOT, 'apps'))) {
    const cPath = join(ROOT, 'apps', app, 'content.json');
    const wPath = join(ROOT, 'apps', app, 'wrangler.toml');
    if (!existsSync(cPath) || !existsSync(wPath)) continue;
    const c = JSON.parse(readFileSync(cPath, 'utf8'));
    if (!c.domain || c.form === false) continue;
    const w = readFileSync(wPath, 'utf8');
    // Top-level (production) var only: stop at the first [env.*] table.
    const top = w.split(/^\[env\./m)[0];
    const sitekey = top.match(/^TURNSTILE_SITE_KEY\s*=\s*"([^"]+)"/m)?.[1] ?? null;
    out.push({ app, domain: c.domain, source: c.source ?? app, sitekey, leadForm: c.leadForm ?? null });
  }
  return out.sort((a, b) => a.domain.localeCompare(b.domain));
}

// Required lead-form fields come from the site's own apps/<app>/content.json (leadForm.fields),
// the same config the site Worker validates against before it checks Turnstile. Placeholder
// values pass that validation so a dummy token reaches siteverify and is rejected there
// (400 {"error":"verify"}); nothing is ever stored. SMS consent is never sent.
const PLACEHOLDER = { name: 'Synthetic Test', phone: '2025550143', zip: '90210' };
export function syntheticPayload(s) {
  const fd = new FormData();
  fd.set('email', `synthetic+${s.source}@duganlabs.com`);
  fd.set('consent', 'yes');
  fd.set('consent_version', CONSENT_VERSION);
  const lf = s.leadForm;
  for (const f of lf?.fields ?? []) {
    if (f === 'service') { if (lf.services?.length) fd.set('service', lf.services[0]); }
    else if (PLACEHOLDER[f]) fd.set(f, PLACEHOLDER[f]);
  }
  fd.set('cf-turnstile-response', 'synthetic-invalid-token');
  return fd;
}

const isEdgeChallenge = (r, body) => r.headers.get('cf-mitigated') === 'challenge' || /<title>Just a moment|cf-chl-|Attention Required! \| Cloudflare/i.test(body);

async function checkSite(domain) {
  const s = sites().find((x) => x.domain === domain);
  if (!s) { fail(`${domain}: not a form site in apps/*/content.json`); return; }
  const url = `https://${domain}/`;
  const ua = 'DuganLabs-signup-synthetic/1 (+https://github.com/DuganLabs/public)';
  let r;
  try { r = await fetch(url, { headers: { 'user-agent': ua } }); } catch (e) { fail(`${domain}: GET / failed (${e.message})`); return; }
  const html = await r.text();
  if (r.status !== 200) {
    // Cloudflare answers GitHub's datacenter IPs with a managed challenge on some zones
    // (security level Medium). That says nothing about the site, so say so loudly (warning
    // annotation) instead of a false red. Any other non-200 is a real failure.
    if (isEdgeChallenge(r, html)) { console.log(`::warning::${domain}: Cloudflare challenged this runner (HTTP ${r.status}, cf-mitigated=${r.headers.get('cf-mitigated')}); form checks skipped. Real-browser coverage: see docs/org/SIGNUP-MONITORING.md`); return; }
    fail(`${domain}: GET / returned ${r.status} (server=${r.headers.get('server')}, cf-ray=${r.headers.get('cf-ray')}, cf-mitigated=${r.headers.get('cf-mitigated')}, body=${html.slice(0, 120).replace(/\s+/g, ' ')})`); return;
  }
  const form = html.match(/<form[^>]*\bid="lead"[^>]*>/)?.[0];
  if (!form) fail(`${domain}: no <form id="lead"> on the page`);
  else {
    const action = form.match(/\baction="([^"]*)"/)?.[1];
    const key = form.match(/\bdata-sitekey="([^"]*)"/)?.[1];
    if (action !== '/api/lead') fail(`${domain}: form action is ${action ?? 'missing'}, expected /api/lead`); else ok(`${domain}: form#lead -> /api/lead`);
    if (!key) fail(`${domain}: form has no data-sitekey (TURNSTILE_SITE_KEY unset)`);
    else if (s.sitekey && key !== s.sitekey) fail(`${domain}: page sitekey ${key} != apps/${s.app}/wrangler.toml ${s.sitekey}`);
    else ok(`${domain}: sitekey ${key}`);
  }
  const csp = r.headers.get('content-security-policy') ?? '';
  const dir = (name) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';
  for (const d of ['script-src', 'frame-src']) {
    const v = dir(d) || dir('default-src'); // a missing directive falls back to default-src
    if (v && !v.includes(TS) && !/\s\*(\s|$)/.test(v)) fail(`${domain}: CSP ${d} blocks ${TS} (${v})`);
    else ok(`${domain}: CSP ${d} allows Turnstile`);
  }
  const fd = syntheticPayload(s);

  let p;
  try { p = await fetch(`https://${domain}/api/lead`, { method: 'POST', body: fd, headers: { accept: 'application/json', 'user-agent': ua } }); } catch (e) { fail(`${domain}: POST /api/lead failed (${e.message})`); return; }
  const pText = await p.text();
  if (p.status === 403 && isEdgeChallenge(p, pText)) { console.log(`::warning::${domain}: Cloudflare challenged the POST from this runner; Worker path not exercised`); return; }
  const body = (() => { try { return JSON.parse(pText); } catch { return null; } })();
  if (p.status === 400 && body?.error === 'verify') ok(`${domain}: POST /api/lead -> 400 verify (Worker, LEADS binding, dl-leads and siteverify all answered)`);
  else fail(`${domain}: POST /api/lead with a dummy token returned ${p.status} ${JSON.stringify(body)?.slice(0, 200)}; expected 400 {"error":"verify"}`);
}

async function cf(path) {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, { headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}

async function checkConfig() {
  const { CLOUDFLARE_API_TOKEN: tok, CLOUDFLARE_ACCOUNT_ID: acct, DL_LEADS_TURNSTILE_SECRETS: map } = process.env;
  const live = [...new Set(sites().map((s) => s.sitekey).filter(Boolean))];
  if (!tok || !acct) fail('config: CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID missing from the runner');
  else {
    const { status, j } = await cf(`/accounts/${acct}/workers/scripts/dl-leads/secrets`);
    if (status !== 200) fail(`config: reading dl-leads secret names returned ${status}`);
    else {
      const names = new Set((j.result ?? []).map((x) => x.name));
      for (const n of ['TURNSTILE_SECRETS', 'IP_SALT']) names.has(n) ? ok(`config: dl-leads has secret ${n}`) : fail(`config: dl-leads is missing secret ${n} (set it in Doppler duganlabs, then deploy)`);
    }
    const w = await cf(`/accounts/${acct}/challenges/widgets?per_page=50`);
    if (w.status === 200) {
      const widgets = new Map((w.j.result ?? []).map((x) => [x.sitekey, x.domains ?? []]));
      for (const s of sites()) {
        const doms = widgets.get(s.sitekey);
        if (!doms) fail(`config: sitekey ${s.sitekey} (${s.domain}) is not a Turnstile widget in this account`);
        else if (!doms.some((d) => s.domain === d || s.domain.endsWith(`.${d}`))) fail(`config: Turnstile widget ${s.sitekey} does not list ${s.domain}`);
        else ok(`config: widget ${s.sitekey} lists ${s.domain}`);
      }
    } else console.log(`::warning::config: Turnstile widgets not readable with this token (${w.status}); hostname check skipped`);
  }
  if (!map) { fail('config: DL_LEADS_TURNSTILE_SECRETS missing from the runner (Doppler duganlabs/repository sync)'); return; }
  let m;
  try { m = JSON.parse(map); } catch { fail('config: DL_LEADS_TURNSTILE_SECRETS is not valid JSON'); return; }
  // Never print or echo secret values (not even as ::add-mask::, which shows outside Actions).
  for (const key of live) {
    const secret = m[key];
    if (typeof secret !== 'string' || !secret) { fail(`config: DL_LEADS_TURNSTILE_SECRETS has no secret for live sitekey ${key}`); continue; }
    const body = new FormData();
    body.set('secret', secret);
    body.set('response', 'synthetic-invalid-token');
    const r = await fetch(`${TS}/turnstile/v0/siteverify`, { method: 'POST', body });
    const j = await r.json().catch(() => ({}));
    const codes = j['error-codes'] ?? [];
    if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) fail(`config: the Turnstile secret for ${key} is rejected by siteverify (${codes.join(',')}); fix it in Doppler duganlabs`);
    else if (codes.includes('invalid-input-response')) ok(`config: Turnstile secret for ${key} is valid`);
    else fail(`config: unexpected siteverify answer for ${key}: ${codes.join(',') || r.status}`);
  }
}

const [mode, arg] = process.argv.slice(2);
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (mode === '--list') console.log(JSON.stringify(sites().map((s) => s.domain)));
  else if (mode === '--site' && arg) await checkSite(arg);
  else if (mode === '--config') await checkConfig();
  else { console.error('usage: signup-check.mjs --list | --site <domain> | --config'); process.exit(2); }
  if (failures.length) { console.log(`\n${failures.length} failure(s)`); process.exit(1); }
}
