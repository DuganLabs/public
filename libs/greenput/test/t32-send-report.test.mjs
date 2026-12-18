// T32 (greenput F29): the tenant site reports each real confirmation email outcome to dl-leads (POST /mail-sent).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTenant } from '../src/tenant.js';
import { memoryMailer } from '../src/doi.js';

const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const doiContent = { ...base, signup: { enabled: true, doubleOptIn: { enabled: true, ttlDays: 7 } } };
const issued = { ok: true, doi: { token: 'abcdefghijklmnop.sig', unsub: 'unsubscribe.sig', email: 'a@example.com', code: '123456', codeTtlMinutes: 15 } };

const leads = () => ({
  reports: [],
  async fetch(url, init) {
    const body = JSON.parse(init.body);
    if (String(url).endsWith('/suppression/check')) return new Response(JSON.stringify({ suppressed: false }));
    if (String(url).endsWith('/mail-sent')) { this.reports.push(body); return new Response(JSON.stringify({ ok: true })); }
    return new Response(JSON.stringify(issued));
  },
});
const form = () => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', consent: 'yes', consent_version: 'v1', 'cf-turnstile-response': 'tok' })) fd.set(k, v);
  return fd;
};
const signup = (site, l) => site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: form(), headers: { accept: 'application/json', 'cf-connecting-ip': '1.2.3.4' } }), { LEADS: l, TURNSTILE_SITE_KEY: 'k' });

test('a successful confirmation email reports sent, with the domain only', async () => {
  const l = leads();
  await signup(createTenant(doiContent, undefined, { mailer: memoryMailer() }), l);
  assert.deepEqual(l.reports, [{ result: 'sent', domain: 'demo.com', source: 'demo' }]);
});

test('a failed confirmation email reports failed (a flow error)', async () => {
  const l = leads();
  await signup(createTenant(doiContent, undefined, { mailer: { send: async () => ({ success: false, error: 'E_PROVIDER' }) } }), l);
  assert.deepEqual(l.reports.map((r) => r.result), ['failed']);
  const t = leads();
  await signup(createTenant(doiContent, undefined, { mailer: { send: async () => { throw new Error('down'); } } }), t);
  assert.deepEqual(t.reports.map((r) => r.result), ['failed']);
});

test('an inert mailer (no sender configured) attempted no send and reports nothing', async () => {
  const l = leads();
  await signup(createTenant(doiContent, undefined, {}), l);
  assert.deepEqual(l.reports, []);
});
