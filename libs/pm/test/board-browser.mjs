import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { pmUpstream } from '../src/handler.js';
import { loadPm } from '../src/model.js';
import { board, brief, product } from './fixtures.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const content = { name: 'Demo', domain: 'example.com', theme: { accent: '#2255aa' } };

test('the PM board reflows and supports keyboard filtering and lane navigation', async t => {
  const browser = process.env.CHROMIUM_PATH
    ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await launchBrowser(chromium);
  t.after(() => browser.close());
  const pm = loadPm({ app: 'demo', product, board, briefs: { 'F1-thing.md': brief } });
  pm.project.backlog.push({ id: 'T6', title: 'Cancelled', status: 'dropped', props: {} });
  Object.assign(pm.project.backlog[0], {
    id: 'T999999', title: 'Improve payment reliability for returning customers',
    props: { source: 'https://example.com/' + 'abc123'.repeat(24) },
  });
  const upstream = pmUpstream({ content, pm });
  const request = new Request('https://private.example.com/pm');
  async function render(options) {
    const page = await browser.newPage({ offline: true, reducedMotion: 'reduce', ...options });
    page.setDefaultTimeout(4000);
    const res = await upstream(request, {}, { role: 'owner', email: 'owner@example.com' });
    const body = await res.text();
    await page.route('**/*', route => route.request().url() === request.url && route.request().method() === 'GET'
      ? route.fulfill({ headers: Object.fromEntries(res.headers), body }) : route.abort());
    await page.goto(request.url);
    return page;
  }

  for (const [width, colorScheme] of [[320, 'light'], [410, 'dark'], [960, 'light'], [1440, 'dark']]) {
    const page = await render({ viewport: { width, height: 844 }, colorScheme });
    const fit = await page.locator('#board').evaluate(root => {
      const [first, second] = root.querySelectorAll('.col');
      return {
        stacked: second.offsetTop > first.offsetTop,
        titleWidth: first.querySelector('.t').parentElement.clientWidth,
        overflow: [document.documentElement, root, ...root.querySelectorAll('*')].some(el =>
          el.clientWidth && el.scrollWidth > el.clientWidth + 1),
      };
    });
    assert.equal(fit.stacked, width <= 410);
    assert.ok(fit.titleWidth >= 220, 'room for readable text at ' + width);
    assert.equal(fit.overflow, false, 'card and page fit at ' + width);

    const all = page.getByRole('button', { name: 'Everything' });
    const open = page.getByRole('button', { name: 'Open work' });
    await all.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    assert.equal(await open.getAttribute('aria-pressed'), 'true');
    assert.ok(await open.evaluate(el => el.matches(':focus-visible')));
    assert.equal(await page.locator('#board-live').textContent(), '4 cards shown');
    assert.equal(await page.locator('#board .col:visible').count(), 4);
    assert.equal(await page.locator('#board [data-open="false"]:visible').count(), 0);
    assert.equal(await page.locator('#col-Done, a[href="#col-Done"]').filter({ visible: true }).count(), 0);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    assert.equal(await all.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#board-live').textContent(), '6 cards shown');
    assert.equal(await page.locator('#board .item:visible').count(), 6);
    await page.getByRole('link', { name: 'Done', exact: true }).press('Enter');
    await page.locator('#col-Done:focus').waitFor();
    assert.ok(await page.locator('#col-Done').evaluate(el =>
      el.getBoundingClientRect().top >= document.querySelector('.bar').getBoundingClientRect().bottom));
    await page.close();
  }

  const staticPage = await render({ javaScriptEnabled: false });
  assert.equal(await staticPage.locator('pm-filter').isVisible(), false);
  assert.equal(await staticPage.locator('#board .item:visible').count(), 6);
  pm.project.backlog = pm.project.backlog.filter(it => ['done', 'dropped'].includes(it.status));
  const closed = await render();
  await closed.getByRole('button', { name: 'Open work' }).press('Enter');
  assert.equal(await closed.locator('#board').isVisible(), false);
  assert.equal(await closed.locator('#board-live').innerText(), 'No open work.');
  await closed.getByRole('button', { name: 'Everything' }).press('Space');
  assert.equal(await closed.locator('#board .col:visible').count(), 7);
  assert.equal(await closed.locator('#board .item:visible').count(), 2);
});
