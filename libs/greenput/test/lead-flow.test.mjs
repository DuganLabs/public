// Lead flow on GreenPut tenants (ADR 0008 P3): /api/lead (and the email
// subscribe), consent and SMS-consent versioning, the private lead form,
// booking links and the Stripe webhook proxy. Moved from the retired coming-soon kit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTenant as createSite } from '../src/tenant.js';
import { validateContent } from '../src/content.js';

const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const fakeLeads = (calls = []) => ({
  fetch: async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('format=csv')) return new Response('email,source\nx@example.com,demo\n');
    if (String(url).includes('/leads')) return new Response(JSON.stringify({ leads: [{ email: '<b>x@example.com</b>', name: null, interest: null, source: 'demo', created_at: '2026-11-26T19:00:00.000Z' }], stats: { total: 1, last7: 1, last1: 1, sources: 1 }, sourceList: ['demo'] }));
    return new Response(JSON.stringify({ ok: true }));
  },
});

const lfContent = {
  ...base,
  leadForm: {
    fields: ['name', 'phone', 'service', 'zip'],
    services: ['Lighting', 'Other'],
    smsConsent: { version: 'sms-v1', text: 'Text me. Message and data rates may apply. Reply STOP to opt out.' },
  },
};

const pilot = {
  ...base,
  form: false,
  privateForm: true,
  leadForm: {
    fields: ['name', 'phone', 'service', 'zip'],
    services: ['Electrical repair', 'Other'],
    smsConsent: { version: 'sms-v1', text: 'Text me about my request. Message and data rates may apply. Reply STOP to opt out.' },
  },
};
const ownerEnv = (calls = []) => ({ LEADS: fakeLeads(calls), OWNER_EMAILS: 'o@example.com', OWNER_AUTH_SECRET: 'local-test-hmac-secret-for-unit-test', TURNSTILE_SITE_KEY: 'k' });
const ownerCookie = async () => {
  const { signOwnerSession, OWNER_SESSION_COOKIE } = await import('@duganlabs/basenative/auth/webauthn');
  return `${OWNER_SESSION_COOKIE}=${await signOwnerSession('o@example.com', 'local-test-hmac-secret-for-unit-test')}`;
};
const leadFd = () => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', name: 'A Tester', phone: '2025550143', service: 'Other', zip: '90210', consent: 'yes', consent_version: 'v1', 'cf-turnstile-response': 'tok' })) fd.set(k, v);
  return fd;
};

test('signup.enabled:false switches the vertical off at runtime (validateTenant rejects it for real tenants)', async () => {
  const site = createSite({ ...base, signup: { enabled: false } });
  const body = await (await site.fetch(new Request('https://demo.com/'), {})).text();
  assert.doesNotMatch(body, /id="lead"/);
  assert.equal((await site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: new FormData() }), { LEADS: fakeLeads() })).status, 404);
});

test('form:false hides lead form, omits client script and Turnstile CSP, and rejects POST /api/lead', async () => {
  // greenput T15: the tenant template adopts the CMP by default; this checks the form:false contract with the CMP opted out.
  const site = createSite({ ...base, form: false, cmp: { enabled: false } });
  const r = await site.fetch(new Request('https://demo.com/'), {});
  const body = await r.text();
  assert.doesNotMatch(body, /id="lead"/);
  assert.doesNotMatch(body, /<script/);
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /script-src 'none'/);
  assert.match(csp, /frame-src 'none'/);
  const post = await site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: new FormData() }), { LEADS: fakeLeads() });
  assert.equal(post.status, 404);
});

test('lead POST: server sets source + ip, browser cannot', async () => {
  const calls = [];
  const fd = new FormData();
  fd.set('email', 'Person@Example.com'); fd.set('consent', 'yes'); fd.set('source', 'evil'); fd.set('cf-turnstile-response', 't');
  const r = await createSite(base).fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd, headers: { accept: 'application/json', 'cf-connecting-ip': '1.2.3.4' } }), { LEADS: fakeLeads(calls) });
  assert.equal(r.status, 200);
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.source, 'demo');
  assert.equal(sent.email, 'person@example.com');
  assert.equal(sent.ip, '1.2.3.4');
});

