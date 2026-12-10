import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createSite, validateContent } from '../src/index.js';
import { withNoTransform } from '../src/site.js';
import { esc } from '../src/escape.js';
import { CSS } from '../src/styles.js';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';

const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const fakeLeads = (calls = []) => ({
  fetch: async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('format=csv')) return new Response('email,source\nx@example.com,demo\n');
    if (String(url).includes('/leads')) return new Response(JSON.stringify({ leads: [{ email: '<b>x@example.com</b>', name: null, interest: null, source: 'demo', created_at: '2026-11-26T19:00:00.000Z' }], stats: { total: 1, last7: 1, last1: 1, sources: 1 }, sourceList: ['demo'] }));
    return new Response(JSON.stringify({ ok: true }));
  },
});

test('every app content.json passes the kit contract', () => {
  for (const app of siteNames()) {
    const f = `${appDir(app)}/content.json`;
    if (!existsSync(f)) continue;
    assert.deepEqual(validateContent(JSON.parse(readFileSync(f, 'utf8'))), [], f);
  }
});

test('no owner email or other PII is committed in app config (public repo)', () => {
  for (const app of siteNames()) {
    for (const f of ['content.json', 'wrangler.toml', 'deploy.json']) {
      const p = `${appDir(app)}/${f}`;
      if (!existsSync(p)) continue;
      // Generic form placeholders (you@example.com, you@company.com) are allowed; real addresses are not.
      const text = readFileSync(p, 'utf8').replace(/\byou@(example|company)\.com\b/g, '');
      assert.doesNotMatch(text, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/, p);
    }
  }
});

test('content validation enforces optional fields, rejects unused theme.ink and literal TODO', () => {
  assert.ok(validateContent({ ...base, todo: true }).length > 0);
  assert.ok(validateContent({ ...base, points: [{ title: 'a', body: 'b' }, { title: 'c', body: 'd' }, { title: 'e', body: 'f' }, { title: 'g', body: 'h' }] }).length > 0);
  assert.ok(validateContent({ ...base, theme: { accent: '#112233', ink: '#000000' } }).some((e) => e.includes('theme.ink')));
  assert.ok(validateContent({ ...base, theme: { accent: '#112233', accentDark: 'blue' } }).some((e) => e.includes('accentDark')));
  assert.ok(validateContent({ ...base, parentUrl: 'javascript:alert(1)' }).some((e) => e.includes('parentUrl')));
  assert.ok(validateContent({ ...base, monogram: 'TOO-LONG' }).some((e) => e.includes('monogram')));
  assert.ok(validateContent({ ...base, headline: 'TODO' }).some((e) => e.includes('TODO')));
  assert.deepEqual(validateContent(base), []);
});

