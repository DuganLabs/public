// One-click unsubscribe on the tenant site (T23): RFC 8058 POST, GET-safe landing page, resubscribe through double opt-in,
// the suppression guard on the mail path, no scripts or trackers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTenant } from '../src/tenant.js';
import { memoryMailer } from '../src/doi.js';

const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const content = { ...base, signup: { enabled: true, doubleOptIn: { enabled: true } } };
const U = 'unsubtokenunsubtoken.sig';

const leads = ({ reply = { ok: true }, suppressed = false, checkStatus = 200 } = {}) => ({
  calls: [], checks: [],
  async fetch(url, init) {
    const body = JSON.parse(init.body);
    if (String(url).endsWith('/suppression/check')) { this.checks.push(body.email); return new Response(JSON.stringify({ suppressed }), { status: checkStatus }); }
    this.calls.push({ url: String(url), body });
    return new Response(JSON.stringify(typeof reply === 'function' ? reply(body) : reply));
  },
});
const go = (site, l, path, { method = 'GET', body, headers = {} } = {}) => site.fetch(new Request('https://demo.com' + path, { method, body, headers }), { LEADS: l, TURNSTILE_SITE_KEY: 'k' });
const signup = (site, l) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', consent: 'yes', consent_version: 'v1', 'cf-turnstile-response': 'tok' })) fd.set(k, v);
  return site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd, headers: { accept: 'application/json' } }), { LEADS: l, TURNSTILE_SITE_KEY: 'k' });
};
const site = (mailer = memoryMailer()) => createTenant(content, undefined, { mailer });

test('the confirmation mail carries the one-click unsubscribe link and RFC 8058 headers', async () => {
  const mailer = memoryMailer();
  const l = leads({ reply: { ok: true, doi: { token: 'abcdefghijklmnop.sig', unsub: U, email: 'a@example.com', code: '123456', codeTtlMinutes: 15 } } });
  assert.deepEqual(await (await signup(site(mailer), l)).json(), { ok: true });
  const m = mailer.sent[0];
  assert.equal(m.headers['List-Unsubscribe'], '<https://demo.com/unsubscribe/' + U + '>');
  assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.doesNotMatch(m.text, /Unsubscribe/, 'the code email has the headers only, no marketing footer');
  assert.deepEqual(l.checks, ['a@example.com'], 'suppression is checked right before the send');
});

test('no mail goes out for a suppressed address, and the visitor sees the identical answer', async () => {
  const mailer = memoryMailer();
  const l = leads({ suppressed: true, reply: { ok: true, doi: { token: 'abcdefghijklmnop.sig', unsub: U, email: 'a@example.com', code: '123456', codeTtlMinutes: 15 } } });
  assert.deepEqual(await (await signup(site(mailer), l)).json(), { ok: true });
  assert.equal(mailer.sent.length, 0);
});

test('a failing suppression check sends nothing and is an error, never "check your inbox"', async () => {
  const mailer = memoryMailer();
  const l = leads({ checkStatus: 500, reply: { ok: true, doi: { token: 'abcdefghijklmnop.sig', unsub: U, email: 'a@example.com', code: '123456', codeTtlMinutes: 15 } } });
  assert.equal((await (await signup(site(mailer), l)).json()).error, 'server');
  assert.equal(mailer.sent.length, 0);
});

test('a token without an unsubscribe link is never mailed', async () => {
  const mailer = memoryMailer();
  const l = leads({ reply: { ok: true, doi: { token: 'abcdefghijklmnop.sig', email: 'a@example.com', code: '123456', codeTtlMinutes: 15 } } });
  assert.equal((await (await signup(site(mailer), l)).json()).error, 'server');
  assert.equal(mailer.sent.length, 0);
});

