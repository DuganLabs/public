// Run after PendingBusiness site build. Compiled application Worker, shared gateway,
// and real migrated SQLite stores all remain local; no provider/network fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, extname } from 'node:path';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';
import { createSqliteD1, signIn } from '../../../apps/pendingbusiness/private/workspace/worker/test/helpers/sqlite-d1.ts';
const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const { build } = createRequire(new URL('../../../apps/pendingbusiness/private/workspace/apps/site/package.json', import.meta.url))('esbuild');
const workspace = resolve('apps/pendingbusiness/private/workspace');
const dist = resolve(workspace, 'dist/site');
const origin = 'https://app.pendingbusiness.com';
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

test('compiled owner settings persist, split preview remains stable on appearance changes, and invalid reserves preserve history', { timeout: 60000 }, async t => {
  const compiled = await build({ entryPoints: [resolve(workspace, 'worker/src/index.ts')], bundle: true,
    platform: 'node', format: 'esm', write: false });
  const { default: app } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  for (const width of [320, 1440]) {
    await t.test(String(width), async t => {
      const site = d1();
      site.db.exec(buildSeedSql());
      const treasury = createSqliteD1();
      t.after(() => { site.db.close(); treasury.raw.close(); });
      const owner = signIn(treasury.raw, { handle: 'synthetic-owner', email: 'example-owner@example.com' });
      const peer = signIn(treasury.raw, { handle: 'synthetic-peer', email: 'example-peer@example.com' });
      treasury.raw.prepare('UPDATE users SET monthly_living_expenses=?, liquidity_floor_monthly=? WHERE id=?').run(100, 50, owner.id);
      treasury.raw.prepare('UPDATE users SET monthly_living_expenses=?, liquidity_floor_monthly=? WHERE id=?').run(300, 40, peer.id);
      const insert = treasury.raw.prepare('INSERT INTO liabilities (user_id,label,principal,rate_apr,min_payment_monthly,type,priority) VALUES (?,?,?,?,?,?,?)');
      insert.run(owner.id,'Example card A',100,0.18,10,'cc',100);
      insert.run(owner.id,'Example card B',200,0.1,20,'cc',100);
      const upstream = [];
      const gateway = createTenantSiteWorker();
      const env = { DB: site.DB, PENDINGBUSINESS_APP_ENABLED: 'true', GREENPUT_OWNER_ID: crypto.randomUUID(),
        OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'example-owner@example.com,example-peer@example.com',
        LEADS: { async fetch() { return new Response(null, { status: 404 }); } } };
      const appEnv = { DB: treasury.db, OWNER: { fetch: (input, init) => gateway.fetch(new Request(input, init), env) },
        ASSETS: { async fetch(req) {
          const path = new URL(req.url).pathname.slice(1);
          if (!/^[a-zA-Z0-9._-]+$/.test(path)) return new Response(null, { status: 404 });
          const file = resolve(dist, path);
          if (!existsSync(file)) return new Response(null, { status: 404 });
          return new Response(readFileSync(file), { headers: { 'content-type': mime[extname(path)] ?? 'application/octet-stream' } });
        } } };
      env.APP_PENDINGBUSINESS = { fetch(req) {
        upstream.push({ path: new URL(req.url).pathname, method: req.method });
        return app.fetch(req, appEnv, { waitUntil() {} });
      } };
      const cookie = 'dl_owner_session=' + await signOwnerSession('example-owner@example.com', env.OWNER_AUTH_SECRET);
      const peerCookie = 'dl_owner_session=' + await signOwnerSession('example-peer@example.com', env.OWNER_AUTH_SECRET);
      const call = (path, method = 'GET', body, who = cookie) => gateway.fetch(new Request(origin + path, {
        method, headers: { cookie: who, origin, 'content-type':'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }), env);
      assert.equal((await call('/api/household', 'GET', undefined, peerCookie)).status, 403);
      for (const field of ['monthlyLivingExpenses','liquidityFloorMonthly']) {
        const refused = await call('/api/household', 'PATCH', { [field]: 1.001 });
        assert.equal(refused.status, 400);
        assert.equal((await refused.json()).error.field, field);
      }
      const page = await browser.newPage({ viewport: { width, height: 900 },
        serviceWorkers:'block', offline:true, bypassCSP:false, colorScheme:'light' });
      t.after(() => page.close());
      page.setDefaultTimeout(10000);
      const external = [];
      const errors = [];
      const api = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
        if (url.pathname.startsWith('/api/')) api.push(url.pathname);
        const res = await gateway.fetch(new Request(req.url(), {
          method: req.method(), headers: { ...req.headers(), cookie },
          ...(req.postDataBuffer() ? { body: req.postDataBuffer() } : {}),
        }), env);
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers),
          body: Buffer.from(await res.arrayBuffer()) });
      });
      await page.goto(origin + '/settings');
      const expense = page.locator('#household-living-expenses');
      const floor = page.locator('#household-liquidity-floor');
      await page.waitForFunction(() => document.querySelector('#household-living-expenses')?.value === '100');
      const submit = page.locator('#household-form button[type=submit]');
      await expense.fill('100.251');
      const beforeInvalid = upstream.filter(r => r.path === '/api/household' && r.method === 'PATCH').length;
      await submit.click();
      assert.match(await page.locator('#household-status').textContent(), /two decimal places/);
      assert.equal(upstream.filter(r => r.path === '/api/household' && r.method === 'PATCH').length, beforeInvalid);
      await expense.fill('100.25');
      await floor.fill('50.50');
      await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/household') && r.request().method() === 'PATCH' && r.status() === 200), submit.click()]);
      const persisted = (await (await call('/api/household')).json()).household;
      assert.equal(persisted.monthlyLivingExpenses, 100.25);
      assert.equal(persisted.liquidityFloorMonthly, 50.5);
      assert.equal(treasury.raw.prepare('SELECT monthly_living_expenses FROM users WHERE id=?').get(peer.id).monthly_living_expenses,300);
      await page.goto(origin + '/app');
      const scenarioInput = page.locator('#greenput-input');
      await scenarioInput.fill('1000');
      await page.waitForFunction(() => /across 2 balances/.test(document.querySelector('#allocation-note')?.textContent ?? ''));
      await page.locator('#scenario-save').click();
      await page.waitForFunction(() => document.querySelector('#scenario-status')?.textContent === 'Saved.');
      const history = treasury.raw.prepare('SELECT count(*) AS n FROM scenarios WHERE user_id=?').get(owner.id).n;
      assert.equal(history, 1);
      const before = { api:api.length, input:await scenarioInput.inputValue(), note:await page.locator('#allocation-note').textContent(),
        magi:await page.locator('#wf-magi').textContent() };
      const dark = page.locator('fieldset[data-bn=appearance] input[value=dark]');
      await dark.focus();
      await dark.press('Space');
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
      assert.equal(await scenarioInput.inputValue(),before.input);
      assert.equal(await page.locator('#allocation-note').textContent(),before.note);
      assert.equal(await page.locator('#wf-magi').textContent(),before.magi);
      assert.equal(api.length,before.api);
      assert.equal(treasury.raw.prepare('SELECT count(*) AS n FROM scenarios WHERE user_id=?').get(owner.id).n,history);
      treasury.raw.prepare('UPDATE users SET liquidity_floor_monthly=? WHERE id=?').run(50.501, owner.id);
      for (const persist of [false,true]) {
        const blocked = await call('/api/scenario', 'POST', { greenputMonthlyNet:1000,persist });
        assert.equal(blocked.status,409);
        const body = await blocked.json();
        assert.equal(body.error.field,'liquidityFloorMonthly');
        assert.equal(body.waterfall,undefined);
      }
      assert.equal(treasury.raw.prepare('SELECT count(*) AS n FROM scenarios WHERE user_id=?').get(owner.id).n,history);
      await scenarioInput.fill('1001');
      await page.waitForFunction(() => /liquidity floor/.test(document.querySelector('#scenario-status')?.textContent ?? ''));
      assert.doesNotMatch(await page.locator('#allocation-note').textContent(), /across 2 balances/);
      await page.goto(origin + '/settings');
      await page.waitForFunction(() => document.querySelector('#household-liquidity-floor')?.value === '50.501');
      await floor.fill('50.50');
      await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/household') && r.request().method() === 'PATCH' && r.status() === 200), submit.click()]);
      const repaired = await call('/api/scenario','POST',{ greenputMonthlyNet:1000,persist:false });
      assert.equal(repaired.status,200);
      assert.equal((await repaired.json()).waterfall.debtAvalanche.allocations.length,2);
      assert.equal(treasury.raw.prepare('SELECT count(*) AS n FROM scenarios WHERE user_id=?').get(owner.id).n,history);
      assert.ok(!upstream.some(r => r.path.startsWith('/api/plaid')));
      assert.deepEqual(external,[]);
      assert.deepEqual(errors,[]);
    });
  }
});
