// createTenant wires GreenPut onto BaseNative's createSite (ADR 0008 P3):
// consent version, footer credit, lead routes and dl-leads passkey storage come
// from GreenPut; BaseNative alone serves none of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSite } from '@duganlabs/basenative/site';
import { createTenant } from '../src/tenant.js';
import { CONSENT_VERSION } from '../src/consent.js';
import { CREDIT_TEXT } from '../src/footer.js';

const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const env = { TURNSTILE_SITE_KEY: '1x00000000000000000000AA' };
const credit = '<small class="attrib">Built on <a href="https://basenative.com">BaseNative</a>, Grown on <a href="https://greenput.com">GreenPut</a></small>';

test('tenant landing stamps the GreenPut consent version and the footer credit', async () => {
  const html = await (await createTenant(base).fetch(new Request('https://demo.com/'), env)).text();
  assert.equal(CONSENT_VERSION, 'v2');
  assert.match(html, new RegExp(`name="consent_version" value="${CONSENT_VERSION}"`));
  assert.equal(CREDIT_TEXT, 'Built on BaseNative, Grown on GreenPut');
  assert.match(html, /A <a href="https:\/\/duganlabs\.com">DuganLabs<\/a> project<small class="attrib gp-badge"[^>]*>/);
  assert.match(html, /Grown on <a href="https:\/\/greenput\.com\/\?utm_source=demo\.com/);});

test('createTenant validates content and keeps the privateForm layout rule', () => {
  assert.throws(() => createTenant({ ...base, domain: '' }), /domain/);
  assert.throws(() => createTenant({ ...base, form: false, privateForm: true, leadForm: { fields: [] } }, null, { ownerMount: '/owner' }));
});

test('BaseNative createSite alone: no credit, no lead intake, no LEADS traffic', async () => {
  const calls = [];
  const LEADS = { fetch: async (u) => { calls.push(String(u)); return new Response('{}'); } };
  const site = createSite({ ...base, consentVersion: 'v1' });
  const html = await (await site.fetch(new Request('https://demo.com/'), { ...env, LEADS })).text();
  assert.doesNotMatch(html, /class="attrib"|GreenPut/);
  const fd = new FormData(); fd.set('email', 'a@example.com');
  const res = await site.fetch(new Request('https://demo.com/api/lead', { method: 'POST', body: fd }), { ...env, LEADS });
  assert.equal(res.status, 404);
  assert.equal((await site.fetch(new Request('https://demo.com/b/abcdefghijklmnop'), { ...env, LEADS })).status, 404);
  assert.equal(calls.length, 0);
});

test('passkey auth without a store names the host-supplied store label, never values', async () => {
  const req = () => new Request('https://private.demo.com/api/auth/login/options', { method: 'POST', body: '{}' });
  const plain = await (await createSite({ ...base }).fetch(req(), { OWNER_EMAILS: 'o@example.com', OWNER_AUTH_SECRET: 'x'.repeat(32) })).text();
  assert.match(plain, /passkey store/);
  const tenant = await (await createTenant(base).fetch(req(), { OWNER_EMAILS: 'o@example.com', OWNER_AUTH_SECRET: 'x'.repeat(32) })).text();
  assert.match(tenant, /LEADS \(service binding\)/);
  assert.doesNotMatch(tenant, /o@example\.com|xxxx/);
});