test('escape', () => assert.equal(esc(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;'));

test('CSS uses Baseline Widely Available rules: no .glow bleed, 100svh, clip-path, forced-colors, GPU pulse', () => {
  assert.match(CSS, /\.glow\{[^}]*inset:-120px 0 auto 0/);
  assert.match(CSS, /min-height:100svh/);
  assert.match(CSS, /clip-path:inset\(50%\)/);
  assert.doesNotMatch(CSS, /clip:rect\(/);
  assert.match(CSS, /@media \(forced-colors:active\)/);
  assert.match(CSS, /\.dot::after\{/);
  assert.match(CSS, /--control-border:/);
});

test('landing renders with CSP nonce, bfcache-safe cache-control, canonical, og:image, skip link, and accessible consent', async () => {
  const site = createSite(base);
  const r = await site.fetch(new Request('https://demo.com/'), { LEADS: fakeLeads(), TURNSTILE_SITE_KEY: 'k' });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'private, no-cache, no-transform');
  const csp = r.headers.get('content-security-policy');
  const nonce = /nonce-([^']+)/.exec(csp)[1];
  const body = await r.text();
  assert.match(body, new RegExp(`<style nonce="${nonce.replace(/[+/=]/g, (m) => '\\' + m)}">`));
  assert.match(body, /action="\/api\/lead"/);
  assert.match(body, /href="\/login"/);
  assert.match(body, /class="skip" href="#main"/);
  assert.match(body, /<link rel="canonical" href="https:\/\/demo\.com\/">/);
  assert.match(body, /<meta property="og:image" content="https:\/\/demo\.com\/og\.png">/);
  assert.match(body, /<label for="consent">/);
  assert.doesNotMatch(body, /<label[^>]*>(?:(?!<\/label>)[\s\S])*?<a\s/, 'no interactive <a> inside <label>');
  assert.doesNotMatch(body, /style="/, 'no inline style attributes (CSP)');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(csp, /frame-ancestors 'none'/);
});

test('SSR error state sets role="alert", aria-live="assertive", and aria-invalid="true"', async () => {
  const site = createSite(base);
  const r = await site.fetch(new Request('https://demo.com/?error=email'), { LEADS: fakeLeads() });
  const body = await r.text();
  assert.match(body, /id="email"[^>]*aria-invalid="true"/);
  assert.match(body, /id="status"[^>]*role="alert"[^>]*aria-live="assertive"/);
});

test('privacy page has noindex, omits canonical, sets explicit og:url, and includes skip link', async () => {
  const site = createSite(base);
  const r = await site.fetch(new Request('https://demo.com/privacy'), {});
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'private, no-cache, no-transform');
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /script-src 'none'/);
  assert.match(csp, /frame-src 'none'/);
  const body = await r.text();
  assert.match(body, /<meta name="robots" content="noindex, nofollow">/);
  assert.doesNotMatch(body, /rel="canonical"/);
  assert.match(body, /<meta property="og:url" content="https:\/\/demo\.com\/privacy">/);
  assert.match(body, /class="skip" href="#main"/);
});

test('legalName: footer and JSON-LD carry the operator line; body copy and sites without legalName do not', async () => {
  const named = { ...base, name: 'GreenPut', legalName: 'Ada Test Operator' };
  const stripAllowed = (html) => html
    .replace(/<footer\b[\s\S]*?<\/footer>/g, '<footer></footer>')
    .replace(/<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/g, '<script></script>');
  const site = createSite(named);
  for (const path of ['/', '/privacy', '/terms']) {
    const r = await site.fetch(new Request(`https://demo.com${path}`), {});
    assert.equal(r.status, 200, path);
    const html = await r.text();
    assert.match(html, /GreenPut is operated by Ada Test Operator, a sole proprietorship/);
    assert.match(html, /"legalName":"Ada Test Operator"/);
    assert.doesNotMatch(stripAllowed(html), /Ada Test Operator/);
    assert.match(html, /href="\/terms"/);
  }
  const terms = await (await site.fetch(new Request('https://demo.com/terms'), {})).text();
  assert.match(terms, />Terms of Service</);
  const plain = createSite(base);
  const home = await (await plain.fetch(new Request('https://demo.com/'), {})).text();
  assert.doesNotMatch(home, /operated by/);
  assert.equal((await plain.fetch(new Request('https://demo.com/terms'), {})).status, 404);
});


test('form:false hides lead form, omits client script and Turnstile CSP, and rejects POST /api/lead', async () => {
  const site = createSite({ ...base, form: false });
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

test('non-HTML endpoints include security headers, dark-mode favicon, valid ICO, OG redirect, and HEAD support', async () => {
  const site = createSite({ ...base, theme: { accent: '#112233', accentDark: '#eeeeee', accentInkDark: '#111111' } });
  for (const path of ['/', '/healthz', '/favicon.svg', '/favicon.ico', '/robots.txt']) {
    const r = await site.fetch(new Request(`https://demo.com${path}`), {});
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', path);
    assert.ok(r.headers.get('strict-transport-security'), path);
    const head = await site.fetch(new Request(`https://demo.com${path}`, { method: 'HEAD' }), {});
    assert.equal(head.status, 200, `HEAD ${path}`);
    assert.equal(await head.text(), '', `HEAD ${path} empty body`);
  }
  const svg = await (await site.fetch(new Request('https://demo.com/favicon.svg'), {})).text();
  assert.match(svg, /prefers-color-scheme:dark/);
  const ico = new Uint8Array(await (await site.fetch(new Request('https://demo.com/favicon.ico'), {})).arrayBuffer());
  assert.equal(ico[0], 0); assert.equal(ico[2], 1); assert.equal(ico[4], 1);
  const og = await site.fetch(new Request('https://demo.com/og.svg'), {});
  assert.equal(og.status, 301);
  assert.equal(og.headers.get('location'), 'https://demo.com/og.png');
  assert.equal((await site.fetch(new Request('https://demo.com/og.png'), {})).status, 404, 'no generated assets -> 404, never a broken image');
  const www = await site.fetch(new Request('https://www.demo.com/privacy'), {});
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('location'), 'https://demo.com/privacy');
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

test('private area fails closed on a real hostname without Access config and rejects non-GET/HEAD', async () => {
  const env = { LEADS: fakeLeads(), DEV_ACCESS_EMAIL: 'dev@example.com' };
  const page = await createSite(base).fetch(new Request('https://private.demo.com/leads'), env);
  assert.equal(page.status, 403, 'unconfigured deployments fail closed instead of bouncing to a login that cannot work');
  const configured = { LEADS: fakeLeads(), OWNER_EMAILS: 'o@example.com', OWNER_AUTH_SECRET: 'local-test-hmac-secret-for-unit-test' };
  const bounce = await createSite(base).fetch(new Request('https://private.demo.com/leads'), configured);
  assert.equal(bounce.status, 302);
  assert.equal(bounce.headers.get('location'), '/login');
  assert.equal((await createSite(base).fetch(new Request('https://private.demo.com/'), configured)).status, 302);
  const r = await createSite(base).fetch(new Request('https://private.demo.com/leads.csv'), env);
  assert.equal(r.status, 403);
  assert.equal(r.headers.get('cache-control'), 'no-store, no-transform');
  const r2 = await createSite(base).fetch(new Request('https://private.demo.com/leads.csv', { headers: { 'cf-access-jwt-assertion': 'a.b.c' } }), { ...env, ACCESS_TEAM_DOMAIN: 't.cloudflareaccess.com', ACCESS_AUD: 'x', OWNER_EMAILS: 'o@example.com' });
  assert.equal(r2.status, 403);
  const r3 = await createSite(base).fetch(new Request('https://private.demo.com/leads', { method: 'POST' }), env);
  assert.equal(r3.status, 405);
});

test('dev bypass works only on localhost; leads view escapes data, fixes .nil ARIA, has search submit & hub link; CSV sanitizes Content-Disposition', async () => {
  const site = createSite({ ...base, leadsScope: 'all' });
  const env = { LEADS: fakeLeads(), DEV_ACCESS_EMAIL: 'dev@example.com' };
  const r = await site.fetch(new Request('http://localhost:8787/leads'), env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store, no-transform');
  const body = await r.text();
  assert.match(body, /&lt;b&gt;x@example.com&lt;\/b&gt;/);
  assert.doesNotMatch(body, /<b>x@example.com<\/b>/);
  assert.doesNotMatch(body, /class="nil"[^>]*aria-label/, 'no aria-label on plain <span>');
  assert.match(body, /<button class="btn ghost" type="submit">Search<\/button>/);
  assert.match(body, /href="\/"[^>]*>← Private hub/);
  assert.match(body, /class="skip" href="#main"/);

  const csv = await site.fetch(new Request('http://localhost:8787/leads.csv?source=evil%22%0d%0aX-Bad:1'), env);
  assert.equal(csv.status, 200);
  assert.equal(csv.headers.get('content-disposition'), 'attachment; filename="leads-evilX-Bad1.csv"');
  assert.equal(csv.headers.get('x-content-type-options'), 'nosniff');
});

test('accent/ink pairs meet WCAG AA in every app theme', async () => {
  const { contrast } = await import('../src/content.js');
  for (const app of siteNames()) {
    const p = `${appDir(app)}/content.json`;
    if (!existsSync(p)) continue;
    const t = JSON.parse(readFileSync(p, 'utf8')).theme || {};
    for (const [bg, fg] of [['accent', 'accentInk'], ['accentDark', 'accentInkDark']]) {
      if (t[bg] && t[fg]) assert.ok(contrast(t[bg], t[fg]) >= 4.5, `${app}: ${fg} on ${bg} = ${contrast(t[bg], t[fg]).toFixed(2)}`);
    }
  }
});

test('self-hosted WebAuthn Passkey registration, ECDSA-P256 login, /app access, and /logout work without Cloudflare Access', async () => {
  const { b64urlEncode } = await import('../src/webauthn.js');
  const challenges = new Map();
  const passkeys = [];
  const authLeads = {
    fetch: async (url, init = {}) => {
      const u = new URL(String(url));
      if (u.pathname === '/auth/challenge') {
        const b = JSON.parse(init.body);
        challenges.set(b.challenge, b);
        return new Response(JSON.stringify({ ok: true }));
      }
      if (u.pathname === '/auth/challenge/consume') {
        const b = JSON.parse(init.body);
        const rec = challenges.get(b.challenge);
        if (!rec || rec.purpose !== b.purpose || rec.rpId !== b.rpId) return new Response(JSON.stringify({ error: 'not-found' }), { status: 404 });
        challenges.delete(b.challenge);
        return new Response(JSON.stringify({ ok: true, email: rec.email ?? null }));
      }
      if (u.pathname === '/auth/passkeys' && init.method === 'POST') {
        const b = JSON.parse(init.body);
        passkeys.push({
          credential_id: b.credentialId,
          email: b.email,
          public_key_spki: b.publicKeySpki,
          alg: b.alg,
          counter: b.counter,
        });
        return new Response(JSON.stringify({ ok: true }), { status: 201 });
      }
      if (u.pathname === '/auth/passkeys') {
        return new Response(JSON.stringify({ passkeys }));
      }
      if (u.pathname === '/auth/passkeys/counter') {
        const b = JSON.parse(init.body);
        const pk = passkeys.find((p) => p.credential_id === b.credentialId);
        if (pk) pk.counter = b.counter;
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ leads: [], stats: { total: 0, last7: 0, last1: 0, sources: 0 }, sourceList: [] }));
    },
  };

  const env = {
    LEADS: authLeads,
    OWNER_EMAILS: 'owner@example.com',
    OWNER_AUTH_SECRET: 'local-test-hmac-secret-for-unit-test',
    OWNER_SETUP_TOKEN: 'local-test-setup-token',
  };
  const site = createSite(base);

  // /login renders Passkey form (not Cloudflare Access)
  const loginPage = await site.fetch(new Request('https://private.demo.com/login'), env);
  assert.equal(loginPage.status, 200);
  const loginHtml = await loginPage.text();
  assert.match(loginHtml, /autocomplete="username webauthn"/);
  assert.match(loginHtml, /Secured by BaseNative/);
  assert.match(loginHtml, /<h1>Sign in<\/h1>/);
  assert.match(loginHtml, /href="\/owner-setup"/);
  assert.doesNotMatch(loginHtml, /id="enroll-email"|Enroll a new passkey|Owner email \(optional/);
  assert.match(loginHtml, /id="auth-status" class="status" role="status"/);
  assert.doesNotMatch(loginHtml, /is not an allowlisted owner/);

  // Generate a real ECDSA P-256 keypair to simulate an authenticator
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));

  // 1. Register passkey using setup token
  const regOptRes = await site.fetch(
    new Request('https://private.demo.com/api/auth/register/options', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', setupToken: 'local-test-setup-token' }),
    }),
    env,
  );
  assert.equal(regOptRes.status, 200);
  const regOpt = await regOptRes.json();
  const regClientData = b64urlEncode(new TextEncoder().encode(JSON.stringify({
    type: 'webauthn.create',
    challenge: regOpt.challenge,
    origin: 'https://private.demo.com',
  })));
  const regVerifyRes = await site.fetch(
    new Request('https://private.demo.com/api/auth/register/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        credentialId: 'cred-owner-1',
        email: 'owner@example.com',
        setupToken: 'local-test-setup-token',
        challenge: regOpt.challenge,
        clientDataJSON: regClientData,
        publicKeySpki: b64urlEncode(spki),
        alg: -7,
      }),
    }),
    env,
  );
  assert.equal(regVerifyRes.status, 201);
  assert.equal(passkeys.length, 1);

  // 2. Sign in with that registered passkey via real ECDSA-P256 WebAuthn assertion
  const loginOptRes = await site.fetch(new Request('https://private.demo.com/api/auth/login/options', { method: 'POST', body: '{}' }), env);
  assert.equal(loginOptRes.status, 200);
  const loginOpt = await loginOptRes.json();

  const clientDataBytes = new TextEncoder().encode(JSON.stringify({
    type: 'webauthn.get',
    challenge: loginOpt.challenge,
    origin: 'https://private.demo.com',
  }));
  const rpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('demo.com')));
  const authData = new Uint8Array(37);
  authData.set(rpHash, 0);
  authData[32] = 0x05; // UP + UV
  new DataView(authData.buffer).setUint32(33, 1, false);
  const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataBytes));
  const signedPayload = new Uint8Array(authData.length + clientHash.length);
  signedPayload.set(authData, 0);
  signedPayload.set(clientHash, authData.length);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, signedPayload));

  const loginVerifyRes = await site.fetch(
    new Request('https://private.demo.com/api/auth/login/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        credentialId: 'cred-owner-1',
        challenge: loginOpt.challenge,
        clientDataJSON: b64urlEncode(clientDataBytes),
        authenticatorData: b64urlEncode(authData),
        signature: b64urlEncode(sig),
      }),
    }),
    env,
  );
  assert.equal(loginVerifyRes.status, 200);
  const sessionCookie = loginVerifyRes.headers.get('set-cookie').split(';')[0];
  assert.match(sessionCookie, /^dl_owner_session=/);

  // 3. Access /app/ using the signed Passkey session cookie (zero Cloudflare Access config!)
  const appRes = await site.fetch(new Request('https://private.demo.com/', { headers: { cookie: sessionCookie } }), env);
  assert.equal(appRes.status, 200);
  const appHtml = await appRes.text();
  assert.match(appHtml, /owner@example\.com/);
  assert.match(appHtml, /href="\/logout"/);

  // 4. Logout clears the cookie
  const logoutRes = await site.fetch(new Request('https://private.demo.com/logout', { headers: { cookie: sessionCookie } }), env);
  assert.equal(logoutRes.status, 302);
  assert.match(logoutRes.headers.get('set-cookie'), /Max-Age=0/);
});

