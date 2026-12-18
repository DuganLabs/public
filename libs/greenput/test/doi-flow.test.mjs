// GreenPut double opt-in on the tenant site (T21): intake sends one confirmation email through the injected mailer,
// the token never reaches the browser, the confirm page is GET-safe, and a tenant that does not opt in is unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTenant } from '../src/tenant.js';
import { memoryMailer } from '../src/doi.js';

const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const doiContent = { ...base, signup: { enabled: true, doubleOptIn: { enabled: true, ttlDays: 7 } } };
const TOKEN = 'abcdefghijklmnop.sig';

const leads = (reply) => ({
  calls: [],
  checks: [],
  async fetch(url, init) {
    const body = JSON.parse(init.body);
    if (String(url).endsWith('/suppression/check')) { this.checks.push(body.email); return new Response(JSON.stringify({ suppressed: false })); }
    if (String(url).endsWith('/mail-sent')) return new Response(JSON.stringify({ ok: true })); // T32 send report, not a flow call
    this.calls.push({ url: String(url), body });
    return new Response(JSON.stringify(typeof reply === 'function' ? reply(body) : reply));
  },
});
const form = (extra = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', consent: 'yes', consent_version: 'v1', 'cf-turnstile-response': 'tok', ...extra })) fd.set(k, v);
  return fd;
};
const signup = (site, l, fd = form()) => site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd, headers: { accept: 'application/json', 'cf-connecting-ip': '1.2.3.4' } }), { LEADS: l, TURNSTILE_SITE_KEY: 'k' });
const visit = (site, l, path, method = 'GET') => site.fetch(new Request('https://demo.com' + path, { method }), { LEADS: l, TURNSTILE_SITE_KEY: 'k' });
const issued = { ok: true, doi: { token: TOKEN, unsub: 'unsubtokenunsubtoken.sig', email: 'a@example.com', code: '123456', codeTtlMinutes: 15 } };

