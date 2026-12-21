#!/usr/bin/env node
// Synthetic signup check for every public DuganLabs lead form (no Turnstile bypass).
//
//   node tools/synthetic/signup-check.mjs --list            # JSON list of domains with a public form or a closed apex
//   node tools/synthetic/signup-check.mjs --site <domain>   # live form + CSP + POST path (closed apex: form is gone)
//   node tools/synthetic/signup-check.mjs --config          # dl-leads secrets + Turnstile keys
//
// --site: GET https://<domain>/ must serve form#lead (action /api/lead) with the sitekey from
// the app's wrangler.toml, and a CSP that lets Turnstile load (script-src + frame-src
// https://challenges.cloudflare.com). A POST with a dummy token must come back
// 400 {"error":"verify"}: that proves site Worker -> LEADS binding -> dl-leads -> siteverify
// all answered. A 404/5xx/"server" means the path is broken. No row is ever written.
//
// Every apex also needs an email input in form#lead, a sitekey whose Turnstile widget allows that host
// (libs/greenput/src/signup.js TURNSTILE_WIDGETS), and a no-JS POST that answers 303 (to ?error=verify#lead).
//
// privateForm sites (e.g. hipowerinc.com) keep the plain email signup on the apex and serve the pilot
// lead form only on private.<domain>/lead-form behind the owner login: --site also proves that path
// bounces a signed-out visitor to /login and the private intake answers 401/403.
// Closed apex (content.json form:false + privateForm:true, none today): the apex has no form#lead and
// no Turnstile and POST /api/lead there is 404/410; the private checks are the same.
//
// --config: dl-leads must have the TURNSTILE_SECRETS and IP_SALT secret names (Cloudflare
// API, names only), and DL_LEADS_TURNSTILE_SECRETS (Doppler duganlabs/repository -> GitHub)
// must hold a secret for every live sitekey that siteverify accepts as a real secret
// (a dummy token gets invalid-input-response, not invalid-input-secret). Values are
// never printed. Exit code 1 on any failure.
import { readFileSync, readdirSync, existsSync, realpathSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { CONSENT_VERSION } from '../../libs/greenput/src/consent.js';
// The same widget map the tenant validator uses (no package import: this runs without pnpm install).
import { TURNSTILE_WIDGETS as WIDGETS, sitekeyAllows } from '../../libs/greenput/src/signup.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TS = 'https://challenges.cloudflare.com';
const failures = [];
const fail = (msg) => { failures.push(msg); console.log(`::error::${msg}`); };
const ok = (msg) => console.log(`ok  ${msg}`);

const skippedBlocked = [];
/** Reason string when a deploy.json path has stages.production.blocked, else null. */
function productionBlocked(deployPath) {
  const dPath = join(ROOT, deployPath);
  if (!existsSync(dPath)) return null;
  let d;
  try { d = JSON.parse(readFileSync(dPath, 'utf8')); } catch { return null; }
  const b = d?.stages?.production?.blocked;
  return b === undefined || b === null || b === false ? null : String(b) || 'blocked';
}
/** Sites left out of the synthetic because their production deploy is blocked. */
export const blockedSites = () => { readSites(); return [...skippedBlocked]; };

function readSites() {
  skippedBlocked.length = 0;
  const out = [];
  const seen = new Set();
  // apps/<site> plus one nested level (apps/duganlabs/www serves duganlabs.com).
  const apps = readdirSync(join(ROOT, 'apps')).flatMap((a) => existsSync(join(ROOT, 'apps', a, 'content.json'))
    ? [a] : readdirSync(join(ROOT, 'apps', a), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(a, d.name)));
  for (const app of apps) {
    const cPath = join(ROOT, 'apps', app, 'content.json');
    const wPath = join(ROOT, 'apps', app, 'wrangler.toml');
    if (!existsSync(cPath) || !existsSync(wPath)) continue;
    const c = JSON.parse(readFileSync(cPath, 'utf8'));
    const closed = c.form === false && c.privateForm === true;
    if (!c.domain || (c.form === false && !closed)) continue;
    const w = readFileSync(wPath, 'utf8');
    // Top-level (production) var only: stop at the first [env.*] table.
    const top = w.split(/^\[env\./m)[0];
    const sitekey = top.match(/^TURNSTILE_SITE_KEY\s*=\s*"([^"]+)"/m)?.[1] ?? null;
    // The apex of a privateForm site posts the plain email form; the pilot fields live on private.<domain>.
    const privateForm = c.privateForm === true;
    // A site whose production deploy is blocked in deploy.json (a new-app scaffold before its go-live PR)
    // is not live yet: keep it out of the synthetic so it cannot turn red before it exists (duganlabs T59).
    // Removing stages.production.blocked in the go-live PR puts it back; no workflow change.
    const blocked = productionBlocked(join('apps', app, 'deploy.json'));
    if (blocked !== null) { skippedBlocked.push({ app, domain: c.domain, reason: blocked }); continue; }
    seen.add(c.domain);
    out.push({ app, domain: c.domain, source: c.source ?? app, sitekey, leadForm: privateForm ? null : c.leadForm ?? null, privateLeadForm: privateForm ? c.leadForm ?? null : null, privateForm, closed });
  }
  // Retired Wave 1+ tenants served by the shared multi-tenant Worker (services/tenant-site).
  const tenantsRoot = join(ROOT, 'services', 'tenant-site', 'tenants');
  const tsWrangler = join(ROOT, 'services', 'tenant-site', 'wrangler.toml');
  if (existsSync(tenantsRoot) && existsSync(tsWrangler)) {
    const tsTop = readFileSync(tsWrangler, 'utf8').split(/^\[env\./m)[0];
    const tsSitekey = tsTop.match(/^TURNSTILE_SITE_KEY\s*=\s*"([^"]+)"/m)?.[1] ?? null;
    const tsBlocked = productionBlocked(join('services', 'tenant-site', 'deploy.json'));
    for (const d of readdirSync(tenantsRoot, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
      const cPath = join(tenantsRoot, d, 'content.json');
      if (!existsSync(cPath)) continue;
      const c = JSON.parse(readFileSync(cPath, 'utf8'));
      const closed = c.form === false && c.privateForm === true;
      if (!c.domain || seen.has(c.domain) || (c.form === false && !closed)) continue;
      const app = `tenant-site/tenants/${d}`;
      if (tsBlocked !== null) { skippedBlocked.push({ app, domain: c.domain, reason: tsBlocked }); continue; }
      const privateForm = c.privateForm === true;
      const sitekey = tsSitekey ?? c.signup?.turnstileSitekey ?? null;
      seen.add(c.domain);
      out.push({ app, domain: c.domain, source: c.source ?? d, sitekey, leadForm: privateForm ? null : c.leadForm ?? null, privateLeadForm: privateForm ? c.leadForm ?? null : null, privateForm, closed });
    }
  }
  return out.sort((a, b) => a.domain.localeCompare(b.domain));
}
export { sitekeyAllows };
export const widgets = () => WIDGETS;
/** Sites with a public lead form on the apex. */
export const sites = () => readSites().filter((s) => !s.closed);
/** Sites whose lead form is owner-only on private.<domain>; the apex must serve none. */
export const closedSites = () => readSites().filter((s) => s.closed);

// Required lead-form fields come from the site's own apps/<app>/content.json (leadForm.fields),
// the same config the site Worker validates against before it checks Turnstile. Placeholder
// values pass that validation so a dummy token reaches siteverify and is rejected there
// (400 {"error":"verify"}); nothing is ever stored. SMS consent is never sent.
const PLACEHOLDER = { name: 'Synthetic Test', phone: '2025550143', zip: '90210' };
export function syntheticPayload(s, lf = s.leadForm) {
  const fd = new FormData();
  fd.set('email', `synthetic+${s.source}@duganlabs.com`);
  fd.set('consent', 'yes');
  fd.set('consent_version', CONSENT_VERSION);
  for (const f of lf?.fields ?? []) {
    if (f === 'service') { if (lf.services?.length) fd.set('service', lf.services[0]); }
    else if (PLACEHOLDER[f]) fd.set(f, PLACEHOLDER[f]);
  }
  fd.set('cf-turnstile-response', 'synthetic-invalid-token');
  return fd;
}

// greenput/T828534 (F33): every --site run ends with one coverage line per apex, so a green job
// says whether that apex's signup was actually exercised or Cloudflare challenged the runner.
// A challenged apex is never reported as exercised. Coverage never changes the exit code:
// a failure still exits 1, and a challenge stays a warning.
let challenged = false;
export const coverageLine = (domain, exercised) => `SIGNUP-COVERAGE ${domain}: ${exercised ? 'exercised' : 'challenged (not exercised)'}`;
function reportCoverage(domain) {
  // A failed apex gets no coverage line: the job is red and its errors say why.
  if (failures.length) return;
  const line = coverageLine(domain, !challenged);
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`); } catch { /* the summary is best effort */ }
  }
}

const isEdgeChallenge = (r, body) => r.headers.get('cf-mitigated') === 'challenge' || /<title>Just a moment|cf-chl-|Attention Required! \| Cloudflare/i.test(body);

async function checkClosedSite(s) {
  const { domain } = s;
  const priv = `private.${domain}`;
  const ua = 'DuganLabs-signup-synthetic/1 (+https://github.com/DuganLabs/public)';
  const get = (url) => fetch(url, { redirect: 'manual', headers: { 'user-agent': ua } });
  let r;
  try { r = await get(`https://${domain}/`); } catch (e) { fail(`${domain}: GET / failed (${e.message})`); return; }
  const html = await r.text();
  if (r.status !== 200) {
    if (isEdgeChallenge(r, html)) { challenged = true; console.log(`::warning::${domain}: Cloudflare challenged this runner (HTTP ${r.status}); closed-apex checks skipped`); return; }
    fail(`${domain}: GET / returned ${r.status}`); return;
  }
  if (/<form[^>]*\bid="lead"/.test(html) || /data-sitekey/.test(html)) fail(`${domain}: the apex still serves a lead form (form#lead / Turnstile sitekey); it must live only on ${priv}/lead-form`);
  else ok(`${domain}: apex serves no lead form`);
  const csp = r.headers.get('content-security-policy') ?? '';
  if (csp.includes(TS)) fail(`${domain}: apex CSP still allows ${TS}`); else ok(`${domain}: apex CSP does not load Turnstile`);
  let p;
  try { p = await fetch(`https://${domain}/api/lead`, { method: 'POST', body: syntheticPayload(s), headers: { accept: 'application/json', 'user-agent': ua } }); } catch (e) { fail(`${domain}: POST /api/lead failed (${e.message})`); return; }
  const pText = await p.text();
  if (p.status === 403 && isEdgeChallenge(p, pText)) { challenged = true; console.log(`::warning::${domain}: Cloudflare challenged the POST from this runner; apex intake not exercised`); }
  else if (p.status === 404 || p.status === 410) ok(`${domain}: POST /api/lead -> ${p.status} (no public intake)`);
  else fail(`${domain}: POST /api/lead on the apex returned ${p.status}; expected 404 or 410 (the public intake must be closed)`);
  await checkPrivateForm(s);
}

/** private.<domain>/lead-form and its intake must need the owner session. */
async function checkPrivateForm(s) {
  const priv = `private.${s.domain}`;
  const ua = 'DuganLabs-signup-synthetic/1 (+https://github.com/DuganLabs/public)';
  const get = (url) => fetch(url, { redirect: 'manual', headers: { 'user-agent': ua } });
  const lf = s.privateLeadForm ?? s.leadForm;
  let p;
  let g;
  try { g = await get(`https://${priv}/lead-form`); } catch (e) { fail(`${priv}: GET /lead-form failed (${e.message})`); return; }
  const gText = await g.text();
  if (isEdgeChallenge(g, gText)) { challenged = true; console.log(`::warning::${priv}: Cloudflare challenged this runner; private form gate not exercised`); }
  else if (g.status === 302 && g.headers.get('location') === '/login') ok(`${priv}: /lead-form signed out -> 302 /login`);
  else fail(`${priv}: /lead-form signed out returned ${g.status} ${g.headers.get('location') ?? ''}; expected 302 /login`);
  try { p = await fetch(`https://${priv}/api/lead`, { method: 'POST', body: syntheticPayload(s, lf), headers: { accept: 'application/json', 'user-agent': ua } }); } catch (e) { fail(`${priv}: POST /api/lead failed (${e.message})`); return; }
  const qText = await p.text();
  if (p.status === 403 && isEdgeChallenge(p, qText)) { challenged = true; console.log(`::warning::${priv}: Cloudflare challenged the POST from this runner`); }
  else if (p.status === 401 || p.status === 403) ok(`${priv}: POST /api/lead signed out -> ${p.status}`);
  else fail(`${priv}: POST /api/lead signed out returned ${p.status}; expected 401 or 403 (private intake must need the owner session)`);
}

async function checkSite(domain) {
  const closed = closedSites().find((x) => x.domain === domain);
  if (closed) return checkClosedSite(closed);
  const s = sites().find((x) => x.domain === domain);
  if (!s) { fail(`${domain}: not a form site (public or privateForm) in apps/*/content.json`); return; }
  const url = `https://${domain}/`;
  const ua = 'DuganLabs-signup-synthetic/1 (+https://github.com/DuganLabs/public)';
  let r;
  try { r = await fetch(url, { headers: { 'user-agent': ua } }); } catch (e) { fail(`${domain}: GET / failed (${e.message})`); return; }
  const html = await r.text();
  if (r.status !== 200) {
    // Cloudflare answers GitHub's datacenter IPs with a managed challenge on some zones
    // (security level Medium). That says nothing about the site, so say so loudly (warning
    // annotation) instead of a false red. Any other non-200 is a real failure.
    if (isEdgeChallenge(r, html)) { challenged = true; console.log(`::warning::${domain}: Cloudflare challenged this runner (HTTP ${r.status}, cf-mitigated=${r.headers.get('cf-mitigated')}); form checks skipped. Real-browser coverage: see docs/org/SIGNUP-MONITORING.md`); return; }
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
    else if (!sitekeyAllows(key, domain)) fail(`${domain}: sitekey ${key} is not a widget that allows ${domain} (libs/greenput/src/signup.js TURNSTILE_WIDGETS)`);
    else ok(`${domain}: sitekey ${key} allows ${domain}`);
    const at = html.indexOf(form);
    const lead = html.slice(at, html.indexOf('</form>', at));
    if (!/<input[^>]*\btype="email"[^>]*\bname="email"|<input[^>]*\bname="email"[^>]*\btype="email"/.test(lead)) fail(`${domain}: form#lead has no email input`);
    else ok(`${domain}: form#lead has an email input`);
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
  if (p.status === 403 && isEdgeChallenge(p, pText)) { challenged = true; console.log(`::warning::${domain}: Cloudflare challenged the POST from this runner; Worker path not exercised`); return; }
  const body = (() => { try { return JSON.parse(pText); } catch { return null; } })();
  if (p.status === 400 && body?.error === 'verify') ok(`${domain}: POST /api/lead -> 400 verify (Worker, LEADS binding, dl-leads and siteverify all answered)`);
  else fail(`${domain}: POST /api/lead with a dummy token returned ${p.status} ${JSON.stringify(body)?.slice(0, 200)}; expected 400 {"error":"verify"}`);
  // The no-JS form post (what a browser without the client script sends) must answer 303.
  let h;
  try { h = await fetch(`https://${domain}/api/lead`, { method: 'POST', body: syntheticPayload(s), redirect: 'manual', headers: { accept: 'text/html', 'user-agent': ua } }); } catch (e) { fail(`${domain}: no-JS POST /api/lead failed (${e.message})`); return; }
  const hText = await h.text();
  const loc = h.headers.get('location') ?? '';
  if (h.status === 403 && isEdgeChallenge(h, hText)) { challenged = true; console.log(`::warning::${domain}: Cloudflare challenged the no-JS POST from this runner`); }
  else if (h.status === 303 && /[?&]error=verify#lead$/.test(loc)) ok(`${domain}: no-JS POST /api/lead -> 303 ${loc}`);
  else fail(`${domain}: no-JS POST /api/lead returned ${h.status} ${loc}; expected 303 to ?error=verify#lead`);
  if (s.privateForm) await checkPrivateForm(s);
}

async function cf(path) {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, { headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}

async function checkConfig() {
  const { CLOUDFLARE_API_TOKEN: tok, CLOUDFLARE_ACCOUNT_ID: acct, DL_LEADS_TURNSTILE_SECRETS: map } = process.env;
  const live = [...new Set([...sites(), ...closedSites()].map((s) => s.sitekey).filter(Boolean))];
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
      // A closed-apex site serves its form (and Turnstile) only on private.<domain>.
      for (const s of [...sites(), ...closedSites()]) {
        const host = s.closed ? `private.${s.domain}` : s.domain;
        const doms = widgets.get(s.sitekey);
        if (!doms) fail(`config: sitekey ${s.sitekey} (${host}) is not a Turnstile widget in this account`);
        else if (!doms.some((d) => host === d || host.endsWith(`.${d}`))) fail(`config: Turnstile widget ${s.sitekey} does not list ${host}`);
        else ok(`config: widget ${s.sitekey} lists ${host}`);
      }
      // The committed map the live --site check uses must match the account.
      for (const [key, doms] of Object.entries(WIDGETS)) {
        const liveDoms = widgets.get(key) ?? [];
        const missing = doms.filter((d) => !liveDoms.some((l) => d === l || d.endsWith(`.${l}`)));
        if (missing.length) fail(`config: libs/greenput/src/signup.js TURNSTILE_WIDGETS says ${key} allows ${missing.join(', ')}, the live widget does not`);
        else ok(`config: turnstile-widgets.json matches widget ${key}`);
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
// Compare real paths: a temp dir behind a symlink (macOS /var -> /private/var) must still run the CLI.
const realOr = (f) => { try { return realpathSync(f); } catch { return f; } };
if (process.argv[1] && realOr(fileURLToPath(import.meta.url)) === realOr(process.argv[1])) {
  if (mode === '--list') {
    const domains = [...sites(), ...closedSites()].map((s) => s.domain).sort();
    // Skip notices go to stderr so stdout stays the JSON matrix the workflow reads.
    for (const b of blockedSites()) console.error(`skip ${b.domain}: apps/${b.app}/deploy.json stages.production.blocked (${b.reason}); not live yet`);
    console.log(JSON.stringify(domains));
  }
  else if (mode === '--site' && arg) { await checkSite(arg); reportCoverage(arg); }
  else if (mode === '--config') await checkConfig();
  else { console.error('usage: signup-check.mjs --list | --site <domain> | --config'); process.exit(2); }
  if (failures.length) { console.log(`\n${failures.length} failure(s)`); process.exit(1); }
}
