// Synthetic owner session. Intercept redirects and assets as well as form posts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { householdFixture, origin } from './_household-projects.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/household-projects';

test('the signed-in household owner creates a project, edits a task and reads history offline', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  for (const width of [320, 390, 768, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const { worker, env, owner, db } = await householdFixture(t);
      const touch = width < 768;
      const page = await browser.newPage({ viewport: { width, height: 870 }, colorScheme, offline: true,
        hasTouch: touch, javaScriptEnabled: false, reducedMotion: 'reduce', serviceWorkers: 'block' });
      t.after(() => page.close());
      page.setDefaultTimeout(4500);
      await page.context().addCookies([{ url: origin, name: owner.split('=')[0],
        value: owner.slice(owner.indexOf('=') + 1), httpOnly: true, secure: true }]);
      const unexpected = [], posts = [];
      page.on('pageerror', error => unexpected.push(error.name));
      page.on('console', message => {
        if (message.text().includes('violates the following Content Security Policy')) unexpected.push('CSP');
      });
      // Intercept at Chromium's request boundary so that native 303 follow-ups
      // are dispatched through the Worker too, without relaxing the CSP.
      const client = await page.context().newCDPSession(page);
      await client.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
      client.on('Fetch.requestPaused', async ({ requestId, request }) => {
        const { origin: actual, pathname } = new URL(request.url);
        if (actual !== origin || !(pathname === '/' || pathname === '/projects' ||
            pathname.startsWith('/_bn/fonts/') || pathname.startsWith('/favicon'))) {
          unexpected.push('unexpected destination');
          return client.send('Fetch.failRequest', { requestId, errorReason: 'Failed' });
        }
        const response = await worker.fetch(new Request(request.url, {
          method: request.method, headers: request.headers,
          body: request.method === 'POST' ? request.postData : undefined,
        }), env);
        if (request.method === 'POST') posts.push([pathname, response.status]);
        if (pathname === '/projects' && response.status === 200) {
          if (!response.headers.get('content-security-policy')?.includes("form-action 'self'") ||
              !response.headers.get('cache-control')?.includes('no-store')) unexpected.push('missing private headers');
        }
        if (pathname.startsWith('/_bn/fonts/') && !response.ok) unexpected.push('missing font');
        const responseHeaders = Array.from(response.headers, ([name, value]) => ({ name, value }));
        await client.send('Fetch.fulfillRequest', { requestId, responseCode: response.status, responseHeaders,
          body: Buffer.from(await response.arrayBuffer()).toString('base64') });
      });
      async function activate(control) {
        if (touch) return control.tap();
        const before = await control.evaluate(el => getComputedStyle(el).backgroundColor);
        for (let i = 0; i < 16 && !await control.evaluate(el => el === document.activeElement); i++) {
          await page.keyboard.press('Tab');
        }
        // The shared native disclosure intentionally uses an underline and
        // tinted background, with a Highlight outline in forced colors.
        assert.ok(await control.evaluate((el, background) => {
          const style = getComputedStyle(el);
          if (el !== document.activeElement || !el.matches(':focus-visible')) return false;
          if (!el.matches('details > summary')) return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 1;
          const rect = el.getBoundingClientRect();
          return style.textDecorationLine.includes('underline') && parseFloat(style.textDecorationThickness) >= 2
            && style.textDecorationColor !== 'rgba(0, 0, 0, 0)'
            && style.backgroundColor !== background && style.backgroundColor !== 'rgba(0, 0, 0, 0)'
            && el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
        }, before));
        if (await control.evaluate(el => el.matches('details > summary'))) {
          const contrast = await control.evaluate(el => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            const color = value => {
              context.clearRect(0,0,1,1); context.fillStyle = value; context.fillRect(0,0,1,1);
              return [...context.getImageData(0,0,1,1).data];
            };
            const blend = (front, back) => front.slice(0,3).map((v,i) => v * front[3]/255 + back[i]*(1-front[3]/255));
            const ancestors = [];
            for(let node=el;node;node=node.parentElement) ancestors.unshift(node);
            let background = [255,255,255];
            for (const node of ancestors) background = blend(color(getComputedStyle(node).backgroundColor),background);
            const foreground = blend(color(getComputedStyle(el).color),background);
            const luma = rgb => rgb.map(v => v/255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4)
              .reduce((sum,v,i) => sum+v*[.2126,.7152,.0722][i],0);
            const a=luma(foreground),b=luma(background);
            return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
          });
          assert.ok(contrast >= 4.5, 'focused disclosure text and underline contrast ' + contrast.toFixed(2));
          await page.emulateMedia({ forcedColors: 'active' });
          assert.ok(await control.evaluate(el => {
            const style = getComputedStyle(el);
            return el === document.activeElement && el.matches(':focus-visible')
              && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
          }), 'forced colors preserve the shared disclosure outline');
          await page.emulateMedia({ forcedColors: 'none' });
        }
        return page.keyboard.press('Enter');
      }
      async function capture(view) {
        await page.evaluate(() => document.fonts.ready);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        assert.equal(await page.locator('select').count(), 0);
        assert.equal(await page.locator('footer input[name="bn-appearance"]').count(), 3);
        assert.doesNotMatch(await page.locator('body').innerText(), /@example\.com|Site publishing/);
        await page.screenshot({ path: out + '/' + view + '-' + t.name + '.png', fullPage: true });
      }
      await page.goto(origin + '/');
      assert.equal(page.url(), origin + '/projects');
      await page.getByLabel('Project name (required)').fill('Seasonal checks');
      await activate(page.getByRole('button', { name: 'Create project' }));
      await page.getByText('Project created.').waitFor();
      await page.getByLabel('Task name (required)').fill('Replace kitchen filter');
      if (touch) await page.locator('label[for="new-task-self"]').tap();
      else {
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await page.keyboard.press('ArrowRight');
      }
      await activate(page.getByRole('button', { name: 'Add task' }));
      await page.getByText('Task added.').waitFor();
      await capture('board');
      const summary = page.locator('summary').first();
      await activate(summary);
      assert.equal(await page.locator('details[open]').count(), 1);
      const edit = page.locator('details form');
      assert.equal(await edit.locator('input[name=assignee]:checked').inputValue(), 'self');
      if (touch) await edit.getByText('Proposed', { exact: true }).tap();
      else {
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await page.keyboard.press('ArrowRight');
      }
      assert.equal(await edit.locator('input[name=status]:checked').inputValue(), 'proposed');
      await capture('edit');
      await activate(edit.getByRole('button', { name: /Save changes/ }));
      await page.getByText('Changes saved.').waitFor();
      await activate(summary);
      await activate(page.getByRole('link', { name: /View history/ }));
      await page.getByText('Task history').waitFor();
      await capture('history');
      assert.equal(await page.locator('form').count(), 0);
      assert.match(await page.locator('main').innerText(), /Idea[\s\S]*Proposed/);
      assert.equal(db.prepare('SELECT count(*) n FROM business_project_cards').get().n, 2);
      assert.deepEqual(posts, Array(3).fill(['/projects', 303]));
      assert.deepEqual(unexpected, []);
    });
  }
});