test('lead POST rejects bad email and missing consent; no-JS gets a 303', async () => {
  const fd = new FormData(); fd.set('email', 'nope');
  const r = await createSite(base).fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd }), { LEADS: fakeLeads() });
  assert.equal(r.status, 303);
  assert.match(r.headers.get('location'), /error=email/);
  const fd2 = new FormData(); fd2.set('email', 'a@b.co');
  const r2 = await createSite(base).fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd2, headers: { accept: 'application/json' } }), { LEADS: fakeLeads() });
  assert.equal((await r2.json()).error, 'consent');
});

test('leadForm content is validated', () => {
  assert.deepEqual(validateContent(lfContent), []);
  assert.ok(validateContent({ ...lfContent, leadForm: { ...lfContent.leadForm, fields: ['ssn'] } }).length);
  assert.ok(validateContent({ ...lfContent, leadForm: { ...lfContent.leadForm, services: [] } }).length);
  assert.ok(validateContent({ ...lfContent, leadForm: { ...lfContent.leadForm, smsConsent: { version: 'v1', text: 'Text me.' } } }).length, 'sms text must mention rates and STOP');
  assert.ok(validateContent({ ...lfContent, form: false }).length);
});

test('leadForm renders fields, an unchecked SMS box separate from the required consent, and keeps Turnstile', async () => {
  const r = await createSite(lfContent).fetch(new Request('https://demo.com/'), { TURNSTILE_SITE_KEY: '0xKEY' });
  const h = await r.text();
  for (const id of ['name', 'phone', 'email', 'service', 'zip', 'consent', 'sms_consent']) assert.match(h, new RegExp(`id="${id}"`), id);
  assert.match(h, /data-sitekey="0xKEY"/);
  assert.match(h, /<input id="sms_consent" type="checkbox" name="sms_consent" value="yes"[^>]*>/, 'not required, not pre-checked');
  assert.match(h, /<option value="Lighting">/);
});

test('leadForm POST: validates server-side, normalises phone, sets sms consent version from content, not the browser', async () => {
  const post = async (fields, calls = []) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ email: 'a@b.co', consent: 'yes', name: 'Ann', phone: '(202) 555-0143', service: 'Lighting', zip: '92101', ...fields })) if (v !== undefined) fd.set(k, v);
    const r = await createSite(lfContent).fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd, headers: { accept: 'application/json' } }), { LEADS: fakeLeads(calls) });
    return { r, body: calls[0] ? JSON.parse(calls[0].init.body) : null };
  };
  const ok = await post({ sms_consent: 'yes', sms_consent_version: 'evil' });
  assert.equal(ok.r.status, 200);
  assert.deepEqual([ok.body.phone, ok.body.service, ok.body.zip, ok.body.smsConsent, ok.body.smsConsentVersion], ['+12025550143', 'Lighting', '92101', true, 'sms-v1']);
  const no = await post({});
  assert.equal(no.body.smsConsent, undefined, 'unticked box = no SMS opt-in');
  const legacy = await post({ phone: '12025550143' });
  assert.equal(legacy.body.phone, '+12025550143');
  for (const phone of ['2025550143note', '202555014312', '+442079460018']) {
    const x = await post({ phone });
    assert.equal(x.r.status, 400);
    assert.equal((await x.r.json()).error, 'phone');
    assert.equal(x.body, null, 'invalid numbers never reach the lead store');
  }
  for (const [bad, code] of [[{ name: ' ' }, 'name'], [{ phone: '123' }, 'phone'], [{ service: 'Hacking' }, 'service'], [{ zip: '9210' }, 'zip']]) {
    const x = await post(bad);
    assert.equal(x.r.status, 400);
    assert.equal((await x.r.json()).error, code);
  }
});