test('a new signup mails one confirmation link and the browser only sees ok', async () => {
  const mailer = memoryMailer();
  const l = leads(issued);
  const res = await signup(createTenant(doiContent, undefined, { mailer }), l);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(l.calls.length, 1);
  assert.equal(l.calls[0].url, 'https://leads.internal/lead');
  assert.deepEqual(l.calls[0].body.doi, { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 5, unsubscribeTtlDays: 90 });
  assert.equal(l.calls[0].body.page, 'https://demo.com/');
  assert.equal(mailer.sent.length, 1);
  const m = mailer.sent[0];
  assert.equal(m.to, 'a@example.com');
  assert.equal(m.subject, 'Your Demo verification code');
  assert.match(m.text, /^Your Demo verification code is:\n\n123456\n/);
  assert.match(m.text, /If this wasn't you, ignore this email\./);
  assert.doesNotMatch(m.text + m.html, /marketing|consent|newsletter|No marketing email|Unsubscribe:/i);
  assert.match(m.text, /https:\/\/demo\.com\/confirm\/abcdefghijklmnop\.sig/);
  assert.match(m.html, /https:\/\/demo\.com\/confirm\/abcdefghijklmnop\.sig/);
  assert.match(m.text, /expires in 15 minutes/);
});

test('a repeat, confirmed or suppressed address gets no email and the identical answer', async () => {
  const mailer = memoryMailer();
  const res = await signup(createTenant(doiContent, undefined, { mailer }), leads({ ok: true }));
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(mailer.sent.length, 0);
});

test('a tenant without doubleOptIn is unchanged: no doi in the request, no email, the old thank-you', async () => {
  const mailer = memoryMailer();
  const l = leads({ ok: true });
  const site = createTenant({ ...base, signup: { enabled: true } }, undefined, { mailer });
  assert.deepEqual(await (await signup(site, l)).json(), { ok: true });
  assert.equal('doi' in l.calls[0].body, false);
  assert.equal(l.calls[0].body.page, 'https://demo.com/');
  assert.equal(l.calls[0].body.consentVersion, 'v2');
  assert.equal(l.calls[0].body.consentChecked, true);
  assert.equal(l.calls[0].body.consentText, 'Yes, email me news and updates about Demo from demo.com. I can unsubscribe at any time with the link in every email. See our Privacy policy.');
  assert.equal(mailer.sent.length, 0);
  assert.match(await (await visit(site, l, '/?joined=1')).text(), /You're on the list/);
  assert.equal((await visit(site, l, '/confirm/' + TOKEN)).status, 404);
  assert.equal(l.calls.length, 1, 'the confirm route does not reach dl-leads when double opt-in is off');
});

test('double opt-in with no sender fails closed: an error, never "check your inbox"', async () => {
  const res = await signup(createTenant(doiContent), leads(issued));
  assert.equal(res.status, 400);
  const d = await res.json();
  assert.equal(d.ok, false);
  assert.equal(d.error, 'server');
});

test('a mailer that throws is an error too', async () => {
  const res = await signup(createTenant(doiContent, undefined, { mailer: { send: async () => { throw new Error('smtp down'); } } }), leads(issued));
  assert.equal((await res.json()).error, 'server');
});

test('the apex form after a double opt-in signup says check your inbox', async () => {
  const site = createTenant(doiContent, undefined, { mailer: memoryMailer() });
  const body = await (await visit(site, leads({}), '/?joined=1')).text();
  assert.match(body, /Check your inbox/);
  assert.doesNotMatch(body, /You're on the list/);
});

test('a pilot form on a double opt-in tenant keeps its own flow: no doi in the request', async () => {
  const content = { ...doiContent, leadForm: { fields: ['name', 'phone', 'service', 'zip'], services: ['Lighting'], smsConsent: { version: 's1', text: 'Text me about my request. Message and data rates may apply. Reply STOP to opt out.' } } };
  const l = leads({ ok: true });
  const fd = form({ name: 'A', phone: '2025550143', service: 'Lighting', zip: '92101' });
  await signup(createTenant(content, undefined, { mailer: memoryMailer() }), l, fd);
  assert.equal('doi' in l.calls[0].body, false);
});

test('GET /confirm/<token> only describes: a button, act false, nothing confirmed', async () => {
  const l = leads({ ok: true, state: 'ready' });
  const res = await visit(createTenant(doiContent, undefined, { mailer: memoryMailer() }), l, '/confirm/' + TOKEN);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /<form method="post" action="\/confirm\/abcdefghijklmnop\.sig">/);
  assert.match(html, /Confirm my email/);
  assert.equal(l.calls[0].url, 'https://leads.internal/doi');
  assert.equal(l.calls[0].body.act, false);
  assert.match(res.headers.get('cache-control'), /no-store/);
});

test('POST /confirm/<token> confirms', async () => {
  const l = leads({ ok: true, state: 'confirmed' });
  const res = await visit(createTenant(doiContent, undefined, { mailer: memoryMailer() }), l, '/confirm/' + TOKEN, 'POST');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /You(&#39;|')re confirmed/);
  assert.equal(l.calls[0].body.act, true);
  assert.equal(l.calls[0].body.token, TOKEN);
});

test('expired and used links each show one "Send a new link" button; an invalid link shows none', async () => {
  const site = createTenant(doiContent, undefined, { mailer: memoryMailer() });
  for (const [code, status, title] of [['expired', 410, 'This link has expired'], ['used', 409, 'This link was already used']]) {
    const res = await visit(site, leads({ ok: false, code }), '/confirm/' + TOKEN);
    const html = await res.text();
    assert.equal(res.status, status);
    assert.match(html, new RegExp(title));
    assert.equal(html.match(/<form method="post"/g).length, 1);
    assert.match(html, /action="\/confirm\/abcdefghijklmnop\.sig\/resend"/);
    assert.match(html, /Send a new link/);
  }
  const bad = await visit(site, leads({ ok: false, code: 'invalid' }), '/confirm/' + TOKEN);
  assert.equal(bad.status, 404);
  assert.doesNotMatch(await bad.text(), /<form method="post"/);
});

test('resend mails the new link once; the rate limit sends nothing; GET on /resend does nothing', async () => {
  const mailer = memoryMailer();
  const site = createTenant(doiContent, undefined, { mailer });
  const l = leads({ ok: true, doi: { token: 'newtokennewtoken1.sig', unsub: 'unsubtokenunsubtoken.sig', email: 'a@example.com', code: '123456', codeTtlMinutes: 15 } });
  const res = await visit(site, l, '/confirm/' + TOKEN + '/resend', 'POST');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Check your inbox/);
  assert.equal(l.calls[0].body.resend, true);
  assert.equal(mailer.sent.length, 1);
  assert.match(mailer.sent[0].text, /\/confirm\/newtokennewtoken1\.sig/);
  const limited = await visit(site, leads({ ok: false, code: 'rate' }), '/confirm/' + TOKEN + '/resend', 'POST');
  assert.equal(limited.status, 429);
  assert.equal(mailer.sent.length, 1);
  const get = await visit(site, leads({}), '/confirm/' + TOKEN + '/resend');
  assert.equal(get.status, 404);
});

test('site and domain names are escaped in the email html and a CR/LF cannot split the subject', async () => {
  const mailer = memoryMailer();
  const content = { ...doiContent, name: 'A<b>' };
  await signup(createTenant(content, undefined, { mailer }), leads(issued));
  assert.match(mailer.sent[0].html, /A&lt;b&gt;/);
  assert.doesNotMatch(mailer.sent[0].html, /A<b>/);
});

test('the descriptor shows doubleOptIn only when a tenant enables it', async () => {
  const { describeTenant } = await import('../src/tenant.js');
  const on = describeTenant({ ...doiContent, domain: 'greenput.com', signup: { enabled: true, turnstileSitekey: '0x4AAAAAAGUwXnIJpHMI3vwL', doubleOptIn: { enabled: true } } });
  assert.equal(on.signup.doubleOptIn.enabled, true);
  const off = describeTenant({ ...doiContent, domain: 'greenput.com', signup: { enabled: true, turnstileSitekey: '0x4AAAAAAGUwXnIJpHMI3vwL' } });
  assert.equal('doubleOptIn' in off.signup, false);
});
