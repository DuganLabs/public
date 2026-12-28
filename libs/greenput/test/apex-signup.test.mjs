// Every apex takes the email signup (Dec 14, 2026 fix: hipowerinc.com and theduganhouse.com had none).
// Each of the 11 sites is loaded from its real Worker entry (apps/<site>/src/index.js, what the
// deploy bundles) with its production TURNSTILE_SITE_KEY from wrangler.toml. The apex must render
// form#lead -> /api/lead with an email input, consent and a sitekey whose Turnstile widget allows the
// host (libs/greenput/src/signup.js TURNSTILE_WIDGETS), and a no-JS POST must answer 303 /?joined=1 and send one
// verification email (double opt-in on every apex) after going through the real dl-leads Worker (services/leads) with siteverify and D1 stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { sitekeyAllows } from '../src/signup.js';
import { contentToSiteManifest, memoryTenantConfigStore } from '../src/tenant-config.js';
import { createTenantSiteWorker } from '../../../services/tenant-site/src/index.js';
import { appDir } from '../../../tools/deploy/app-dir.mjs';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const SITES = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const root = new URL('../../../', import.meta.url);
const prodSitekey = (app) => {
  const dir = appDir(app);
  const c = JSON.parse(readFileSync(new URL(dir + '/content.json', root), 'utf8'));
  if (c.signup?.turnstileSitekey) return c.signup.turnstileSitekey;
  const wUrl = new URL(dir + '/wrangler.toml', root);
  const target = existsSync(wUrl) ? wUrl : new URL('services/tenant-site/wrangler.toml', root);
  return readFileSync(target, 'utf8').split(/^\[env\./m)[0].match(/^TURNSTILE_SITE_KEY\s*=\s*"([^"]+)"/m)?.[1];
};
async function loadWorker(app, content) {
  const entryUrl = new URL(appDir(app) + '/src/index.js', root);
  if (existsSync(entryUrl)) return (await import(entryUrl.href)).default;
  const store = memoryTenantConfigStore();
  store.publishVersion(1, contentToSiteManifest(content, app), { slug: app });
  store.registerHostname({ hostname: content.domain, tenantId: 1, role: 'public_apex', customDomainActive: true });
  return createTenantSiteWorker({ store });
}