test('booking links: GET describes only, POST acts, webhook is proxied raw; sites without leadForm have neither', async () => {
  const calls = [];
  const LEADS = { fetch: async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/booking')) {
      const b = JSON.parse(init.body);
      return new Response(JSON.stringify(b.act ? { ok: true, status: 'open', title: 'Booking accepted', text: 'Thanks.', next: { action: 'cancel_contractor', token: 'next-token-123456' } } : { ok: true, action: 'confirm_contractor', status: 'open', service: 'Lighting', zip: '92101', tenant: 'Demo' }));
    }
    return new Response('{"ok":true}', { status: 200 });
  } };
  const site = createSite(lfContent);
  const g = await site.fetch(new Request('https://demo.com/b/abcdefghij.klmnop'), { LEADS });
  const gh = await g.text();
  assert.equal(g.status, 200);
  assert.deepEqual(JSON.parse(calls[0].init.body), { token: 'abcdefghij.klmnop', act: false });
  assert.match(gh, /Lighting in 92101/);
  assert.match(gh, /<form method="post" action="\/b\/abcdefghij.klmnop"><button class="btn" type="submit"[^>]*>Accept this booking/);
  assert.match(g.headers.get('cache-control'), /no-store/);
  const p = await site.fetch(new Request('https://demo.com/b/abcdefghij.klmnop', { method: 'POST' }), { LEADS });
  const ph = await p.text();
  assert.deepEqual(JSON.parse(calls[1].init.body), { token: 'abcdefghij.klmnop', act: true });
  assert.match(ph, /Booking accepted/);
  assert.match(ph, /action="\/b\/next-token-123456"[\s\S]*Cancel this booking/);
  const w = await site.fetch(new Request('https://demo.com/api/stripe/webhook', { method: 'POST', body: '{"raw":1}', headers: { 'stripe-signature': 't=1,v1=ab' } }), { LEADS });
  assert.equal(w.status, 200);
  assert.equal(calls[2].url, 'https://leads.internal/stripe/webhook');
  assert.equal(calls[2].init.body, '{"raw":1}');
  assert.equal(calls[2].init.headers['stripe-signature'], 't=1,v1=ab');
  const plain = createSite(base);
  assert.equal((await plain.fetch(new Request('https://demo.com/b/abcdefghij.klmnop'), { LEADS })).status, 404);
  assert.equal((await plain.fetch(new Request('https://demo.com/api/stripe/webhook', { method: 'POST', body: '{}' }), { LEADS })).status, 404);
  assert.equal(calls.length, 3, 'plain sites never reach dl-leads for these paths');
});

// privateForm: the lead form is owner-only on private.<domain>/lead-form; the apex is plain coming-soon.
test('privateForm validation: needs a leadForm; works with a public apex or form:false; leadForm still rejected on a plain closed site', () => {
  assert.deepEqual(validateContent(pilot), []);
  assert.deepEqual(validateContent({ ...pilot, form: undefined }), [], 'apex email signup + private pilot form (hipowerinc)');
  assert.ok(validateContent({ ...pilot, leadForm: undefined }).some((e) => e.includes('privateForm')));
  assert.ok(validateContent({ ...pilot, privateForm: false }).some((e) => e.includes('privateForm')));
  assert.ok(validateContent({ ...pilot, privateForm: undefined }).some((e) => e.includes('leadForm')));
});

test('privateForm apex: plain coming-soon page, no form, no Turnstile, POST /api/lead is 404 and never reaches LEADS', async () => {
  const calls = [];
  const site = createSite({ ...pilot, cmp: { enabled: false } }); // greenput T15: CMP opted out to check the plain privateForm apex contract
  const r = await site.fetch(new Request('https://demo.com/'), ownerEnv(calls));
  assert.equal(r.status, 200);
  const body = await r.text();
  assert.doesNotMatch(body, /id="lead"|data-sitekey|<script/);
  assert.match(r.headers.get('content-security-policy'), /script-src 'none'/);
  assert.doesNotMatch(r.headers.get('content-security-policy'), /challenges\.cloudflare\.com/);
  for (const path of ['/api/lead', '/lead-form']) {
    const p = await site.fetch(new Request(`https://demo.com${path}`, { method: 'POST', body: leadFd(), headers: { accept: 'application/json', cookie: await ownerCookie() } }), ownerEnv(calls));
    assert.equal(p.status, 404, path);
  }
  assert.equal((await site.fetch(new Request('https://demo.com/lead-form'), ownerEnv(calls))).status, 404);
  assert.equal(calls.length, 0, 'nothing reached dl-leads');
});

