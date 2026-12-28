import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateSiteManifest } from '@duganlabs/basenative';
import {
  memoryTenantConfigStore,
  validateTenantSiteConfig,
} from '../src/index.js';
import {
  DOMAIN_SOURCES,
  buildSeedSql,
  loadAllDomainConfigs,
} from '../../../tools/greenput/seed-all-domains.mjs';
import { createTenantSiteWorker } from '../../../services/tenant-site/src/index.js';

const EXPECTED_SLUGS = [
  'basenative',
  'boxsized',
  'duganlabs',
  'greenput',
  'hipowerinc',
  'pendingbusiness',
  't4bs',
  'theduganhouse',
  'visitnorthwood',
  'warrendugan',
  'warrenmd',
];

describe('all 11 domains migration proof (E19 / T920102)', () => {
  it('covers all 11 DuganLabs domains and validates every converted SiteManifest and tenant config', () => {
    const configs = loadAllDomainConfigs();
    assert.deepEqual(
      configs.map((c) => c.slug).sort(),
      EXPECTED_SLUGS,
    );
    assert.equal(DOMAIN_SOURCES.length, 11);

    for (const cfg of configs) {
      assert.equal(cfg.valid, true, `${cfg.slug}: ${cfg.errors.join('; ')}`);
      const mv = validateSiteManifest(cfg.manifest);
      assert.equal(mv.valid, true, `${cfg.slug} manifest: ${mv.errors.join('; ')}`);
      const cv = validateTenantSiteConfig({
        siteId: cfg.slug,
        tenantSlug: cfg.slug,
        hostnames: cfg.hostnames,
        manifest: cfg.manifest,
      });
      assert.equal(cv.valid, true, `${cfg.slug} config: ${cv.errors.join('; ')}`);

      // Apex, www, and private must be present for every domain.
      const roles = new Set(cfg.hostnames.map((h) => h.role));
      assert.ok(roles.has('public_apex'), `${cfg.slug} missing public_apex`);
      assert.ok(roles.has('public_www'), `${cfg.slug} missing public_www`);
      assert.ok(roles.has('private_owner'), `${cfg.slug} missing private_owner`);
    }
  });

  it('emits deterministic, idempotent D1 seed SQL compatible with 0004 + 0023 schemas', async () => {
    const configs = loadAllDomainConfigs();
    const sql1 = buildSeedSql(configs);
    const sql2 = buildSeedSql(configs);
    assert.equal(sql1, sql2, 'seed SQL must be byte-identical across runs');

    assert.match(sql1, /INSERT OR IGNORE INTO tenants/);
    assert.match(sql1, /INSERT OR IGNORE INTO tenant_site_configs/);
    assert.match(sql1, /INSERT OR IGNORE INTO tenant_hostnames/);
    assert.doesNotMatch(sql1, /INSERT OR REPLACE/);

    for (const cfg of configs) {
      assert.ok(sql1.includes(`'${cfg.slug}'`), `missing tenant slug ${cfg.slug}`);
      assert.ok(sql1.includes(`'${cfg.domain}'`), `missing apex ${cfg.domain}`);
      assert.ok(sql1.includes(`'www.${cfg.domain}'`), `missing www.${cfg.domain}`);
      assert.ok(sql1.includes(`'private.${cfg.domain}'`), `missing private.${cfg.domain}`);
      assert.ok(sql1.includes(`'${cfg.manifestSha256}'`), `missing sha256 for ${cfg.slug}`);
    }

    // Verify SQLite execution idempotency against the real migration DDL if node:sqlite is available.
    let DatabaseSync;
    try {
      ({ DatabaseSync } = await import('node:sqlite'));
    } catch {
      return;
    }
    const db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE leads (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT);
    `);
    const mig0004 = readFileSync(
      resolve(import.meta.dirname, '../../../services/leads/migrations/0004_tenants_routing.sql'),
      'utf8',
    );
    const mig0023 = readFileSync(
      resolve(import.meta.dirname, '../../../services/leads/migrations/0023_tenant_site_configs.sql'),
      'utf8',
    );
    db.exec(mig0004);
    db.exec(mig0023);

    // Run twice to prove idempotency.
    db.exec(sql1);
    db.exec(sql1);

    const tenantCount = db.prepare('SELECT COUNT(*) AS n FROM tenants').get().n;
    const configCount = db.prepare('SELECT COUNT(*) AS n FROM tenant_site_configs').get().n;
    const hostCount = db.prepare('SELECT COUNT(*) AS n FROM tenant_hostnames').get().n;
    assert.equal(tenantCount, 11);
    assert.equal(configCount, 11);
    // 11 * (apex + www + private) + 10 subdomains (all except greenput itself) = 43
    assert.equal(hostCount, 43);
    db.close();
  });

  it('seeds, resolves by apex + www + private, and renders valid BaseNative HTML with lead/Turnstile/consent parity for all 11 domains', async () => {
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

    const leadEvents = [];
    const leadsBinding = {
      async fetch(input, init = {}) {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url);
        if (url.pathname === '/lead' && req.method === 'POST') {
          leadEvents.push(await req.json());
          return new Response(JSON.stringify({ ok: true, id: leadEvents.length }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('Not found', { status: 404 });
      },
    };

    const worker = createTenantSiteWorker({ store });
    const env = {
      LEADS: leadsBinding,
      TURNSTILE_SITE_KEY: '0x4AAAAAA_ALL11_TEST',
      OWNER_EMAILS: 'owner@example.com',
      OWNER_AUTH_SECRET: 'test-only-fixture-auth-value',
    };

    for (const cfg of configs) {
      const wwwRes = await worker.fetch(new Request(`https://www.${cfg.domain}/`), env);
      assert.equal(wwwRes.status, 301, `www.${cfg.domain}/ should 301 redirect to apex`);
      assert.equal(wwwRes.headers.get('location'), `https://${cfg.domain}/`, `www.${cfg.domain}/ location`);

      const res = await worker.fetch(new Request(`https://${cfg.domain}/`), env);
      assert.equal(res.status, 200, `${cfg.domain}/ should return 200`);
      assert.equal(res.headers.get('x-greenput-tenant'), cfg.slug);
      assert.match(res.headers.get('content-security-policy') ?? '', /challenges\.cloudflare\.com/);

      const html = await res.text();
      assert.match(html, /<!doctype html>/i, `${cfg.domain} missing doctype`);
      assert.match(html, /data-turnstile-sitekey="0x4AAAAAA_ALL11_TEST"/, `${cfg.domain} missing Turnstile`);
      assert.match(html, /gtag\("consent","default"/, `${cfg.domain} missing Consent Mode v2`);
      assert.equal(html.includes('--bn-'), false, `${cfg.domain} leaked --bn-`);
      assert.equal(/\bstyle\s*=/i.test(html), false, `${cfg.domain} leaked inline style=`);

      // /privacy and /terms resolve cleanly on apex.
      for (const path of ['/privacy', '/terms']) {
        const res = await worker.fetch(new Request(`https://${cfg.domain}${path}`), env);
        assert.equal(res.status, 200, `${cfg.domain}${path} should return 200`);
        assert.equal(res.headers.get('x-greenput-tenant'), cfg.slug);
      }

      // Lead-form submission forwards with the domain's exact source slug.
      const form = new FormData();
      form.set('email', `test@${cfg.domain}`);
      form.set('consent', '1');
      form.set('cf-turnstile-response', `tok-${cfg.slug}`);
      const leadRes = await worker.fetch(
        new Request(`https://${cfg.domain}/api/lead`, {
          method: 'POST',
          headers: { accept: 'application/json' },
          body: form,
        }),
        env,
      );
      assert.equal(leadRes.status, 200, `${cfg.domain} /api/lead failed`);

      // private.<domain> resolves, serves /login, and gates /app behind passkey login.
      const privHome = await worker.fetch(new Request(`https://private.${cfg.domain}/`), env);
      assert.equal(privHome.status, 200, `private.${cfg.domain}/ failed`);
      assert.equal(privHome.headers.get('x-greenput-tenant'), cfg.slug);
      assert.match(await privHome.text(), /\/login/);

      const privLogin = await worker.fetch(new Request(`https://private.${cfg.domain}/login`), env);
      assert.equal(privLogin.status, 200, `private.${cfg.domain}/login failed`);
      assert.match(await privLogin.text(), /PasskeyAuthPage/);

      const privApp = await worker.fetch(new Request(`https://private.${cfg.domain}/app`), env);
      assert.equal(privApp.status, 302, `private.${cfg.domain}/app should redirect`);
      assert.equal(privApp.headers.get('location'), '/login');
    }

    assert.equal(leadEvents.length, 11);
    assert.deepEqual(
      leadEvents.map((e) => e.source).sort(),
      EXPECTED_SLUGS,
    );
  });
});
