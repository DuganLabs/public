// Consent v2 on the tenant site (Warren, Dec 14): consent lives in the checkbox, and the exact text dl-leads hashes is the
// text the visitor sees; the verification step is a 6-digit code entered at /verify.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTenant } from '../src/tenant.js';
import { CONSENT_VERSION, consentStatement, renderedConsent } from '../src/consent.js';

const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const doiContent = { ...base, signup: { enabled: true, doubleOptIn: { enabled: true } } };
const env = (LEADS) => ({ LEADS, TURNSTILE_SITE_KEY: 'k' });
const leads = (reply) => ({ calls: [], async fetch(url, init) { this.calls.push({ url: String(url), body: JSON.parse(init.body) }); return new Response(JSON.stringify(reply)); } });
const visibleConsent = (html) => html.match(/<span class="consent-text">([\s\S]*?)<\/span>/)[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

test('the checkbox shows the complete v2 consent statement, and that exact text is what dl-leads receives', async () => {
  assert.equal(CONSENT_VERSION, 'v2');
  const site = createTenant(base);
  const html = await (await site.fetch(new Request('https://demo.com/'), env(leads({})))).text();
  assert.equal(visibleConsent(html), renderedConsent(base));
  assert.match(renderedConsent(base), /^Yes, email me news and updates about Demo from demo\.com\. I can unsubscribe at any time with the link in every email\. See our Privacy policy\.$/);
  assert.match(html, /See our <a href="\/privacy">Privacy policy<\/a>\./);
  assert.match(consentStatement({ ...base, todo: true }), /including when it launches/);
  const l = leads({ ok: true });
  const fd = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', consent: 'yes', consent_version: 'forged', 'cf-turnstile-response': 'tok' })) fd.set(k, v);
  await site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd, headers: { accept: 'application/json' } }), env(l));
  assert.equal(l.calls[0].body.consentText, visibleConsent(html));
  assert.equal(l.calls[0].body.consentVersion, 'v2', 'the browser cannot choose the consent version');
});

test('/verify takes the 6-digit code and confirms through dl-leads; a wrong code re-shows the form', async () => {
  const site = createTenant(doiContent);
  const get = await site.fetch(new Request('https://demo.com/verify'), env(leads({})));
  assert.equal(get.status, 200);
  const page = await get.text();
  assert.match(page, /autocomplete="one-time-code"/);
  assert.match(page, /inputmode="numeric" pattern=" \*\(\?:\[0-9\] \*\)\{6\}"/);
  const post = (l, code) => { const fd = new FormData(); fd.set('email', 'A@Example.com '); fd.set('code', code); return site.fetch(new Request('https://demo.com/verify', { method: 'POST', body: fd, headers: { 'cf-connecting-ip': '1.2.3.4' } }), env(l)); };
  const good = leads({ ok: true, state: 'confirmed' });
  const r = await post(good, '123 456');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /You&#39;re confirmed|You're confirmed/);
  assert.equal(good.calls[0].url, 'https://leads.internal/doi/code');
  assert.deepEqual([good.calls[0].body.email, good.calls[0].body.code, good.calls[0].body.source, good.calls[0].body.ip], ['a@example.com', '123456', 'demo', '1.2.3.4']);
  const bad = await post(leads({ ok: false, code: 'invalid' }), '000000');
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /That code does not match/);
  assert.equal((await post(leads({ ok: false, code: 'rate' }), '000000')).status, 429);
  const off = await createTenant(base).fetch(new Request('https://demo.com/verify'), env(leads({})));
  assert.equal(off.status, 404, 'no code step while double opt-in is off');
});

test('verification recovery identifies the field or service issue without repeating the code', async () => {
  const site = createTenant(doiContent);
  const post = async (binding, email, code, status, field, expected) => {
    const res = await site.fetch(new Request('https://demo.com/verify', {
      method: 'POST', body: new URLSearchParams({ email, code }),
    }), env(binding));
    assert.equal(res.status, status);
    assert.match(res.headers.get('cache-control'), /no-store/);
    const html = await res.text();
    const form = html.match(/<form id="verify"[^]*?<\/form>/)[0];
    assert.match(form, expected);
    assert.match(form, /id="v-status"[^>]*role="alert"/);
    assert.doesNotMatch(form.match(/<input id="v-code"[^>]*>/)[0], /value=/);
    assert.match(html.replace(/<svg\b[^]*?<\/svg>/g, ''), /href="\/"[^>]*>Start signup again/);
    for (const name of ['email', 'code']) {
      const input = form.match(new RegExp('<input id="v-' + name + '"[^>]*>'))[0];
      assert.equal(input.includes('aria-invalid="true"'), name === field);
      assert.equal(input.includes('autofocus'), name === field);
      assert.equal(input.includes('aria-describedby="v-status"'), !field || name === field);
    }
  };
  const address = 'visitor@example.com';
  const unused = leads({});
  await post(unused, 'not-an-address', '123456', 400, 'email', /valid email/);
  await post(unused, address, '123 45', 400, 'code', /all 6 digits/);
  await post(unused, address, '1234567', 400, 'code', /all 6 digits/);
  assert.equal(unused.calls.length, 0);
  await post(leads({ ok:false, code:'invalid' }), address, '123456', 400, 'code', /does not match/);
  await post(leads({ ok:false, code:'rate' }), address, '123456', 429, null, /Too many attempts/);
  for (const fetch of [async () => { throw Error('offline'); }, async () => new Response('{}', { status:503 })]) {
    await post({ fetch }, address, '123456', 502, null, /could not confirm/);
  }
});

test('an expired issuance offers a fresh signup without an unusable code field', async () => {
  const expired = leads({ ok:false, code:'expired' });
  const res = await createTenant(doiContent).fetch(new Request('https://demo.com/verify', {
    method:'POST', body:new URLSearchParams({ email:'visitor@example.com', code:'234567' }),
  }), env(expired));
  const body = await res.text();
  assert.equal(res.status, 400);
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.match(body, /Request a new code/);
  assert.match(body, /href="\/"[^>]*>Start signup again/);
  assert.doesNotMatch(body, /<form|visitor@example|234567/);
  assert.equal(expired.calls.length, 1);
});

test('the joined note of a double opt-in tenant carries the code entry form', async () => {
  const html = await (await createTenant(doiContent).fetch(new Request('https://demo.com/?joined=1'), env(leads({})))).text();
  assert.match(html, /We emailed you a 6-digit code/);
  assert.match(html, /<form id="verify"[^>]*action="\/verify"/);
});
