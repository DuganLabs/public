// Offline only. The tenant Worker renders the real private page and serves the
// fonts with its normal CSP. Only API reads are fulfilled from synthetic rows.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { memoryTenantConfigStore } from '@duganlabs/greenput';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../../libs/basenative/src/auth/webauthn.js';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { createTenantSiteWorker } from '../src/index.js';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const output = new URL('../../../dist/audit/greenput-owner/', import.meta.url);
const origin = 'https://private.greenput.com';
const api = 'https://api.greenput.com/api/admin/';
const env = { OWNER_EMAILS: 'owner@example.com', OWNER_AUTH_SECRET: crypto.randomUUID() };
const store = memoryTenantConfigStore();
const domains = loadAllDomainConfigs();
const gp = domains.find(site => site.slug === 'greenput');
store.publishVersion(1, gp.manifest, { slug: gp.slug });
for (const h of gp.hostnames) store.registerHostname({ hostname: h.hostname, tenantId: 1, role: h.role, customDomainActive: true });
const worker = createTenantSiteWorker({ store, enablePrivateApps: true });
const cookie = OWNER_SESSION_COOKIE + '=' + await signOwnerSession(env.OWNER_EMAILS, env.OWNER_AUTH_SECRET);
const render = url => worker.fetch(new Request(url, { headers: { cookie } }), env);
const created_at = '2026-09-15 11:15:00';
const users = [{ first_name: 'Sample', last_name: 'Owner', email: 'staff@example.com', role: 'owner', workspace_name: 'North Shore Services' }];
const workspace = { id: 'example', name: users[0].workspace_name, user_count: 1, lead_count: 12, job_count: 7, billing_status: 'trialing', created_at };
const responses = {
  'auth/me': { user: { email: 'sample@example.com', isAdmin: true } },
  metrics: { workspaces: 2, users: 4, jobs: 10, leads: 19, revenue: 999999 },
  workspaces: [workspace, { ...workspace, id: 'garden', name: 'Garden & Stone', user_count: 3, lead_count: 7, job_count: 3 }],
  'workspaces/example': { ...workspace, users }, users,
  activity: [{ created_at, action: 'created', entity_type: 'job', ...users[0] }],
};