// hipowerinc since Dec 14, 2026: privateForm without form:false keeps the standard email signup on the apex.
test('privateForm with a public apex: apex serves the plain email form (no pilot fields) and POST /api/lead takes email-only signups', async () => {
  const calls = [];
  const site = createSite({ ...pilot, form: undefined });
  const r = await site.fetch(new Request('https://demo.com/'), ownerEnv(calls));
  assert.equal(r.status, 200);
  const body = await r.text();
  assert.match(body, /<form[^>]*id="lead"[^>]*action="\/api\/lead"[^>]*data-sitekey="k"/);
  assert.match(body, /<input id="email" name="email" type="email"/);
  assert.match(body, /name="consent"/);
  for (const f of ['name', 'phone', 'service', 'zip', 'sms_consent']) assert.doesNotMatch(body, new RegExp(`name="${f}"`), `apex must not show pilot field ${f}`);
  assert.match(r.headers.get('content-security-policy'), /frame-src https:\/\/challenges\.cloudflare\.com/);
  const fd = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', consent: 'yes', consent_version: 'v1', 'cf-turnstile-response': 'tok' })) fd.set(k, v);
  const p = await site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd }), ownerEnv(calls));
  assert.equal(p.status, 303);
  assert.equal(p.headers.get('location'), 'https://demo.com/?joined=1');
  const sent = JSON.parse(calls.at(-1).init.body);
  assert.equal(sent.email, 'a@example.com');
  assert.equal(sent.host, 'demo.com');
  for (const f of ['phone', 'service', 'zip', 'smsConsent']) assert.equal(sent[f], undefined, `apex signup carries no ${f}`);
  const out = await site.fetch(new Request('https://private.demo.com/lead-form'), ownerEnv());
  assert.equal(out.status, 302, 'pilot form stays owner-only');
  const cookie = await ownerCookie();
  const priv = await (await site.fetch(new Request('https://private.demo.com/lead-form', { headers: { cookie } }), ownerEnv())).text();
  for (const f of ['name', 'phone', 'service', 'zip', 'sms_consent']) assert.match(priv, new RegExp(`name="${f}"`), `private pilot field ${f}`);
});

test('privateForm owner host: signed-out is bounced, signed-in gets the form with Turnstile and a hub card', async () => {
  const site = createSite(pilot);
  const out = await site.fetch(new Request('https://private.demo.com/lead-form'), ownerEnv());
  assert.equal(out.status, 302);
  assert.equal(out.headers.get('location'), '/login');
  const cookie = await ownerCookie();
  const r = await site.fetch(new Request('https://private.demo.com/lead-form', { headers: { cookie } }), ownerEnv());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store, no-transform');
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /script-src 'nonce-[^']+' https:\/\/challenges\.cloudflare\.com/);
  assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com/);
  const body = await r.text();
  assert.match(body, /<form[^>]*id="lead"[^>]*action="\/api\/lead"[^>]*data-sitekey="k"/);
  for (const f of ['name', 'phone', 'service', 'zip', 'email', 'consent', 'sms_consent']) assert.match(body, new RegExp(`name="${f}"`), f);
  assert.match(body, /noindex/);
  assert.doesNotMatch(body, /Coming soon<\/p>/);
  const hub = await (await site.fetch(new Request('https://private.demo.com/', { headers: { cookie } }), ownerEnv())).text();
  assert.match(hub, /href="\/lead-form"/);
  assert.match(hub, /href="\/leads"/, 'leads card stays on a privateForm site');
  const plain = await (await createSite(base).fetch(new Request('https://private.demo.com/', { headers: { cookie } }), ownerEnv())).text();
  assert.doesNotMatch(plain, /lead-form/);
  const joined = await (await site.fetch(new Request('https://private.demo.com/lead-form?joined=1', { headers: { cookie } }), ownerEnv())).text();
  assert.match(joined, /Request received\./);
  assert.doesNotMatch(joined, /Lead sent|same routing and alerts/);
});