// The real dl-leads Worker behind the LEADS binding, with D1 and siteverify stubbed.
async function leadsBinding(sitekey) {
  const leads = (await import('../../../services/leads/src/index.js')).default;
  const inserts = [];
  const verified = [];
  const DB = { prepare: (sql) => ({ bind: (...args) => ({
    run: async () => { if (/INSERT INTO leads/.test(sql)) inserts.push(args); return { meta: { changes: 1, last_row_id: inserts.length } }; },
    // Double opt-in: the new pending row reads back; counts are 0; nothing is suppressed.
    first: async () => (/SELECT \* FROM leads/.test(sql) ? { id: inserts.length, email: args[0], source: args[1], status: 'pending' } : /COUNT\(/.test(sql) ? { n: 0 } : null),
    all: async () => ({ results: [] }),
  }) }) };
  const env = { TURNSTILE_SECRETS: JSON.stringify({ [sitekey]: 'stub-secret' }), IP_SALT: 'test', BOOKING_LINK_SECRET: 'test', DB };
  const pending = [];
  return {
    inserts, verified, pending,
    fetch: async (url, init) => {
      const real = globalThis.fetch;
      globalThis.fetch = async (u, i) => {
        if (String(u).includes('siteverify')) { verified.push({ secret: i.body.get('secret'), response: i.body.get('response') }); return new Response(JSON.stringify({ success: i.body.get('secret') === 'stub-secret' && i.body.get('response') === 'stub-token' })); }
        throw new Error('unexpected fetch ' + u);
      };
      try { return await leads.fetch(new Request(url, init), env, { waitUntil: (p) => pending.push(p) }); } finally { globalThis.fetch = real; }
    },
  };
}

// Production mail settings (Doppler EMAIL_FROM + MAIL_SENDING=on) and a stub send_email binding: every apex runs double opt-in.
const mailEnv = (sent) => ({ EMAIL: { send: async (m) => { sent.push(m); return { messageId: 'stub-' + sent.length }; } }, EMAIL_FROM: 'hello@notify.greenput.com', MAIL_SENDING: 'on' });

for (const app of SITES) {
  test(app + ': apex renders form#lead with email + allowed sitekey, and POST /api/lead -> 303 through dl-leads', async () => {
    const content = JSON.parse(readFileSync(new URL(appDir(app) + '/content.json', root), 'utf8'));
    const host = content.domain;
    const sitekey = prodSitekey(app);
    assert.ok(sitekey, 'production TURNSTILE_SITE_KEY set');
    assert.ok(sitekeyAllows(sitekey, host), sitekey + ' is not a widget that allows ' + host);
    const worker = await loadWorker(app, content);
    const LEADS = await leadsBinding(sitekey);
    const sent = [];
    const env = { TURNSTILE_SITE_KEY: sitekey, LEADS, OWNER_EMAILS: 'owner@example.com', ...mailEnv(sent) };
    const r = await worker.fetch(new Request('https://' + host + '/'), env, { waitUntil() {} });
    assert.equal(r.status, 200);
    const html = await r.text();
    const form = html.match(/<form[^>]*\bid="lead"[^>]*>[\s\S]*?<\/form>/)?.[0];
    assert.ok(form, 'form#lead on the apex');
    assert.match(form, /action="\/api\/lead"/);
    assert.equal(form.match(/data-sitekey="([^"]*)"/)?.[1], sitekey);
    assert.match(form, /<input[^>]*\bname="email"[^>]*\btype="email"|<input[^>]*\btype="email"[^>]*\bname="email"/);
    assert.match(form, /name="consent"/);
    for (const f of ['phone', 'service', 'zip', 'sms_consent']) assert.doesNotMatch(form, new RegExp('name="' + f + '"'), 'apex shows no pilot field ' + f);
    assert.match(r.headers.get('content-security-policy') ?? '', /frame-src[^;]*https:\/\/challenges\.cloudflare\.com/);

    const fd = new FormData();
    for (const [k, v] of Object.entries({ email: 'synthetic+' + content.source + '@duganlabs.com', consent: 'yes', consent_version: form.match(/name="consent_version" value="([^"]+)"/)?.[1] ?? '', 'cf-turnstile-response': 'stub-token' })) fd.set(k, v);
    const p = await worker.fetch(new Request('https://' + host + '/api/lead', { method: 'POST', body: fd, headers: { 'cf-connecting-ip': '192.0.2.1' } }), env, { waitUntil() {} });
    assert.equal(p.status, 303);
    assert.equal(p.headers.get('location'), 'https://' + host + '/verify');
    const verification = await worker.fetch(new Request(p.headers.get('location')), env, { waitUntil() {} });
    assert.equal(verification.status, 200);
    assert.match(await verification.text(), /Enter your code/);
    assert.deepEqual(LEADS.verified, [{ secret: 'stub-secret', response: 'stub-token' }], 'dl-leads verified with the secret for this host\'s sitekey');
    assert.equal(LEADS.inserts.length, 1, 'one row written to dl-leads');
    assert.equal(LEADS.inserts[0][3], content.source, 'source set server-side');
    assert.equal(LEADS.inserts[0][4], host);
    assert.equal(LEADS.pending.length, 0, 'a double opt-in signup is pending, not a lead: no webhook ping and never routed to a contractor');
    assert.equal(sent.length, 1, 'one verification email');
    assert.equal(sent[0].to, 'synthetic+' + content.source + '@duganlabs.com');
    assert.equal(sent[0].from.email, 'hello@notify.greenput.com');
    assert.match(sent[0].subject, /verification code$/);
    assert.match(sent[0].text, /\n\d{6}\n/);
    assert.match(sent[0].text, new RegExp('https://' + host.replace(/\./g, '\\.') + '/confirm/'));
    assert.ok(sent[0].headers?.['List-Unsubscribe'], 'List-Unsubscribe header');

    const bad = new FormData();
    bad.set('email', 'x@example.com'); bad.set('consent', 'yes'); bad.set('cf-turnstile-response', 'wrong');
    const v = await worker.fetch(new Request('https://' + host + '/api/lead', { method: 'POST', body: bad }), env, { waitUntil() {} });
    assert.equal(v.status, 303);
    assert.equal(v.headers.get('location'), 'https://' + host + '/?error=verify#lead');
    assert.equal(LEADS.inserts.length, 1, 'a failed Turnstile check writes nothing');
  });
}

// pendingbusiness T5 (F3): the apex is the centered "PendingBusiness. Private." hero with the email
// signup (button "Notify me") as the primary action and a secondary "Sign in" link to private.
async function renderApex(app, query = '') {
  const name = app.replace(/\/www$/, '');
  const dir = appDir(name);
  const content = JSON.parse(readFileSync(new URL(dir + '/content.json', root), 'utf8'));
  const { createTenant } = await import('../src/tenant.js');
  const assets = (await import('../../../' + dir + '/brand/assets.generated.js')).default;
  const worker = createTenant(content, assets);
  const env = { TURNSTILE_SITE_KEY: prodSitekey(name), LEADS: await leadsBinding(prodSitekey(name)), OWNER_EMAILS: 'owner@example.com', ...mailEnv([]) };
  const r = await worker.fetch(new Request('https://' + content.domain + '/' + query), env, { waitUntil() {} });
  return { status: r.status, html: await r.text() };
}

test('pendingbusiness T5: hero copy, Notify me, Sign in link, and the old invite/treasury markup is gone', async () => {
  const { status, html } = await renderApex('pendingbusiness/www');
  assert.equal(status, 200);
  const main = html.match(/<main[\s\S]*?<\/main>/)[0];
  const order = ['<h1 id="h">PendingBusiness.</h1>', 'class="lede subline">Private.</p>', '<form id="lead"', '</form>', '<p class="signin"><a href="https://private.pendingbusiness.com/">Sign in</a></p>'].map((s) => main.indexOf(s));
  order.forEach((i, k) => assert.ok(i >= 0, 'missing hero part ' + k));
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'DOM order h1, subline, form, sign-in link');
  assert.match(main, /<button class="btn" type="submit"[^>]*>Notify me<\/button>/);
  assert.match(html, /<meta name="description" content="PendingBusiness\. Private\.">/);
  assert.match(html, /<title>PendingBusiness\. Private\.<\/title>/);
  assert.match(html, /<label for="consent">Yes, email me news and updates about PendingBusiness from pendingbusiness.com\./);
  assert.doesNotMatch(html, /<input id="consent"[^>]*checked/);
  const header = html.match(/<header[\s\S]*?<\/header>/)[0];
  assert.doesNotMatch(header, /Log in/, 'header Log in removed');
  assert.match(html.match(/<footer[\s\S]*?<\/footer>/)[0], /Log in/, 'footer Log in stays');
  for (const gone of ['Request an invitation', 'Request access', 'Get early access', 'Private beta', 'class="eyebrow"', 'treasury', 'class="visual"', 'class="points"', 'class="point"', 'invitation', 'yield', 'member']) {
    const visible = html.replace(/<style[ \s\S]*?<[/]style>|<script[ \s\S]*?<[/]script>/gi, '').replace(/Remembers your preferences/g, ''); assert.ok(!visible.toLowerCase().includes(gone.toLowerCase()), 'apex still shows: ' + gone); // greenput T15: shared CMP CSS/JS and its Personalization description excluded
  }
});

test('pendingbusiness T5: no-JS error state keeps the form and shows the inline message', async () => {
  const { html } = await renderApex('pendingbusiness/www', '?error=email');
  assert.match(html, /<p id="status" class="status err" role="alert" aria-live="assertive">Please enter a valid email address.<\/p>/);
  assert.match(html, /id="email"[^>]*aria-describedby="status"[^>]*aria-invalid="true"/);
  assert.match(html, /Sign in<\/a>/);
  const ok = await renderApex('pendingbusiness/www', '?joined=1');
  // Double opt-in: the success state asks for the emailed 6-digit code.
  assert.match(ok.html, /Check your inbox\./);
  assert.match(ok.html, /<form id="verify"[^>]*action="\/verify"/);
  assert.doesNotMatch(ok.html, /You're on the list\./);
});

test('signup.cta and signup.signin: set, unset and invalid values', async () => {
  const { validateTenant } = await import('../src/tenant.js');
  const base = JSON.parse(readFileSync(new URL('services/tenant-site/tenants/t4bs/content.json', root), 'utf8'));
  delete base.signup.cta; // t4bs T5 set it; the unset case is a tenant without signup.cta
  delete base.signup.signin;
  assert.equal(base.signup.cta, undefined);
  assert.deepEqual(validateTenant({ ...base, signup: { ...base.signup, cta: 'Notify me' } }), []);
  for (const bad of ['', '   ', 5, 'x'.repeat(29)]) {
    assert.ok(validateTenant({ ...base, signup: { ...base.signup, cta: bad } }).some((e) => e.startsWith('signup.cta')), 'rejected: ' + JSON.stringify(bad));
  }
  assert.deepEqual(validateTenant({ ...base, signup: { ...base.signup, signin: { label: 'Sign in and play', href: 'https://private.t4bs.com/' } } }), []);
  for (const bad of [{ label: '', href: 'https://private.t4bs.com/' }, { label: 'Sign in', href: 'http://private.t4bs.com/' }, 'Sign in']) {
    assert.ok(validateTenant({ ...base, signup: { ...base.signup, signin: bad } }).some((e) => e.startsWith('signup.signin')), 'rejected: ' + JSON.stringify(bad));
  }
  const { createTenant } = await import('../src/tenant.js');
  const assets = (await import('../../../services/tenant-site/tenants/t4bs/brand/assets.generated.js')).default;
  const page = async (content) => (await createTenant(content, assets).fetch(new Request('https://t4bs.com/'), { TURNSTILE_SITE_KEY: content.signup.turnstileSitekey }, { waitUntil() {} })).text();
  const plain = await page(base);
  assert.match(plain, /<button class="btn" type="submit"[^>]*>Get early access<\/button>/, 'unset signup.cta keeps today\'s label');
  assert.doesNotMatch(plain, /class="signin"/);
  const set = await page({ ...base, signup: { ...base.signup, cta: 'Notify me' } });
  assert.match(set, /<button class="btn" type="submit"[^>]*>Notify me<\/button>/);
});

// t4bs T5 (F3): the apex is the centered "T4BS." / "A game." hero with the email
// signup (button "Notify me") as the primary action and a secondary "Sign in and play" link to private.
test('t4bs T5: hero copy, Notify me, Sign in and play link, and the v1 pitch markup is gone', async () => {
  const { status, html } = await renderApex('t4bs/www');
  assert.equal(status, 200);
  const main = html.match(/<main[\s\S]*?<\/main>/)[0];
  const order = ['<h1 id="h">T4BS.</h1>', 'class="lede subline">A game.</p>', '<form id="lead"', '</form>', '<p class="signin"><a href="https://private.t4bs.com/">Sign in and play</a></p>'].map((s) => main.indexOf(s));
  order.forEach((i, k) => assert.ok(i >= 0, 'missing hero part ' + k));
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'DOM order h1, subline, form, sign-in link');
  assert.match(main, /<button class="btn" type="submit"[^>]*>Notify me<\/button>/);
  assert.match(main, /name="cf-turnstile-response"|cf-turnstile|data-sitekey/, 'Turnstile present');
  assert.ok((main.replace(/<form id="verify"[\s\S]*?<\/form>/g, '').match(/<button[^>]*class="btn"/g) ?? []).length === 1, 'one filled button in the hero (the verify form is the code step after signup)');
  assert.match(html, /<meta name="description" content="T4BS\. A game\. Sign in and play\.">/);
  assert.match(html, /<label for="consent">/);
  assert.doesNotMatch(html, /<input id="consent"[^>]*checked/);
  const header = html.match(/<header[\s\S]*?<\/header>/)[0];
  assert.doesNotMatch(header, /Log in/, 'header Log in removed');
  assert.match(html.match(/<footer[\s\S]*?<\/footer>/)[0], /Log in/, 'footer Log in stays');
  for (const gone of ['early access', 'Coming soon', 'class="eyebrow"', 'One subject', 'shared lives', 'unlimited free', 'all-in', 'class="visual"', 'class="points"', 'class="point"', 'No mercy']) {
    assert.ok(!html.toLowerCase().includes(gone.toLowerCase()), 'apex still shows: ' + gone);
  }
});

test('t4bs T5: no-JS error and success states keep the form and the sign-in link', async () => {
  const { html } = await renderApex('t4bs/www', '?error=email');
  assert.match(html, /<p id="status" class="status err" role="alert" aria-live="assertive">Please enter a valid email address.<\/p>/);
  assert.match(html, /id="email"[^>]*aria-describedby="status"[^>]*aria-invalid="true"/);
  assert.match(html, /Sign in and play<\/a>/);
  const ok = await renderApex('t4bs/www', '?joined=1');
  // Double opt-in: the success state asks for the emailed 6-digit code.
  assert.match(ok.html, /Check your inbox\./);
  assert.match(ok.html, /<form id="verify"[^>]*action="\/verify"/);
  assert.doesNotMatch(ok.html, /You're on the list\./);
});

test('t4bs T5: content.json sets signup.cta, signup.signin and the OG title, and has no v1 pitch', async () => {
  const raw = readFileSync(new URL('services/tenant-site/tenants/t4bs/content.json', root), 'utf8');
  const c = JSON.parse(raw);
  assert.equal(c.signup.enabled, true);
  assert.equal(c.signup.cta, 'Notify me');
  assert.deepEqual(c.signup.signin, { label: 'Sign in and play', href: 'https://private.t4bs.com/' });
  assert.equal(c.brand.og?.title, 'T4BS.');
  assert.doesNotMatch(raw, /shared lives|unlimited free|all-in/i);
});