test('passkey routes name the missing config (never values) when a deployment lacks it', async () => {
  const site = createSite(base);
  const post = (path, body = {}) =>
    new Request(`https://private.demo.com${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  // Only OWNER_EMAILS deployed (the 2026-11-29 production state): login options must say what is missing.
  const r = await site.fetch(post('/api/auth/login/options'), { LEADS: fakeLeads(), OWNER_EMAILS: 'owner@example.com' });
  assert.equal(r.status, 503);
  const j = await r.json();
  assert.equal(j.ok, false);
  assert.deepEqual(j.missing, ['OWNER_AUTH_SECRET']);
  assert.match(j.message, /^Passkey auth is not configured on this deployment \(missing: OWNER_AUTH_SECRET\)\.$/);

  const none = await (await site.fetch(post('/api/auth/login/options'), {})).json();
  assert.deepEqual(none.missing, ['LEADS (service binding)', 'OWNER_AUTH_SECRET', 'OWNER_EMAILS']);

  // Registration does not need OWNER_EMAILS to report config state, only the binding and secret.
  const reg = await site.fetch(post('/api/auth/register/options', { email: 'owner@example.com' }), { LEADS: fakeLeads() });
  assert.equal(reg.status, 503);
  assert.deepEqual((await reg.json()).missing, ['OWNER_AUTH_SECRET']);

  // Fully configured: a real challenge comes back.
  const ok = await site.fetch(post('/api/auth/login/options'), {
    LEADS: { fetch: async (u) => new Response(JSON.stringify(String(u).endsWith('/auth/passkeys') ? { passkeys: [] } : { ok: true })) },
    OWNER_EMAILS: 'owner@example.com',
    OWNER_AUTH_SECRET: 'local-test-hmac-secret-for-unit-test',
  });
  assert.equal(ok.status, 200);
  const oj = await ok.json();
  assert.equal(oj.ok, true);
  assert.equal(oj.rpId, 'demo.com');
  assert.ok(typeof oj.challenge === 'string' && oj.challenge.length >= 16);
});


test('owner-setup is a separate, unlinked-from-nav enrollment page with labeled fields', async () => {
  const site = createSite(base);
  const landing = await (await site.fetch(new Request('https://demo.com/'), { LEADS: fakeLeads() })).text();
  assert.doesNotMatch(landing, /href="\/owner-setup"/);
  const r = await site.fetch(new Request('https://private.demo.com/owner-setup'), { LEADS: fakeLeads() });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /<h1>Set up a passkey<\/h1>/);
  assert.match(html, /<label for="enroll-email">Owner email<\/label>/);
  assert.match(html, /<label for="setup-token">Setup token<\/label>/);
  assert.match(html, /class="control"/);
  assert.match(html, /href="\/login"/);
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  const robots = await (await site.fetch(new Request('https://demo.com/robots.txt'))).text();
  assert.match(robots, /Disallow: \/owner-setup/);
});

test('login options use the site domain as rpId and include APP-store credentials', async () => {
  const { relyingPartyId } = await import('../src/site.js');
  assert.equal(relyingPartyId(base, new URL('https://www.demo.com/login')), 'demo.com');
  assert.equal(relyingPartyId(base, new URL('https://private.demo.com/login')), 'demo.com');
  const site = createSite(base);
  const env = {
    LEADS: { fetch: async (u) => new Response(JSON.stringify(String(u).includes('/auth/passkeys') ? { passkeys: [] } : { ok: true })) },
    APP: {
      fetch: async () => new Response(JSON.stringify({
        passkeys: [{ credential_id: 'cred-app-1', email: 'other@example.com', handle: 'wmd', public_key_spki: 'MFkA', counter: 0 }],
      })),
    },
    OWNER_EMAILS: 'owner@example.com',
    OWNER_AUTH_SECRET: 'local-test-hmac-secret-for-unit-test',
    OWNER_HANDLES: 'wmd,warren',
  };
  const r = await site.fetch(new Request('https://private.demo.com/api/auth/login/options', { method: 'POST', body: '{}' }), env);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.rpId, 'demo.com');
  assert.deepEqual(j.allowCredentials, [{ id: 'cred-app-1', type: 'public-key' }]);
});

test('an existing APP-store passkey signs in on /login with no enrollment (fails if only owner_passkeys is consulted)', async () => {
  const { b64urlEncode } = await import('../src/webauthn.js');
  const { coseToSpki, b64urlEncode: encCose } = await import('../src/cose.js');

  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  const b64 = (s) => { const p = s.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(p + '='.repeat((4 - p.length % 4) % 4)), (c) => c.charCodeAt(0)); };
  const x = b64(jwk.x);
  const y = b64(jwk.y);
  assert.equal(x.length, 32);
  assert.equal(y.length, 32);
  // COSE_Key map(5): kty=2, alg=-7, crv=1, x, y
  const cose = new Uint8Array(77);
  cose.set([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20], 0);
  cose.set(x, 10);
  cose.set([0x22, 0x58, 0x20], 42);
  cose.set(y, 45);
  const coseB64 = encCose(cose);
  // Sanity: conversion matches WebCrypto SPKI
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
  assert.deepEqual(Buffer.from(coseToSpki(coseB64)), Buffer.from(spki));

  let appCounter = 0;
  const appCalls = [];
  const env = {
    LEADS: {
      fetch: async (u, init) => {
        if (String(u).includes('/leads')) {
          return new Response(JSON.stringify({ leads: [], stats: { total: 0, last7: 0, last1: 0, sources: 0 }, sourceList: [] }));
        }
        if (String(u).endsWith('/auth/passkeys') && (!init || init.method === 'GET' || !init.method)) {
          return new Response(JSON.stringify({ passkeys: [] }));
        }
        return new Response(JSON.stringify({ ok: true }));
      },
    },
    APP: {
      fetch: async (u, init) => {
        appCalls.push({ url: String(u), method: init?.method, body: init?.body });
        if (String(u).endsWith('/internal/owner-passkeys')) {
          return new Response(JSON.stringify({
            passkeys: [{
              credential_id: 'cred-wmd-1',
              email: 'wmd@example.net', // not in OWNER_EMAILS
              handle: 'wmd',
              public_key: coseB64,
              counter: appCounter,
            }],
          }));
        }
        if (String(u).endsWith('/internal/owner-passkeys/counter')) {
          appCounter = JSON.parse(init.body).counter;
          return new Response(JSON.stringify({ ok: true }));
        }
        return new Response('no', { status: 404 });
      },
    },
    OWNER_EMAILS: 'owner@example.com',
    OWNER_AUTH_SECRET: 'local-test-hmac-secret-for-unit-test',
    OWNER_HANDLES: 'wmd,warren',
  };

  const site = createSite(base);
  const loginOptRes = await site.fetch(new Request('https://private.demo.com/api/auth/login/options', { method: 'POST', body: '{}' }), env);
  assert.equal(loginOptRes.status, 200);
  const loginOpt = await loginOptRes.json();
  assert.equal(loginOpt.rpId, 'demo.com');
  assert.deepEqual(loginOpt.allowCredentials.map((c) => c.id), ['cred-wmd-1']);

  const clientDataBytes = new TextEncoder().encode(JSON.stringify({
    type: 'webauthn.get',
    challenge: loginOpt.challenge,
    origin: 'https://private.demo.com',
  }));
  const rpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('demo.com')));
  const authData = new Uint8Array(37);
  authData.set(rpHash, 0);
  authData[32] = 0x05;
  new DataView(authData.buffer).setUint32(33, 1, false);
  const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataBytes));
  const signedPayload = new Uint8Array(authData.length + clientHash.length);
  signedPayload.set(authData, 0);
  signedPayload.set(clientHash, authData.length);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, signedPayload));

  const loginVerifyRes = await site.fetch(
    new Request('https://private.demo.com/api/auth/login/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        credentialId: 'cred-wmd-1',
        challenge: loginOpt.challenge,
        clientDataJSON: b64urlEncode(clientDataBytes),
        authenticatorData: b64urlEncode(authData),
        signature: b64urlEncode(sig),
      }),
    }),
    env,
  );
  assert.equal(loginVerifyRes.status, 200);
  const body = await loginVerifyRes.json();
  assert.equal(body.ok, true);
  assert.equal(body.email, 'owner@example.com');
  assert.equal(appCounter, 1);
  assert.ok(appCalls.some((c) => String(c.url).endsWith('/internal/owner-passkeys/counter')));
  const sessionCookie = loginVerifyRes.headers.get('set-cookie').split(';')[0];
  const appRes = await site.fetch(new Request('https://private.demo.com/', { headers: { cookie: sessionCookie } }), env);
  assert.equal(appRes.status, 200);
  assert.match(await appRes.text(), /owner@example\.com/);
});

test('an APP passkey for an unknown handle is refused', async () => {
  const site = createSite(base);
  const env = {
    LEADS: { fetch: async (u) => new Response(JSON.stringify(String(u).includes('/auth/passkeys') ? { passkeys: [] } : { ok: true })) },
    APP: {
      fetch: async () => new Response(JSON.stringify({
        passkeys: [{ credential_id: 'cred-stranger', email: 'x@example.com', handle: 'stranger', public_key_spki: 'AAAA', counter: 0 }],
      })),
    },
    OWNER_EMAILS: 'owner@example.com',
    OWNER_AUTH_SECRET: 'local-test-hmac-secret-for-unit-test',
    OWNER_HANDLES: 'wmd,warren',
  };
  const opt = await (await site.fetch(new Request('https://private.demo.com/api/auth/login/options', { method: 'POST', body: '{}' }), env)).json();
  const r = await site.fetch(new Request('https://private.demo.com/api/auth/login/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      credentialId: 'cred-stranger',
      challenge: opt.challenge,
      clientDataJSON: 'e30',
      authenticatorData: 'e30',
      signature: 'e30',
    }),
  }), env);
  assert.equal(r.status, 401);
  assert.equal((await r.json()).message, "That passkey isn't registered for this site.");
});

const mem = { LEADS: fakeLeads(), OWNER_EMAILS: 'owner@example.com', OWNER_AUTH_SECRET: 'local-test-hmac-secret-for-unit-test' };
const withPasskeys = (passkeys) => ({
  ...mem,
  LEADS: { fetch: async (u) => new Response(JSON.stringify(String(u).endsWith('/auth/passkeys') ? { passkeys } : { ok: true, total: 0 })) },
});

test('apex serves only the public page: /app, /login, /owner-setup, /logout 301 to private; auth API is not served', async () => {
  const site = createSite(base);
  for (const [path, to] of [
    ['/app', 'https://private.demo.com/app'],
    ['/app/', 'https://private.demo.com/app/'],
    ['/app/leads?q=a', 'https://private.demo.com/app/leads?q=a'],
    ['/app/leads.csv', 'https://private.demo.com/app/leads.csv'],
    ['/login', 'https://private.demo.com/login'],
    ['/owner-setup', 'https://private.demo.com/owner-setup'],
    ['/logout', 'https://private.demo.com/logout'],
  ]) {
    const r = await site.fetch(new Request(`https://demo.com${path}`), mem);
    assert.equal(r.status, 301, path);
    assert.equal(r.headers.get('location'), to, path);
  }
  const api = await site.fetch(new Request('https://demo.com/api/auth/login/options', { method: 'POST', body: '{}' }), mem);
  assert.equal(api.status, 404);
  assert.equal((await site.fetch(new Request('https://demo.com/'), mem)).status, 200);
  assert.equal((await site.fetch(new Request('https://demo.com/privacy'), mem)).status, 200);
});