test('RFC 8058: a POST with List-Unsubscribe=One-Click unsubscribes with no page and returns 200', async () => {
  const l = leads({ reply: { ok: true, state: 'unsubscribed', site: 'demo' } });
  const res = await go(site(), l, '/unsubscribe/' + U, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'OK');
  assert.match(res.headers.get('content-type'), /text\/plain/);
  assert.equal(l.calls[0].url, 'https://leads.internal/unsubscribe');
  assert.equal(l.calls[0].body.act, true);
  assert.equal(l.calls[0].body.token, U);
  const bad = await go(site(), leads({ reply: { ok: false, code: 'invalid' } }), '/unsubscribe/' + U, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(bad.status, 404);
});

test('GET only describes: a one-button confirm page, nothing is unsubscribed', async () => {
  const l = leads({ reply: { ok: true, state: 'ready', site: 'demo' } });
  const res = await go(site(), l, '/unsubscribe/' + U);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.equal(l.calls[0].body.act, false);
  assert.match(html, /Unsubscribe from Demo\?/);
  assert.equal(html.match(/<form method="post"/g).length, 1);
  assert.match(html, /action="\/unsubscribe\/unsubtokenunsubtoken\.sig"/);
  assert.match(html, /href="\/privacy"/);
});

test('the button POST shows "You\'re unsubscribed from <site>" with Resubscribe and the privacy link; no scripts or third parties', async () => {
  const l = leads({ reply: { ok: true, state: 'unsubscribed', site: 'demo' } });
  const res = await go(site(), l, '/unsubscribe/' + U, { method: 'POST' });
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /You(&#39;|')re unsubscribed from Demo/);
  assert.match(html, /action="\/unsubscribe\/unsubtokenunsubtoken\.sig\/resubscribe"/);
  assert.match(html, />Resubscribe</);
  assert.match(html, /href="\/privacy"/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<img/i);
  assert.doesNotMatch(html, /https?:\/\/(?!demo\.com)[^"'\s<>]+/i.source.length ? /src="https?:\/\/(?!demo\.com)/ : /x^/);
  assert.equal(html.includes('turnstile'), false);
});

test('an invalid link is a 404 page with no button; an unreachable service is a 502', async () => {
  const res = await go(site(), leads({ reply: { ok: false, code: 'invalid' } }), '/unsubscribe/' + U);
  assert.equal(res.status, 404);
  assert.doesNotMatch(await res.text(), /<form method="post"/);
  const down = await go(site(), { fetch: async () => { throw new Error('x'); } }, '/unsubscribe/' + U);
  assert.equal(down.status, 502);
});

test('Resubscribe runs the full double opt-in: a confirmation mail, never a silent re-add; same answer when nothing is sent', async () => {
  const mailer = memoryMailer();
  const l = leads({ reply: { ok: true, doi: { token: 'newtokennewtoken1.sig', unsub: U, email: 'a@example.com', code: '123456', codeTtlMinutes: 15 } } });
  const res = await go(site(mailer), l, '/unsubscribe/' + U + '/resubscribe', { method: 'POST' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Check your inbox/);
  assert.equal(l.calls[0].body.resubscribe, true);
  assert.match(mailer.sent[0].text, /\/confirm\/newtokennewtoken1\.sig/);
  const none = memoryMailer();
  const res2 = await go(site(none), leads({ reply: { ok: true } }), '/unsubscribe/' + U + '/resubscribe', { method: 'POST' });
  assert.match(await res2.text(), /Check your inbox/);
  assert.equal(none.sent.length, 0);
  const limited = await go(site(none), leads({ reply: { ok: false, code: 'rate' } }), '/unsubscribe/' + U + '/resubscribe', { method: 'POST' });
  assert.equal(limited.status, 429);
});

test('GET on /resubscribe does nothing, and the routes do not exist for a tenant without double opt-in', async () => {
  const l = leads();
  assert.equal((await go(site(), l, '/unsubscribe/' + U + '/resubscribe')).status, 404);
  const plain = createTenant({ ...base, signup: { enabled: true } });
  assert.equal((await go(plain, l, '/unsubscribe/' + U)).status, 404);
  assert.equal(l.calls.length, 0);
});