test('an explicit SMS decision cannot be skipped, duplicated or supplied by another field', async () => {
  const calls = [];
  const config = requireChoice => ({ ...pilot, leadForm: { ...pilot.leadForm,
    smsConsent: { ...pilot.leadForm.smsConsent, requireChoice } } });
  assert.ok(validateContent(config('true')).some(msg => msg.includes('requireChoice')));
  const site = createSite(config(true));
  const cookie = await ownerCookie();
  const origin = 'https://private.demo.com';
  const send = (body, accept = 'text/html') => site.fetch(new Request(origin + '/api/lead', {
    method: 'POST', body, headers: { cookie, accept },
  }), ownerEnv(calls));
  for (const [key, values] of [
    ['consent', []], ['consent', ['yes', 'no']], ['consent', ['yes', 'yes']],
    ['sms_consent', []], ['sms_consent', ['yes', 'no']], ['sms_consent', ['no', 'yes']],
    ['sms_consent', ['yes', 'yes']], ['sms_consent', ['no', 'no']], ['sms_consent', ['YES']],
  ]) {
    const body = leadFd();
    body.set('sms_consent', 'no');
    body.set('smsConsent', 'true');
    body.delete(key);
    for (const value of values) body.append(key, value);
    const json = await send(body, 'application/json');
    assert.equal(json.status, 400);
    assert.equal((await json.json()).error, key);
    const fallback = await send(body);
    assert.equal(fallback.status, 303);
    assert.equal(fallback.headers.get('location'), origin + '/lead-form?error=' + key + '#lead');
  }
  assert.equal(calls.length, 0);
  const html = await (await site.fetch(new Request(origin + '/lead-form?error=sms_consent', {
    headers: { cookie },
  }), ownerEnv())).text();
  assert.match(html, /role="alert"[^>]*>Choose Yes or No/);
  assert.equal(html.match(/name="sms_consent"[^>]*aria-invalid="true"/g)?.length, 2);
  for (const answer of ['no', 'yes']) {
    const body = leadFd();
    body.set('sms_consent', answer);
    const result = await send(body);
    assert.equal(result.status, 303);
    assert.equal(result.headers.get('location'), origin + '/lead-form?joined=1');
    const payload = JSON.parse(calls.at(-1).init.body);
    assert.equal(payload.smsConsent, answer === 'yes' ? true : undefined);
    assert.equal(payload.smsConsentVersion, answer === 'yes' ? 'sms-v1' : undefined);
  }
});

test('privateForm intake: owner session required, then the same lead pipeline (source and host set server-side)', async () => {
  const calls = [];
  const site = createSite(pilot);
  const anon = await site.fetch(new Request('https://private.demo.com/api/lead', { method: 'POST', body: leadFd(), headers: { accept: 'application/json' } }), ownerEnv(calls));
  assert.equal(anon.status, 401);
  assert.equal(calls.length, 0);
  const cookie = await ownerCookie();
  const ok = await site.fetch(new Request('https://private.demo.com/api/lead', { method: 'POST', body: leadFd(), headers: { accept: 'application/json', cookie, 'cf-connecting-ip': '1.2.3.4' } }), ownerEnv(calls));
  assert.equal(ok.status, 200);
  const sent = JSON.parse(calls.at(-1).init.body);
  assert.equal(sent.source, 'demo');
  assert.equal(sent.host, 'private.demo.com');
  assert.equal(sent.siteKey, 'k');
  assert.equal(sent.token, 'tok');
  assert.equal(sent.phone, '+12025550143');
  assert.equal(sent.service, 'Other');
  assert.equal(sent.zip, '90210');
  assert.ok(calls.at(-1).url.endsWith('/lead'));
  const noJs = await site.fetch(new Request('https://private.demo.com/api/lead', { method: 'POST', body: leadFd(), headers: { cookie } }), ownerEnv(calls));
  assert.equal(noJs.status, 303);
  assert.equal(noJs.headers.get('location'), 'https://private.demo.com/lead-form?joined=1');
  const bad = leadFd(); bad.set('zip', 'abc');
  const err = await site.fetch(new Request('https://private.demo.com/api/lead', { method: 'POST', body: bad, headers: { cookie } }), ownerEnv(calls));
  assert.equal(err.headers.get('location'), 'https://private.demo.com/lead-form?error=zip#lead');
  assert.equal((await site.fetch(new Request('https://private.demo.com/api/lead', { method: 'POST', body: leadFd(), headers: { cookie } }), { LEADS: fakeLeads() })).status, 401, 'fails closed without owner config');
});

test('privateForm is rejected with ownerMount or apexOwner (the form path needs the default owner layout)', () => {
  assert.throws(() => createSite(pilot, undefined, { ownerMount: '/owner' }), /privateForm/);
  assert.throws(() => createSite(pilot, undefined, { apexOwner: true }), /privateForm/);
});