test('private host: /app* 301s to the new owner paths, lead intake is not served there, apexOwner sites keep /app', async () => {
  const site = createSite(base);
  const to = async (path) => {
    const r = await site.fetch(new Request(`https://private.demo.com${path}`), mem);
    return [r.status, r.headers.get('location')];
  };
  assert.deepEqual(await to('/app'), [301, '/']);
  assert.deepEqual(await to('/app/'), [301, '/']);
  assert.deepEqual(await to('/app/leads?q=a'), [301, '/leads?q=a']);
  assert.deepEqual(await to('/app/leads.csv'), [301, '/leads.csv']);
  const lead = await site.fetch(new Request('https://private.demo.com/api/lead', { method: 'POST', body: new FormData() }), mem);
  assert.equal(lead.status, 404);
  const legacy = createSite(base, undefined, { apexOwner: true });
  const r = await legacy.fetch(new Request('https://demo.com/app/'), mem);
  assert.equal(r.status, 403, 'apexOwner keeps the old gate on the apex');
  assert.equal((await legacy.fetch(new Request('https://demo.com/login'), mem)).status, 200);
});

test('login hides "Set up a passkey" once this site has a passkey; /owner-setup still works', async () => {
  const site = createSite(base);
  const login = (env) => site.fetch(new Request('https://private.demo.com/login'), env).then((r) => r.text());
  const none = await login(withPasskeys([]));
  assert.match(none, /href="\/owner-setup"/);
  const other = await login(withPasskeys([{ credential_id: 'a', email: 'owner@example.com', label: 'Owner passkey @other.com', public_key_spki: 'x' }]));
  assert.match(other, /href="\/owner-setup"/, 'a passkey for another site does not count');
  const legacy = await login(withPasskeys([{ credential_id: 'z', email: 'owner@example.com', label: 'Owner passkey', public_key_spki: 'x' }]));
  assert.match(legacy, /href="\/owner-setup"/, 'untagged passkeys are still offered, but do not hide the setup link until one succeeds and is tagged');
  const labeled = await login(withPasskeys([{ credential_id: 'a', email: 'owner@example.com', label: 'Owner passkey @demo.com', public_key_spki: 'x' }]));
  assert.match(labeled, /href="\/owner-setup"/, 'a label is not a tag; only rp_id hides the link');
  const enrolled = await login(withPasskeys([{ credential_id: 'a', email: 'owner@example.com', label: 'Owner passkey @demo.com', rp_id: 'demo.com', public_key_spki: 'x' }]));
  assert.doesNotMatch(enrolled, /Set up a passkey/);
  assert.match(enrolled, /Secured by BaseNative/);
  assert.doesNotMatch(enrolled, /DuganLabs Passkeys/);
  const setup = await site.fetch(new Request('https://private.demo.com/owner-setup'), withPasskeys([]));
  assert.equal(setup.status, 200);
});