mkdirSync(output, { recursive: true });
const browser = await launchBrowser(chromium);
try {
  for (const width of [320, 390, 1440]) for (const colorScheme of ['light', 'dark']) {
    const touch = width < 600, errors = [];
    const page = await browser.newPage({ offline: true, bypassCSP: false, serviceWorkers: 'block', colorScheme,
      hasTouch: touch, viewport: { width, height: touch ? 844 : 1000 } });
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });
    let signedIn = true;
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() === 'GET' && url.origin === origin &&
          (url.pathname === '/admin' || url.pathname.startsWith('/_bn/fonts/'))) {
        const response = await render(url.href);
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
      }
      if (request.method() === 'GET' && url.origin === origin && url.pathname.startsWith('/favicon')) {
        return route.fulfill({ status: 204 });
      }
      const key = url.href.slice(api.length).split('?')[0];
      if (request.method() !== 'GET' || !url.href.startsWith(api) || !Object.hasOwn(responses, key)) {
        errors.push('Unexpected request ' + url.pathname);
        return route.abort();
      }
      const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' };
      if (!signedIn) return route.fulfill({ headers, status: 401, json: {} });
      const data = url.searchParams.get('q') === 'missing' ? [] : responses[key];
      return route.fulfill({ headers, json: { data, meta: { page: 1, perPage: 20, total: data.length } } });
    });
    const capture = async (state, fullPage = false) => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ path: fileURLToPath(new URL(width + '-' + colorScheme + '-' + state + '.png', output)), fullPage, animations: 'disabled' });
    };
    const response = await page.goto(origin + '/admin');
    assert.equal(response.status(), 200);
    assert.match(response.headers()['content-security-policy'], /style-src 'nonce-[^']+'/);
    assert.match(response.headers()['cache-control'], /no-store/);
    const details = page.getByRole('button', { name: 'View details for North Shore Services' });
    await details.waitFor();
    await page.locator('#activity-body time').waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => [...document.fonts].some(f => f.status === 'loaded' && f.family.includes('Instrument Sans'))));
    const sites = page.getByRole('navigation', { name: 'Private sites' }).getByRole('link');
    assert.equal(await sites.count(), 11);
    for (const { domain, slug } of domains) {
      const mount = ['pendingbusiness', 't4bs'].includes(slug) ? '/owner' : '/';
      const site = sites.filter({ hasText: domain });
      assert.equal(await site.getAttribute('href'), 'https://private.' + domain + mount);
    }
    const portals = page.getByRole('navigation', { name: 'GreenPut portals' });
    for (const [name, path] of [['Business portal', '/settings?tab=platform'], ['Customer portal', '/portal/login']]) {
      const link = portals.getByRole('link', { name, exact: true });
      assert.equal(await link.getAttribute('href'), 'https://app.greenput.com' + path);
    }
    assert.ok(await page.locator('.bar .brand').evaluate(el => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) if (node.textContent.trim() === 'GreenPut') {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length === 1;
      }
      return false;
    }), 'brand stays on one line');
    const workspaces = page.getByRole('table', { name: 'Workspaces', exact: true });
    const members = page.getByRole('table', { name: 'Users', exact: true });
    await members.getByRole('rowheader', { name: 'Sample Owner' }).waitFor();
    assert.deepEqual(await workspaces.getByRole('rowheader').allInnerTexts(), ['North Shore Services', 'Garden & Stone']);
    assert.deepEqual(await members.getByRole('cell').allInnerTexts(), ['staff@example.com', 'Owner', 'North Shore Services']);
    const activity = page.locator('#activity-body');
    await activity.getByText('Job created', { exact: true }).waitFor();
    await activity.getByText('North Shore Services', { exact: true }).waitFor();
    assert.doesNotMatch(await activity.innerText(), /Sample Owner|staff@example/);
    assert.equal(await page.locator('#sec-flags, a[href="#sec-flags"]').count(), 0);
    assert.doesNotMatch(await page.locator('main').innerText(), /electrical panel|intake_panel_photo/i);
    const theme = page.locator('footer [data-bn=appearance]');
    assert.equal(await theme.isVisible(), true);
    if (touch) assert.ok((await theme.boundingBox()).width < 170, 'compact appearance switcher');
    for (const name of ['System', 'Light', 'Dark']) {
      const box = await theme.getByRole('radio', { name, exact: true }).boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, 'preserve touch targets');
    }
    assert.deepEqual(await page.locator('[data-count]').allTextContents(), ['2', '4', '19', '10']);
    assert.doesNotMatch(await page.locator('#metrics-body').innerText(), /999|revenue/i);
    await capture('overview');
    await capture('full', true);
    await sites.first().focus();
    await page.keyboard.press('Tab');
    assert.ok(await sites.nth(1).evaluate(el => el === document.activeElement && el.matches(':focus-visible')));
    const activate = target => touch ? target.tap() : target.press('Enter');
    await activate(details);
    const heading = page.getByRole('region', { name: 'Workspace details' }).locator('h3');
    await heading.waitFor();
    assert.ok(await heading.evaluate(el => el === document.activeElement));
    await page.waitForFunction(() => {
      const panel = document.querySelector('[data-bn="record-detail"]').getBoundingClientRect();
      return panel.top >= 0 && panel.bottom <= innerHeight + 1;
    });
    await capture('detail');
    const remove = page.getByRole('button', { name: 'Delete workspace North Shore Services' });
    await activate(remove);
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.ok(await dialog.getByRole('button', { name: 'Cancel' }).evaluate(el => el === document.activeElement));
    const contrast = await dialog.getByRole('button', { name: 'Delete workspace' }).evaluate(el => {
      function luminance(rgb) {
        const channels = rgb.match(/\d+/g).slice(0, 3).map(n => Number(n) / 255)
          .map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
        return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
      }
      const style = getComputedStyle(el);
      const pair = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => a - b);
      return (pair[1] + 0.05) / (pair[0] + 0.05);
    });
    assert.ok(contrast >= 4.5, 'confirmation contrast ' + contrast);
    await capture('confirm');
    await page.keyboard.press('Escape');
    assert.ok(await remove.evaluate(el => el === document.activeElement));
    const search = page.locator('#ws-q');
    await search.fill('missing');
    await search.press('Enter');
    await page.getByText('No workspaces match that search.').waitFor();
    assert.deepEqual(errors, []);
    signedIn = false;
    await page.reload();
    await page.getByRole('button', { name: 'Sign in with admin passkey' }).waitFor();
    assert.equal(await sites.count(), 11);
    assert.equal(await details.count(), 0);
    assert.equal(await page.getByRole('table').count(), 0);
    assert.equal(await activity.getByText('Job created', { exact: true }).count(), 0);
    assert.deepEqual(errors.filter(e => !e.includes('401')), []);
    await capture('api-signed-out');
    await page.close();
    console.log('Verified admin at', width, colorScheme, 'confirmation contrast', contrast.toFixed(2));
  }
} finally {
  await browser.close();
}
