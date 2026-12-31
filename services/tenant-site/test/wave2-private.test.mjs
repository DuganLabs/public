import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTenantSiteWorker, resolveTurnstileSiteKey } from '../src/index.js';
import { TURNSTILE_WIDGETS } from '@duganlabs/greenput/signup';
import { memoryTenantConfigStore } from '@duganlabs/greenput';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../../libs/basenative/src/auth/webauthn.js';
import leads from '../../leads/src/index.js';
import { d1 } from '../../leads/test/_d1.mjs';
import hipower from '../tenants/hipowerinc/content.json' with { type: 'json' };

const WAVE1_KEY = '0x4AAAAAAGUwXUM0-4nsXFna';
const WAVE2_KEY = '0x4AAAAAAGUwXnIJpHMI3vwL';
const STAGING_KEY = '0x4AAAAAAGUyuK_Dx6XpaYx2';
const OWNER_SECRET = 'test-owner-auth-secret-wave2-32bytes-min';
const OWNER_EMAIL = 'owner@example.com';

function makeAllDomainStore() {
  const configs = loadAllDomainConfigs();
  const store = memoryTenantConfigStore();
  configs.forEach((cfg, idx) => {
    store.publishVersion(idx + 1, cfg.manifest, { slug: cfg.slug });
    for (const h of cfg.hostnames) {
      store.registerHostname({
        hostname: h.hostname,
        tenantId: idx + 1,
        role: h.role,
        customDomainActive: true,
      });
    }
  });
  return store;
}

async function ownerCookie(email = OWNER_EMAIL) {
  const token = await signOwnerSession(email, OWNER_SECRET);
  return `${OWNER_SESSION_COOKIE}=${encodeURIComponent(token)}`;
}

// Exercise both Workers with the migrated pilot tenant and its inactive contractor.
// Use example.com without the synthetic+ bypass so routing attempts are observable.
function hiPowerFixture(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  const network = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    return Response.json({ success: init.body.get('secret') === 'stub-only' && init.body.get('response') === 'stub-token' });
  });
  const pending = [];
  const ctx = { waitUntil: p => pending.push(p) };
  const leadEnv = { DB, TURNSTILE_SECRETS: JSON.stringify({ [WAVE1_KEY]: 'stub-only' }), BOOKING_LINK_SECRET: 'test' };
  const submitted = [];
  const env = {
    OWNER_AUTH_SECRET: OWNER_SECRET, OWNER_EMAILS: OWNER_EMAIL, TURNSTILE_SITE_KEY: WAVE1_KEY,
    LEADS: { fetch(url, init) {
      if (String(url) === 'https://leads.internal/lead') submitted.push(JSON.parse(init.body));
      return leads.fetch(new Request(url, init), leadEnv, ctx);
    } },
  };
  const worker = createTenantSiteWorker({
    store: makeAllDomainStore(), enablePrivateApps: true, mailer: { send: async () => ({ success: true }) },
  });
  const get = (url, cookie) => worker.fetch(new Request(url, { headers: cookie ? { cookie } : {} }), env, ctx);
  const post = (origin, cookie, fields = {}) => worker.fetch(new Request(origin + '/api/lead', {
    method: 'POST', headers: { origin, accept: 'application/json', ...(cookie ? { cookie } : {}) },
    body: new URLSearchParams({
      email: 'fixture@example.com', name: 'Fixture', phone: '2025550194', service: hipower.leadForm.services[0], zip: '90001',
      consent: 'yes', 'cf-turnstile-response': 'stub-token', source: 'ignored', host: 'ignored.example.com',
      page: 'https://ignored.example.com/', consent_version: 'ignored', consentText: 'ignored', ...fields,
    }),
  }), env, ctx);
  async function receipt(form, page) {
    await Promise.all(pending);
    assert.equal(network.mock.callCount(), 1);
    assert.equal(submitted.length, 1);
    const { hostname } = new URL(page);
    const text = form.match(/<span class="consent-text">([\s\S]*?)<\/span>/)[1].replace(/<[^>]+>/g, '');
    const version = form.match(/name="consent_version" value="([^"]+)"/)[1];
    const rows = db.prepare(`SELECT l.*, e.page_url, e.domain, e.checkbox, e.turnstile AS verified, t.text
      FROM leads l JOIN consent_events e ON e.lead_id = l.id AND e.event = 'submit'
        AND e.source = l.source AND e.text_hash = l.consent_text_hash AND e.consent_version = l.consent_version
      JOIN consent_texts t ON t.text_hash = e.text_hash AND t.version = e.consent_version`).all();
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.deepEqual([row.host, row.domain, row.source, row.page_url], [hostname, hostname, 'hipowerinc', page]);
    assert.deepEqual([row.checkbox, row.verified, row.consent_version, row.text], [1, 'pass', version, text]);
    return row;
  }
  return { get, post, receipt, db, submitted, pending };
}