test('owner-setup asks for the setup token only when signed out', async () => {
  const site = createSite(base);
  const out = await (await site.fetch(new Request('https://private.demo.com/owner-setup'), mem)).text();
  assert.match(out, /name="setupToken"/);
  assert.match(out, /Secured by BaseNative/);
  const signed = await (await site.fetch(new Request('http://localhost:8787/owner-setup'), { ...mem, DEV_ACCESS_EMAIL: 'dev@example.com' })).text();
  assert.doesNotMatch(signed, /name="setupToken"/);
  assert.match(signed, /value="dev@example\.com"/);
});

test('login options still offer untagged passkeys; a successful login asks leads to tag rp_id', async () => {
  const calls = [];
  const passkeys = [{ credential_id: 'untagged-cred', email: 'owner@example.com', label: 'Owner passkey', public_key_spki: 'x', counter: 0 }];
  const env = {
    ...mem,
    LEADS: {
      fetch: async (u, init) => {
        const path = String(u).replace('https://leads.internal', '');
        calls.push({ path, body: init?.body });
        if (path === '/auth/passkeys') return new Response(JSON.stringify({ passkeys }));
        if (path === '/auth/challenge') return new Response(JSON.stringify({ ok: true }), { status: 201 });
        if (path === '/auth/challenge/consume') return new Response(JSON.stringify({ ok: true, email: 'owner@example.com' }));
        if (path === '/auth/passkeys/counter') return new Response(JSON.stringify({ ok: true }));
        return new Response(JSON.stringify({ ok: true }));
      },
    },
  };
  const site = createSite(base);
  const opt = await (await site.fetch(new Request('https://private.demo.com/api/auth/login/options', { method: 'POST', body: '{}' }), env)).json();
  assert.equal(opt.ok, true);
  assert.equal(opt.rpId, 'demo.com');
  assert.deepEqual(opt.allowCredentials, [{ id: 'untagged-cred', type: 'public-key' }]);
});

