// Every apex takes the email signup (Dec 14, 2026 fix: hipowerinc.com and theduganhouse.com had none).
// Each of the 11 sites is loaded from its real Worker entry (apps/<site>/src/index.js, what the
// deploy bundles) with its production TURNSTILE_SITE_KEY from wrangler.toml. The apex must render
// form#lead -> /api/lead with an email input, consent and a sitekey whose Turnstile widget allows the
// host (libs/greenput/src/signup.js TURNSTILE_WIDGETS), and a no-JS POST must answer 303 /?joined=1 after
// going through the real dl-leads Worker (services/leads) with siteverify and D1 stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { sitekeyAllows } from '../src/signup.js';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const SITES = ['basenative/www', 'boxsized/www', 'duganlabs/www', 'greenput', 'hipowerinc/www', 'pendingbusiness/www', 't4bs/www', 'theduganhouse/www', 'visitnorthwood/www', 'warrendugan/www', 'warrenmd/www'];
const root = new URL('../../../', import.meta.url);
const prodSitekey = (app) => readFileSync(new URL('apps/' + app + '/wrangler.toml', root), 'utf8').split(/^\[env\./m)[0].match(/^TURNSTILE_SITE_KEY\s*=\s*"([^"]+)"/m)?.[1];

// The real dl-leads Worker behind the LEADS binding, with D1 and siteverify stubbed.
async function leadsBinding(sitekey) {
  const leads = (await import('../../../services/leads/src/index.js')).default;
  const inserts = [];
  const verified = [];
  const DB = { prepare: (sql) => ({ bind: (...args) => ({
    run: async () => { if (/INSERT INTO leads/.test(sql)) inserts.push(args); return { meta: { changes: 1, last_row_id: inserts.length } }; },
    first: async () => ({ n: 0 }),
    all: async () => ({ results: [] }),
  }) }) };
  const env = { TURNSTILE_SECRETS: JSON.stringify({ [sitekey]: 'stub-secret' }), IP_SALT: 'test', DB };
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

for (const app of SITES) {
  test(app + ': apex renders form#lead with email + allowed sitekey, and POST /api/lead -> 303 through dl-leads', async () => {
    const content = JSON.parse(readFileSync(new URL('apps/' + app + '/content.json', root), 'utf8'));
    const host = content.domain;
    const sitekey = prodSitekey(app);
    assert.ok(sitekey, 'production TURNSTILE_SITE_KEY set');
    assert.ok(sitekeyAllows(sitekey, host), sitekey + ' is not a widget that allows ' + host);
    const worker = (await import(new URL('apps/' + app + '/src/index.js', root).href)).default;
    const LEADS = await leadsBinding(sitekey);
    const env = { TURNSTILE_SITE_KEY: sitekey, LEADS, OWNER_EMAILS: 'owner@example.com' };
    const r = await worker.fetch(new Request('https://' + host + '/'), env, { waitUntil() {} });
    assert.equal(r.status, 200);
    const html = await r.text();
    const form = html.match(/<form[^>]*\bid="lead"[^>]*>[\s\S]*?<\/form>/)?.[0];
    assert.ok(form, 'form#lead on the apex');
    assert.match(form, /action="\/api\/lead"/);
    assert.equal(form.match(/data-sitekey="([^"]*)"/)?.[1], sitekey);
    assert.match(form, /<input[^>]*name="email"[^>]*type="email"/);
    assert.match(form, /name="consent"/);
    for (const f of ['phone', 'service', 'zip', 'sms_consent']) assert.doesNotMatch(form, new RegExp('name="' + f + '"'), 'apex shows no pilot field ' + f);
    assert.match(r.headers.get('content-security-policy') ?? '', /frame-src[^;]*https:\/\/challenges\.cloudflare\.com/);

    const fd = new FormData();
    for (const [k, v] of Object.entries({ email: 'synthetic+' + content.source + '@duganlabs.com', consent: 'yes', consent_version: form.match(/name="consent_version" value="([^"]+)"/)?.[1] ?? '', 'cf-turnstile-response': 'stub-token' })) fd.set(k, v);
    const p = await worker.fetch(new Request('https://' + host + '/api/lead', { method: 'POST', body: fd, headers: { 'cf-connecting-ip': '192.0.2.1' } }), env, { waitUntil() {} });
    assert.equal(p.status, 303);
    assert.equal(p.headers.get('location'), 'https://' + host + '/?joined=1');
    assert.deepEqual(LEADS.verified, [{ secret: 'stub-secret', response: 'stub-token' }], 'dl-leads verified with the secret for this host\'s sitekey');
    assert.equal(LEADS.inserts.length, 1, 'one row written to dl-leads');
    assert.equal(LEADS.inserts[0][3], content.source, 'source set server-side');
    assert.equal(LEADS.inserts[0][4], host);
    assert.equal(LEADS.pending.length, 1, 'only the new-lead webhook ping: an email signup is never routed to a contractor');

    const bad = new FormData();
    bad.set('email', 'x@example.com'); bad.set('consent', 'yes'); bad.set('cf-turnstile-response', 'wrong');
    const v = await worker.fetch(new Request('https://' + host + '/api/lead', { method: 'POST', body: bad }), env, { waitUntil() {} });
    assert.equal(v.status, 303);
    assert.equal(v.headers.get('location'), 'https://' + host + '/?error=verify#lead');
    assert.equal(LEADS.inserts.length, 1, 'a failed Turnstile check writes nothing');
  });
}