describe('Wave 2 parity & private-host dispatch (services/tenant-site)', () => {
  it('HiPower owner form requires sign-in and records the original private page, service and consent', async t => {
    const { get, post, receipt, db, submitted } = hiPowerFixture(t);
    const origin = 'https://private.hipowerinc.com';
    const page = origin + '/lead-form';
    const cookie = await ownerCookie();
    assert.equal((await get(page)).status, 302);
    assert.equal((await post(origin)).status, 401);
    assert.equal((await get('https://private.boxsized.com/lead-form', cookie)).status, 404);
    const res = await get(page, cookie);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control'), /no-store/);
    const form = (await res.text()).match(/<form id="lead"[^>]*>[\s\S]*?<\/form>/)[0];
    assert.match(form, /action="\/api\/lead"/);
    assert.ok(form.includes('data-sitekey="' + WAVE1_KEY + '"'));
    for (const key of ['name', 'email', 'phone', 'service', 'zip', 'sms_consent', 'consent']) {
      assert.ok(form.includes('name="' + key + '"'), key);
    }
    assert.ok(form.includes(hipower.leadForm.services[0]));
    assert.match(form, /about my request/);
    assert.doesNotMatch(form, /novalidate| checked\b/);
    assert.match(form, /name="consent" value="yes" required/);
    assert.match(form, /<fieldset[^>]*>\s*<legend>May we text you about this request\? \(Required\)<\/legend>/);
    assert.ok(form.includes(hipower.leadForm.smsConsent.text));
    // Private hosts preserve the owner boundary. The public policies must
    // work independently of that session and outside the choice labels.
    const group = form.match(/<fieldset[^>]*>[\s\S]*?<\/fieldset>/)[0];
    assert.ok(group.includes(hipower.name));
    for (const path of ['terms', 'privacy']) {
      assert.ok(group.includes('href="https://' + hipower.domain + '/' + path + '" rel="noreferrer"'));
    }
    assert.doesNotMatch(form, /href="\/(?:terms|privacy)"/);
    const radios = form.match(/<input[^>]*name="sms_consent"[^>]*>/g);
    assert.equal(radios.length, 2);
    for (const answer of ['yes', 'no']) {
      assert.ok(radios.some(r => r.includes('id="sms_consent_' + answer + '" type="radio" name="sms_consent" value="' + answer + '" required')));
      assert.ok(form.includes('<label for="sms_consent_' + answer + '">'));
    }
    for (const [fields, error] of [
      [{ consent: '', sms_consent: 'yes' }, 'consent'], [{ service: 'not-listed', sms_consent: 'no' }, 'service'],
      [{ zip: 'bad', sms_consent: 'no' }, 'zip'], [{}, 'sms_consent'], [{ sms_consent: '' }, 'sms_consent'],
      [{ sms_consent: 'on' }, 'sms_consent'], [{ sms_consent: 'no,yes' }, 'sms_consent'],
    ]) {
      const result = await post(origin, cookie, fields);
      assert.equal(result.status, 400);
      assert.equal((await result.json()).error, error);
    }
    assert.equal(submitted.length, 0);
    for (const table of ['leads', 'lead_events', 'consent_events'])
      assert.equal(db.prepare('SELECT count(*) AS n FROM ' + table).get().n, 0);
    assert.equal((await post(origin, cookie, { sms_consent: 'no', sms_consent_version: 'ignored' })).status, 200);
    const row = await receipt(form, page);
    assert.equal(row.sms_consent_version, null);
    assert.equal(row.sms_consent_at, null);
    assert.equal(submitted[0].smsConsent, undefined);
    assert.deepEqual([row.phone, row.zip, row.service, row.sms_consent, row.status],
      ['+12025550194', '90001', hipower.leadForm.services[0], 0, 'confirmed']);
    assert.deepEqual(db.prepare('SELECT type FROM lead_events WHERE lead_id = ? ORDER BY id').all(row.id).map(e => e.type),
      ['created', 'unrouted']);
  });

  it('HiPower affirmative SMS choice uses the displayed version and the same email consent proof', async t => {
    const { get, post, receipt, submitted } = hiPowerFixture(t);
    const origin = 'https://private.hipowerinc.com';
    const page = origin + '/lead-form';
    const cookie = await ownerCookie();
    const form = (await (await get(page, cookie)).text()).match(/<form id="lead"[^>]*>[\s\S]*?<\/form>/)[0];
    const response = await post(origin, cookie, { sms_consent: 'yes', sms_consent_version: 'ignored' });
    assert.equal(response.status, 200);
    const row = await receipt(form, page);
    assert.equal(submitted[0].smsConsent, true);
    assert.equal(row.sms_consent, 1);
    assert.equal(row.sms_consent_version, hipower.leadForm.smsConsent.version);
    assert.ok(row.sms_consent_at);
  });

  it('HiPower apex ignores posted pilot fields and cannot trigger contractor routing', async t => {
    const { get, post, receipt, db, submitted, pending } = hiPowerFixture(t);
    const origin = 'https://hipowerinc.com';
    assert.equal((await get(origin + '/lead-form')).status, 404);
    const form = (await (await get(origin + '/')).text()).match(/<form id="lead"[^>]*>[\s\S]*?<\/form>/)[0];
    assert.doesNotMatch(form, /name="(?:name|phone|service|zip|sms_consent)"/);
    assert.match(form, /news and updates/);
    const res = await post(origin, null, {
      consent: '1', sms_consent: 'yes', host: 'private.hipowerinc.com', page: 'https://private.hipowerinc.com/lead-form',
    });
    assert.equal(res.status, 200);
    const row = await receipt(form, origin + '/');
    assert.ok(submitted[0].doi);
    for (const key of ['phone', 'service', 'zip', 'smsConsent']) assert.ok(!(key in submitted[0]), key);
    assert.deepEqual([row.name, row.phone, row.service, row.zip, row.sms_consent, row.tenant_id, row.status],
      [null, null, null, null, 0, null, 'pending']);
    assert.equal(pending.length, 0);
    for (const table of ['lead_events', 'bookings', 'usage_ledger']) {
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0, table);
    }
  });

  it('renders the page theme and late consent and verification controls as one sprite on every apex', async t => {
    const external = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const env = { LEADS: { fetch: async () => Response.json({ ok: false }, { status: 404 }) } };
    for (const { domain } of loadAllDomainConfigs()) {
      for (const path of ['/', '/terms', '/privacy', '/verify']) {
        const res = await worker.fetch(new Request('https://' + domain + path), env, { waitUntil() {} });
        assert.equal(res.status, 200, domain + path);
        const body = await res.text();
        assert.equal(body.match(/data-bn="icon-sprite"/g)?.length, 1, domain + path);
        assert.doesNotMatch(body, /<script data-bn="appearance"|← Back to|&times;/);
        const names = path === '/verify' ? ['back'] : ['system', 'light', 'dark'];
        if (body.includes('class="cmp-close"')) names.push('close');
        for (const name of names) {
          assert.ok(body.includes('<use href="#bn-icon-' + name + '"'), name + ' on ' + domain + path);
          assert.equal(body.split('id="bn-icon-' + name + '"').length, 2);
        }
        if (path !== '/verify') {
          const footer = body.match(/<footer [^>]*data-bn="site-footer"[^>]*>[\s\S]*?<\/footer>/)?.[0];
          assert.match(footer, /<fieldset data-bn="appearance" data-scope="page">/);
          assert.equal(footer.match(/name="bn-appearance"/g)?.length, 3);
          assert.equal(footer.split('href="/cookie-settings"').length, 2);
          assert.match(footer, /href="\/cookie-settings" data-cmp-open>Cookie settings<\/a>/);
          assert.match(footer, /data-cmp-dns data-cmp-open/);
        }
      }
    }
    assert.equal(external.mock.callCount(), 0);
  });

  it('checks lead links, persistent appearance and local type at each owner mount', async t => {
    const external = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const cookie = await ownerCookie();
    const env = {
      OWNER_AUTH_SECRET: OWNER_SECRET, OWNER_EMAILS: OWNER_EMAIL,
      LEADS: { fetch: async () => Response.json({
        leads: [], stats: { total: 0, last7: 0, last1: 0, sources: 0 }, sourceList: [], passkeys: [],
      }) },
    };
    for (const { slug, domain } of loadAllDomainConfigs()) {
      const mount = ['pendingbusiness', 't4bs'].includes(slug) ? '/owner' : '';
      const get = (path, method = 'GET', headers = {}) =>
        worker.fetch(new Request('https://private.' + domain + mount + path, { method, headers }), env);
      for (const suffix of ['', '/leads']) {
        assert.equal((await get(suffix)).status, 302);
        const res = await get(suffix, 'GET', { cookie });
        assert.equal(res.status, 200, domain + suffix);
        const html = await res.text();
        if (!suffix) {
          assert.ok(html.includes(`href="${mount}/leads"`), domain);
          assert.equal(html.includes(`href="${mount}/lead-form"`), slug === 'hipowerinc', domain);
        }
        const nonce = html.match(/<script data-bn="appearance" nonce="([^"]+)">/)[1];
        const csp = res.headers.get('content-security-policy');
        assert.equal(csp.match(/script-src [^;]+/)[0], "script-src 'nonce-" + nonce + "'");
        assert.equal(csp.match(/font-src [^;]+/)[0], "font-src 'self'");
        assert.match(res.headers.get('cache-control'), /no-store/);
        const files = [...html.matchAll(/@font-face\{[^}]+?url\("([^"]+)"\)/g)].map(m => m[1]);
        assert.equal(files.length, 3);
        for (const file of files) {
          assert.ok(file.startsWith(mount + '/_bn/fonts/'));
          const font = await get(file.slice(mount.length));
          assert.equal(font.status, 200);
          assert.equal(font.headers.get('set-cookie'), null);
          assert.equal(font.headers.get('cross-origin-resource-policy'), 'same-origin');
          assert.equal(font.headers.get('content-type'), 'font/woff2');
          assert.equal(Buffer.from(await font.arrayBuffer()).subarray(0,4).toString(), 'wOF2');
        }
      }
      assert.equal((await get('/_bn/fonts/alata-latin.woff2', 'HEAD')).body, null);
      assert.equal((await get('/_bn/fonts/alata-latin.woff2', 'POST')).status, 404);
      assert.equal((await get('/_bn/fonts/alata-latin.woff2?extra=1')).status, 404);
      assert.equal((await get('/_bn/fonts/unknown')).status, 404);
      const license = await (await get('/_bn/fonts/OFL.txt')).text();
      for (const name of ['Alata', 'Instrument Sans', 'Red Hat Mono', 'SIL OPEN FONT LICENSE']) assert.ok(license.includes(name));
      const login = await get('/login');
      assert.doesNotMatch(login.headers.get('content-security-policy') ?? '', /font-src/);
    }
    assert.equal(external.mock.callCount(), 0);
  });

  it('forwards private GreenPut contact requests only after owner sign-in (F22)', async t => {
    t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const cookie = await ownerCookie();
    const forwarded = [];
    const env = {
      OWNER_AUTH_SECRET: OWNER_SECRET, OWNER_EMAILS: OWNER_EMAIL,
      UPSTREAM_GREENPUT: { fetch: async request => {
        forwarded.push([request.method, new URL(request.url).pathname]);
        return new Response(null, { status: 204 });
      } },
    };
    const contact = 'https://private.greenput.com/contact';
    const anonymous = await worker.fetch(new Request(contact), env);
    assert.equal(anonymous.status, 302);
    assert.equal(anonymous.headers.get('location'), '/login');
    assert.equal((await worker.fetch(new Request(contact, { method: 'POST' }), env)).status, 403);
    assert.deepEqual(forwarded, []);
    for (const method of ['GET', 'POST']) {
      const res = await worker.fetch(new Request(contact, { method, headers: { cookie } }), env);
      assert.equal(res.status, 204);
    }
    assert.deepEqual(forwarded, [['GET', '/contact'], ['POST', '/contact']]);
  });

  it('resolveTurnstileSiteKey picks the right production widget per domain', () => {
    assert.equal(TURNSTILE_WIDGETS[WAVE1_KEY].includes('hipowerinc.com'), true);
    assert.equal(TURNSTILE_WIDGETS[WAVE2_KEY].includes('greenput.com'), true);
    assert.equal(resolveTurnstileSiteKey('hipowerinc.com', { TURNSTILE_SITE_KEY: WAVE1_KEY }), WAVE1_KEY);
    assert.equal(resolveTurnstileSiteKey('greenput.com', { TURNSTILE_SITE_KEY: WAVE1_KEY }), WAVE2_KEY);
    assert.equal(resolveTurnstileSiteKey('duganlabs.com', { TURNSTILE_SITE_KEY: WAVE1_KEY }), WAVE2_KEY);
    assert.equal(resolveTurnstileSiteKey('boxsized.com', { TURNSTILE_SITE_KEY: WAVE2_KEY }), WAVE1_KEY);
    assert.equal(resolveTurnstileSiteKey('greenput.com', { TURNSTILE_SITE_KEY: STAGING_KEY }), STAGING_KEY);
    assert.equal(
      resolveTurnstileSiteKey('greenput.com', { TURNSTILE_SITE_KEY: WAVE1_KEY, ALLOW_PREVIEW_HOST: 'true' }),
      WAVE1_KEY,
    );
    assert.equal(resolveTurnstileSiteKey('greenput.com', {}), '');
  });

  it('answers *.internal owner-session probes for PB (owner.internal) and T4BS (hub.internal)', async () => {
    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const env = {
      OWNER_AUTH_SECRET: OWNER_SECRET,
      OWNER_EMAILS: OWNER_EMAIL,
      APP_PENDINGBUSINESS: {
        async fetch(input, init) {
          const req = input instanceof Request && !init ? input : new Request(input, init);
          const body = await req.json();
          return new Response(JSON.stringify({ member: body.email === 'member@example.com' }), {
            headers: { 'content-type': 'application/json' },
          });
        },
      },
    };

    const unauth = await worker.fetch(new Request('https://owner.internal/internal/owner-session'), env);
    assert.equal(unauth.status, 401);

    const ownerRes = await worker.fetch(
      new Request('https://owner.internal/internal/owner-session', {
        headers: { cookie: await ownerCookie(OWNER_EMAIL), 'x-owner-method': 'GET' },
      }),
      env,
    );
    assert.equal(ownerRes.status, 200);
    assert.deepEqual(await ownerRes.json(), { ok: true, email: OWNER_EMAIL, role: 'owner', primary: true });

    const memberRes = await worker.fetch(
      new Request('https://owner.internal/internal/owner-session', {
        headers: { cookie: await ownerCookie('member@example.com'), 'x-owner-method': 'GET' },
      }),
      env,
    );
    assert.equal(memberRes.status, 200);
    assert.deepEqual(await memberRes.json(), { ok: true, email: 'member@example.com', role: 'member', primary: false });

    // T4BS hub.internal must NOT admit PendingBusiness invited members.
    const t4bsMember = await worker.fetch(
      new Request('https://hub.internal/internal/owner-session', {
        headers: { cookie: await ownerCookie('member@example.com'), 'x-owner-method': 'GET' },
      }),
      env,
    );
    assert.equal(t4bsMember.status, 401);

    const t4bsOwner = await worker.fetch(
      new Request('https://hub.internal/internal/owner-session', {
        headers: { cookie: await ownerCookie(OWNER_EMAIL), 'x-owner-method': 'GET' },
      }),
      env,
    );
    assert.equal(t4bsOwner.status, 200);
    assert.deepEqual(await t4bsOwner.json(), { ok: true, email: OWNER_EMAIL, role: 'owner', primary: true });

    const other = await worker.fetch(new Request('https://owner.internal/other'), env);
    assert.equal(other.status, 404);
  });

  it('serves all 6 Wave 2 waitlists with Wave 2 Turnstile and separate owner redirects', async () => {
    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const env = { TURNSTILE_SITE_KEY: WAVE1_KEY };

    for (const domain of ['warrendugan.com', 'duganlabs.com', 'pendingbusiness.com', 't4bs.com', 'basenative.com', 'greenput.com']) {
      const res = await worker.fetch(new Request(`https://${domain}/`), env);
      assert.equal(res.status, 200, `${domain} apex status`);
      const html = await res.text();
      assert.ok(html.includes('>Join waitlist</button>'));
      assert.ok(!html.includes('<p class="signin">'));
      assert.ok(html.includes(`data-sitekey="${WAVE2_KEY}"`), `${domain} uses Wave 2 Turnstile widget`);
    }

    const gpHtml = await (await worker.fetch(new Request('https://greenput.com/'), env)).text();
    assert.ok(gpHtml.includes('placeholder="you@company.com"'));

    // Apex /app and /login redirect cleanly to /owner/* on PB and T4BS.
    const pbLogin = await worker.fetch(new Request('https://pendingbusiness.com/login'), env);
    assert.equal(pbLogin.status, 301);
    assert.equal(pbLogin.headers.get('location'), 'https://private.pendingbusiness.com/owner/login');

    const t4bsApp = await worker.fetch(new Request('https://t4bs.com/app'), env);
    assert.equal(t4bsApp.status, 301);
    assert.equal(t4bsApp.headers.get('location'), 'https://private.t4bs.com/owner');
  });

  it('serves private hubs, upstreams, /admin, /scorecard, /_mail/test, /owner/login, and GAME_DB passkeys', async () => {
    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const cookie = await ownerCookie(OWNER_EMAIL);
    const leads = {
      async fetch(input) {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.pathname === '/passkeys/list') {
          return new Response(JSON.stringify({ passkeys: [] }), { headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({ ok: true, leads: [], total: 0, passkeys: [] }), { headers: { 'content-type': 'application/json' } });
      },
    };
    const fakeUpstream = (label) => ({
      fetch: async (req) => new Response(`upstream:${label}:${new URL(req.url).pathname}`, {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      }),
    });
    const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const spki = Buffer.from(await crypto.subtle.exportKey('spki', keyPair.publicKey)).toString('base64url');
    const fakeGameDb = {
      prepare() {
        return {
          all: async () => ({
            results: [{ credential_id: 'game-cred-1', handle: 'wmd', public_key: spki, counter: 1, rp_id: 't4bs.com' }],
          }),
          bind() {
            return { run: async () => ({ ok: true }) };
          },
        };
      },
    };
    const env = {
      OWNER_AUTH_SECRET: OWNER_SECRET,
      OWNER_EMAILS: OWNER_EMAIL,
      LEADS: leads,
      UPSTREAM_DUGANLABS: fakeUpstream('duganlabs'),
      UPSTREAM_WARRENDUGAN: fakeUpstream('warrendugan'),
      UPSTREAM_GREENPUT: fakeUpstream('greenput'),
      GAME_DB: fakeGameDb,
    };

    // duganlabs /pm, /scorecard, /site behind owner session
    const dlPm = await worker.fetch(new Request('https://private.duganlabs.com/pm', { headers: { cookie } }), env);
    assert.equal(dlPm.status, 200);
    const dlScore = await worker.fetch(new Request('https://private.duganlabs.com/scorecard', { headers: { cookie } }), env);
    assert.equal(dlScore.status, 200);
    const dlSite = await worker.fetch(new Request('https://private.duganlabs.com/site', { headers: { cookie } }), env);
    assert.equal(dlSite.status, 200);
    assert.equal(await dlSite.text(), 'upstream:duganlabs:/');

    // greenput /admin + /_mail/test gated (404 when secrets unset)
    const gpAdminUnauth = await worker.fetch(new Request('https://private.greenput.com/admin'), env);
    assert.equal(gpAdminUnauth.status, 302);
    const gpAdmin = await worker.fetch(new Request('https://private.greenput.com/admin', { headers: { cookie } }), env);
    assert.equal(gpAdmin.status, 200);
    const mailTest = await worker.fetch(new Request('https://greenput.com/_mail/test', { method: 'POST' }), env);
    assert.equal(mailTest.status, 404);

    // warrendugan /site
    const wdSite = await worker.fetch(new Request('https://private.warrendugan.com/site', { headers: { cookie } }), env);
    assert.equal(wdSite.status, 200);
    assert.equal(await wdSite.text(), 'upstream:warrendugan:/');

    // basenative /playground/ redirects unauthenticated to /login (never leaks upstream)
    const bnPlay = await worker.fetch(new Request('https://private.basenative.com/playground/'), env);
    assert.equal(bnPlay.status, 302);
    assert.equal(bnPlay.headers.get('location'), '/login');

    // pendingbusiness /owner/login
    const pbOwnerLogin = await worker.fetch(new Request('https://private.pendingbusiness.com/owner/login'), env);
    assert.equal(pbOwnerLogin.status, 200);

    // t4bs /owner/login + GAME_DB passkey options
    const t4bsOwnerLogin = await worker.fetch(new Request('https://private.t4bs.com/owner/login'), env);
    assert.equal(t4bsOwnerLogin.status, 200);
    const t4bsOpts = await worker.fetch(
      new Request('https://private.t4bs.com/owner/api/auth/login/options', { method: 'POST' }),
      env,
    );
    assert.equal(t4bsOpts.status, 200);
    const optsJson = await t4bsOpts.json();
    assert.ok(Array.isArray(optsJson.allowCredentials));
    assert.ok(optsJson.allowCredentials.some((c) => c.id === 'game-cred-1'));
  });

  it('declares exact <slug>.greenput.com/* routes and redirects with x-greenput-tenant', async () => {
    const slugs = [
      'basenative',
      'boxsized',
      'duganlabs',
      'hipowerinc',
      'pendingbusiness',
      't4bs',
      'theduganhouse',
      'visitnorthwood',
      'warrendugan',
      'warrenmd',
    ];
    const wrangler = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
    const topLevel = wrangler.split(/\r?\n\[/)[0];
    assert.ok(
      topLevel.includes('{ pattern = "greenput.com/*", zone_name = "greenput.com" }'),
      'keeps greenput.com apex route intact',
    );
    for (const slug of slugs) {
      const expectedRoute = `{ pattern = "${slug}.greenput.com/*", zone_name = "greenput.com" }`;
      assert.ok(topLevel.includes(expectedRoute), `missing top-level route ${expectedRoute}`);
    }

    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const env = { TURNSTILE_SITE_KEY: WAVE1_KEY };

    for (const slug of slugs) {
      const domain = `${slug}.com`;
      const res = await worker.fetch(new Request(`https://${slug}.greenput.com/`), env);
      assert.equal(res.status, 301, `${slug}.greenput.com redirect status`);
      assert.equal(res.headers.get('location'), `https://${domain}/`, `${slug}.greenput.com redirect location`);
      assert.equal(res.headers.get('x-greenput-tenant'), slug, `${slug}.greenput.com tenant header`);

      const wwwRes = await worker.fetch(new Request(`https://www.${domain}/`), env);
      assert.equal(wwwRes.status, 301, `www.${domain} redirect status`);
      assert.equal(wwwRes.headers.get('location'), `https://${domain}/`, `www.${domain} redirect location`);
      assert.equal(wwwRes.headers.get('x-greenput-tenant'), slug, `www.${domain} tenant header`);
    }

    const apexRes = await worker.fetch(new Request('https://greenput.com/'), env);
    assert.equal(apexRes.status, 200, 'greenput.com apex stays 200');
    assert.equal(apexRes.headers.get('x-greenput-tenant'), 'greenput', 'greenput.com apex tenant header');
  });

  it('redirects plaintext http requests to https and preserves localhost and POST method', async () => {
    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const env = { TURNSTILE_SITE_KEY: WAVE1_KEY };

    for (const [rawUrl, expectedLoc] of [
      ['http://boxsized.com/', 'https://boxsized.com/'],
      ['http://private.boxsized.com/login', 'https://private.boxsized.com/login'],
      ['http://hipowerinc.com/privacy?x=1', 'https://hipowerinc.com/privacy?x=1'],
    ]) {
      const res = await worker.fetch(new Request(rawUrl), env);
      assert.equal(res.status, 301, `${rawUrl} status`);
      assert.equal(res.headers.get('location'), expectedLoc, `${rawUrl} location`);
      assert.ok(res.headers.get('strict-transport-security'), `${rawUrl} HSTS header`);
    }

    const postRes = await worker.fetch(
      new Request('http://hipowerinc.com/api/lead', { method: 'POST' }),
      env,
    );
    assert.equal(postRes.status, 308, 'POST http->https returns 308');
    assert.equal(postRes.headers.get('location'), 'https://hipowerinc.com/api/lead');

    const localRes = await worker.fetch(new Request('http://localhost/'), env);
    assert.notEqual(localRes.status, 301, 'localhost must not redirect to https');
    assert.notEqual(localRes.status, 308, 'localhost must not redirect to https');
  });

  it('uses the shared material and fixed font set on mapped public apex pages only', async () => {
    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const get = (url, method = 'GET') => worker.fetch(new Request('https://' + url, { method }), {});
    const files = ['alata-latin.woff2', 'instrument-sans-latin-variable.woff2', 'red-hat-mono-latin-variable.woff2'];
    for (const { domain } of loadAllDomainConfigs()) {
      const home = await get(domain + '/');
      assert.match(home.headers.get('content-security-policy'), /font-src 'self'(?:;|$)/);
      const document = await home.text();
      assert.match(document, /--glass-pane:/);
      for (const name of files) {
        const path = '/_bn/fonts/' + name;
        assert.ok(document.includes('url("' + path + '")'));
        const response = await get(domain + path);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-type'), 'font/woff2');
        assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
        assert.equal(response.headers.get('set-cookie'), null);
        assert.equal(Buffer.from(await response.arrayBuffer()).toString('ascii', 0, 4), 'wOF2');
        const head = await get(domain + path, 'HEAD');
        assert.equal(head.status, 200);
        assert.equal(head.body, null);
      }
    }
    const file = '/_bn/fonts/' + files[0];
    for (const [url, method] of [['unknown.invalid' + file], ['greenput.com' + file + '?v=1'],
      ['greenput.com/_bn/fonts/missing.woff2'], ['greenput.com' + file, 'POST']]) {
      const denied = await get(url, method);
      assert.equal(denied.status, 404);
      assert.match(denied.headers.get('cache-control'), /no-store/);
    }
    const missing = await get('greenput.com/missing');
    assert.equal(missing.status, 404);
    assert.doesNotMatch(missing.headers.get('content-security-policy'), /font-src/);
    assert.doesNotMatch(await missing.text(), /@font-face/);
  });

  it('reserves private links for footer Owner sign in on all 11 apexes', async () => {
    const worker = createTenantSiteWorker({ store: makeAllDomainStore(), enablePrivateApps: true });
    const env = { TURNSTILE_SITE_KEY: WAVE1_KEY };
    const configs = loadAllDomainConfigs();
    assert.equal(configs.length, 11);

    for (const cfg of configs) {
      const res = await worker.fetch(new Request(`https://${cfg.domain}/`), env);
      assert.equal(res.status, 200, `${cfg.domain} apex status`);
      const html = await res.text();
      const headerMatch = html.match(/<header[\s\S]*?<\/header>/);
      const footerMatch = html.match(/<footer class="foot"[\s\S]*?<\/footer>/);
      assert.ok(headerMatch, `${cfg.domain} missing <header>`);
      assert.ok(footerMatch, `${cfg.domain} missing <footer class="foot">`);
      assert.ok(!headerMatch[0].includes('Owner sign in'), `${cfg.domain} must not put Owner sign in in header`);
      const expectedHref = cfg.slug === 'pendingbusiness' || cfg.slug === 't4bs'
        ? `https://private.${cfg.domain}/owner`
        : `https://private.${cfg.domain}/`;
      assert.ok(
        footerMatch[0].includes(`<a href="${expectedHref}">Owner sign in</a>`),
        `${cfg.domain} footer missing Owner sign in link to ${expectedHref}`,
      );
      assert.equal(html.match(/<a [^>]*href="https:\/\/private\./g)?.length, 1, cfg.domain);
      const settings = await worker.fetch(new Request('https://' + cfg.domain + '/cookie-settings'), env);
      assert.equal(settings.status, 200, cfg.domain);
      const controls = (await settings.text()).match(/<footer\b[\s\S]*?<\/footer>/)?.[0];
      assert.ok(controls?.includes('<a href="' + expectedHref + '">Owner sign in</a>'), cfg.domain + ' settings owner link');
      assert.ok(controls.includes('href="/cookie-settings#dl-cmp-sale-share"'), cfg.domain + ' no-script opt-out');
    }
  });
});