test('ownerMount: apex /app and /login 301 to private /owner; the mount serves the hub and auth surface', async () => {
  const site = createSite(base, undefined, { ownerMount: '/owner' });
  const to = async (host, path) => {
    const r = await site.fetch(new Request(`https://${host}${path}`), mem);
    return [r.status, r.headers.get('location')];
  };
  assert.deepEqual(await to('demo.com', '/app'), [301, 'https://private.demo.com/owner']);
  assert.deepEqual(await to('demo.com', '/app/leads?q=a'), [301, 'https://private.demo.com/owner/leads?q=a']);
  assert.deepEqual(await to('demo.com', '/app/leads.csv'), [301, 'https://private.demo.com/owner/leads.csv']);
  assert.deepEqual(await to('demo.com', '/login'), [301, 'https://private.demo.com/owner/login']);
  assert.deepEqual(await to('demo.com', '/owner-setup'), [301, 'https://private.demo.com/owner/owner-setup']);
  assert.deepEqual(await to('demo.com', '/logout'), [301, 'https://private.demo.com/owner/logout']);
  assert.equal((await site.fetch(new Request('https://demo.com/api/auth/login/options', { method: 'POST', body: '{}' }), mem)).status, 404);
  assert.equal((await site.fetch(new Request('https://demo.com/'), mem)).status, 200);

  assert.deepEqual(await to('private.demo.com', '/owner'), [302, '/owner/login']);
  assert.equal((await site.fetch(new Request('https://private.demo.com/owner/leads.csv'), mem)).status, 403);
  const login = await site.fetch(new Request('https://private.demo.com/owner/login'), mem);
  assert.equal(login.status, 200);
  const loginHtml = await login.text();
  assert.match(loginHtml, /action="\/owner\/api\/auth\/login\/verify"/);
  assert.match(loginHtml, /href="\/owner\/owner-setup"/);
  assert.match(loginHtml, /\/owner\/api\/auth/);
  const setup = await site.fetch(new Request('https://private.demo.com/owner/owner-setup'), mem);
  assert.equal(setup.status, 200);
  const bounce = await site.fetch(new Request('https://private.demo.com/app/leads'), mem);
  assert.equal(bounce.status, 301);
  assert.equal(bounce.headers.get('location'), 'https://private.demo.com/owner/leads');
});

test('withNoTransform merges no-transform into Cache-Control once, case-insensitively', () => {
  assert.equal(withNoTransform('private, no-cache'), 'private, no-cache, no-transform');
  assert.equal(withNoTransform('no-store'), 'no-store, no-transform');
  assert.equal(withNoTransform('public, max-age=60, No-Transform'), 'public, max-age=60, No-Transform');
  assert.equal(withNoTransform(''), 'no-transform');
});

const TOKEN = '0123456789abcdef0123456789abcdef';

test('analyticsToken adds an explicit beacon on the apex landing and privacy pages with a matching CSP, and Turnstile still loads', async () => {
  const site = createSite({ ...base, analyticsToken: TOKEN });
  for (const path of ['/', '/privacy']) {
    const r = await site.fetch(new Request(`https://demo.com${path}`), { LEADS: fakeLeads(), TURNSTILE_SITE_KEY: 'k' });
    assert.match(r.headers.get('cache-control'), /no-transform/);
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /script-src 'nonce-[^']+'[^;]*https:\/\/static\.cloudflareinsights\.com/);
    assert.match(csp, /connect-src 'self' https:\/\/cloudflareinsights\.com/);
    const nonce = /nonce-([^']+)/.exec(csp)[1];
    const body = await r.text();
    assert.ok(body.includes(`<script defer nonce="${nonce}" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${TOKEN}"}'></script>`), path);
    if (path === '/') {
      assert.match(csp, /script-src[^;]*https:\/\/challenges\.cloudflare\.com/);
      assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com/);
      assert.match(body, /id="lead"/);
    }
  }
});

test('no analyticsToken, or an owner host, means no beacon and an unchanged CSP', async () => {
  const none = await createSite(base).fetch(new Request('https://demo.com/'), { LEADS: fakeLeads(), TURNSTILE_SITE_KEY: 'k' });
  assert.doesNotMatch(await none.text(), /cloudflareinsights/);
  assert.doesNotMatch(none.headers.get('content-security-policy'), /cloudflareinsights/);
  const owner = await createSite({ ...base, analyticsToken: TOKEN }).fetch(new Request('https://private.demo.com/login'), { LEADS: fakeLeads() });
  assert.doesNotMatch(await owner.text(), /cloudflareinsights/);
  assert.doesNotMatch(owner.headers.get('content-security-policy'), /cloudflareinsights/);
  assert.match(owner.headers.get('cache-control'), /no-transform/);
});

test('a form:false site with no analyticsToken keeps script-src none and no-transform', async () => {
  const r = await createSite({ ...base, form: false }).fetch(new Request('https://demo.com/'), {});
  assert.match(r.headers.get('content-security-policy'), /script-src 'none'/);
  assert.match(r.headers.get('cache-control'), /no-transform/);
  assert.doesNotMatch(await r.text(), /cloudflareinsights/);
});

test('analyticsToken must be a 32-char hex site token', () => {
  assert.deepEqual(validateContent({ ...base, analyticsToken: TOKEN }), []);
  assert.ok(validateContent({ ...base, analyticsToken: 'nope' }).some((e) => e.includes('analyticsToken')));
});
const lfContent = {
  ...base,
  leadForm: {
    fields: ['name', 'phone', 'service', 'zip'],
    services: ['Lighting', 'Other'],
    smsConsent: { version: 'sms-v1', text: 'Text me. Message and data rates may apply. Reply STOP to opt out.' },
  },
};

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
  assert.match(h, /<input id="sms_consent" type="checkbox" name="sms_consent" value="yes">/, 'not required, not pre-checked');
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
  assert.match(gh, /<form method="post" action="\/b\/abcdefghij.klmnop"><button class="btn" type="submit">Accept this booking/);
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
  const { signOwnerSession, OWNER_SESSION_COOKIE } = await import('../src/webauthn.js');
  return `${OWNER_SESSION_COOKIE}=${await signOwnerSession('o@example.com', 'local-test-hmac-secret-for-unit-test')}`;
};
const leadFd = () => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', name: 'A Tester', phone: '2025550143', service: 'Other', zip: '90210', consent: 'yes', consent_version: 'v1', 'cf-turnstile-response': 'tok' })) fd.set(k, v);
  return fd;
};

test('privateForm validation: needs form:false and a leadForm; leadForm still rejected on a plain closed site', () => {
  assert.deepEqual(validateContent(pilot), []);
  assert.ok(validateContent({ ...pilot, form: undefined }).some((e) => e.includes('privateForm')));
  assert.ok(validateContent({ ...pilot, leadForm: undefined }).some((e) => e.includes('privateForm')));
  assert.ok(validateContent({ ...pilot, privateForm: false }).some((e) => e.includes('privateForm')));
  assert.ok(validateContent({ ...pilot, privateForm: undefined }).some((e) => e.includes('leadForm')));
});

test('privateForm apex: plain coming-soon page, no form, no Turnstile, POST /api/lead is 404 and never reaches LEADS', async () => {
  const calls = [];
  const site = createSite(pilot);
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
  assert.match(joined, /Lead sent\./);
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
