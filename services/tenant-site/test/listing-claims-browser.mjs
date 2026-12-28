import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { listingFixture, origin, sample } from './_listing-claims.mjs';
import { afterReviewRead, seedQueues } from './listing-claims-queues.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const out = 'dist/audit/listing-claims';
mkdirSync(out, { recursive: true });

test('owner reviews and withdraws a synthetic claim with native forms and no network', async t => {
  const browser = await launchBrowser(chromium);
  t.after(() => browser.close());
  const external = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected external fetch'));
  for (const width of [320, 390, 768, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + ' ' + colorScheme, async t => {
      const site = await listingFixture(t);
      await site.launch();
      await site.publish('article', { ...sample, slug: 'other-workshop', place: 'South district' });
      await site.publish('publish', { version: 3 });
      const first = site.review();
      const context = await browser.newContext({
        viewport: { width, height: 880 }, colorScheme, hasTouch: width === 390, reducedMotion: 'reduce',
        offline: true, serviceWorkers: 'block', javaScriptEnabled: false,
      });
      t.after(() => context.close());
      const [name, value] = site.owner.split('=');
      await context.addCookies([{ url: origin, name, value, secure: true, httpOnly: true }]);
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const refused = [];
      // Intercept every Chromium redirect leg as well as the initial POST.
      const session = await context.newCDPSession(page);
      // Chromium cancels the automatic icon lookup on the next navigation.
      // Keep only the publishing page's fixed, same-origin icon files out of
      // the redirect test. The Worker suite compares their bytes with the artwork.
      await session.send('Network.enable');
      await session.send('Network.setBlockedURLs', { urls: [
        '/favicon.ico', '/favicon.svg', '/favicon-light.png', '/favicon-dark.png',
      ].map(path => origin + path) });
      await session.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
      session.on('Fetch.requestPaused', async ({ requestId, request, resourceType }) => {
        try {
          const url = new URL(request.url);
          assert.equal(url.origin, origin);
          // Fetch interception can precede Network.setBlockedURLs when
          // Chromium is cancelling a favicon lookup during navigation.
          if (request.method === 'GET' && !url.search && ['/favicon.ico','/favicon.svg','/favicon-light.png','/favicon-dark.png'].includes(url.pathname)) {
            await session.send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'}).catch(()=>{});
            return;
          }
          const localFont = url.pathname.startsWith('/_bn/fonts/');
          assert.ok(localFont || (resourceType === 'Document' && (url.pathname === '/claims' || url.pathname === '/')), 'unexpected local request '+resourceType+' '+url.pathname);
          if(localFont) assert.equal(request.method,'GET');
          assert.ok(request.method === 'GET' || (request.method === 'POST' && !url.search && url.pathname === '/claims'));
          const response = await site.worker.fetch(new Request(url, {
            method: request.method, headers: request.headers, body: request.postData,
          }), site.env);
          if(!localFont) assert.match(response.headers.get('cache-control'), /no-store/);
          else assert.equal(response.status,200);
          if (request.method === 'POST') {
            assert.equal(response.status, 303);
            assert.equal(response.headers.get('location'), '/claims');
          }
          await session.send('Fetch.fulfillRequest', {
            requestId, responseCode: response.status,
            responseHeaders: [...response.headers].map(([name,value]) => ({ name,value })),
            body: Buffer.from(await response.arrayBuffer()).toString('base64'),
          });
        } catch (error) {
          if (!page.isClosed()) refused.push(error.message);
          await session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
        }
      });
      const capture = async (state, fullPage = true) => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        assert.equal(await page.locator('script').count(), 0);
        await page.screenshot({ path: out + '/' + width + '-' + colorScheme + '-' + state + '.png', fullPage });
      };
      assert.equal((await page.goto(origin + '/')).status(), 200);
      await activate(page.getByRole('link', { name: 'Listing claims', exact: true }), false);
      const record = page.getByRole('button', { name: /^Record verified claim for \/articles\/[a-z0-9-]+, review [1-9]\d*$/ });
      const withdraw = page.getByRole('button', { name: /^Withdraw claim for \/articles\/[a-z0-9-]+, revision [1-9]\d*$/ });
      const branch = (slug, revision) => {
        const name = 'Withdraw claim for /articles/' + slug + ', revision ' + revision;
        return page.getByRole('form', { name, exact: true }).getByRole('button', { name, exact: true });
      };
      const firstAction = page.getByRole('button', {
        name: 'Record verified claim for /articles/test-listing, review 1', exact: true,
      });
      await firstAction.waitFor();
      assert.equal(await firstAction.innerText(), 'Record verified claim');
      await capture('pending');
      await activate(firstAction);
      await branch(sample.slug, 3).waitFor();
      assert.equal(await withdraw.innerText(), 'Withdraw claim');
      await capture('verified');
      site.review({ listing_slug: 'other-workshop', claimant_ref: first.claimant_ref });
      afterReviewRead(t, site, () => site.publish('pause'));
      assert.equal((await page.reload()).status(), 409);
      assert.equal(await page.locator('form').count(), 0);
      assert.equal(await page.getByText(/Claim verified|claimant_|review_/).count(), 0);
      await capture('publication-changed');
      await activate(page.getByRole('link', { name: 'Refresh listing claims', exact: true }));
      await page.getByText('Inactive claim', { exact: true }).waitFor();
      assert.equal(await record.count(), 0);
      assert.equal(await branch(sample.slug, 3).count(), 1);
      await site.publish('launch');
      await page.reload();
      await activate(record);
      await branch('other-workshop', 3).waitFor();
      await site.publish('article', { ...sample, editing: sample.slug, place: 'New square' });
      await site.publish('publish', { version: 4 });
      site.review({ claimant_ref: first.claimant_ref });
      await page.reload();
      assert.equal(await page.getByText('Inactive claim', { exact: true }).count(), 2);
      assert.equal(await record.count(), 0);
      for (const [slug, place] of [[sample.slug, sample.place], ['other-workshop', 'South district']]) {
        const decision = page.locator('section').filter({ has: branch(slug, 3) });
        const row = decision.getByRole('listitem').filter({ hasText: 'Recorded place' });
        assert.ok(await row.getByText(place, { exact: true }).isVisible());
      }
      assert.equal(await page.getByText(/New square|Claim verified/).count(), 0);
      await capture('correction');
      await activate(branch(sample.slug, 3));
      await page.getByText('New square · Published revision 4', { exact: true }).waitFor();
      assert.equal(await branch('other-workshop', 3).count(), 1);
      await activate(record);
      await activate(branch(sample.slug, 4));
      await activate(branch('other-workshop', 3));
      await page.getByText('No claims to review', { exact: true }).waitFor();
      assert.equal(site.store.db.prepare('SELECT count(*) AS n FROM listing_claims WHERE withdrawn_at IS NOT NULL').get().n, 3);
      const expected = seedQueues(site, 9);
      await page.reload();
      const link = name => page.getByRole('link', { name, exact: true });
      async function activate(control, queueControl = true) {
        await control.waitFor();
        const rect = await control.boundingBox();
        assert.ok(rect && rect.height > 0 && rect.width > 0);
        if(queueControl) assert.ok(rect.height >= 24 && rect.width >= 24);
        if (width === 390) return control.tap();
        for (let n = 0; n < 30 && !(await control.evaluate(el => el === document.activeElement)); n++) {
          await page.keyboard.press('Tab');
        }
        assert.ok(await control.evaluate(el => el.matches(':focus-visible')
          && getComputedStyle(el).outlineStyle !== 'none'), 'visible keyboard focus');
        await page.keyboard.press('Enter');
      }
      const jump = async (name, target) => {
        await activate(link(name));
        await page.waitForURL(url => url.hash === '#' + target);
        await page.locator('h2#' + target).waitFor();
        if (width !== 390) assert.equal(await page.evaluate(() => document.activeElement.id), target);
      };
      assert.equal(await withdraw.count(), 8);
      assert.equal(await record.count(), 8);
      // A screen reader's button list skips the surrounding form and its heading.
      const { nodes } = await session.send('Accessibility.getFullAXTree');
      const decisions = nodes.filter(n => !n.ignored && n.role.value === 'button')
        .map(n => n.name.value).filter(name => /^(Withdraw claim|Record verified claim)/.test(name));
      assert.equal(decisions.length, 16);
      assert.equal(new Set(decisions).size, 16);
      for (const name of decisions) assert.doesNotMatch(name, /claimant_|review_|[a-f0-9]{32}/);
      await capture('queues', false);
      await jump('Older claims', 'claims');
      assert.equal(await withdraw.count(), 1);
      assert.equal(await record.count(), 8);
      await jump('Jump to reviews', 'reviews');
      await jump('Older reviews', 'reviews');
      assert.equal(await withdraw.count(), 1);
      assert.equal(await record.count(), 1);
      await capture('reviews', false);
      await jump('Back to claims', 'claims');
      await jump('Newer claims', 'claims');
      assert.equal(await withdraw.count(), 8);
      assert.equal(await record.count(), 1);
      await jump('Older claims', 'claims');
      await jump('Jump to reviews', 'reviews');
      await jump('Newer reviews', 'reviews');
      assert.equal(await record.count(), 8);
      await jump('Older reviews', 'reviews');
      const expiredUrl = page.url();
      await activate(record);
      await page.getByText('Sample workshop · Claim verified', { exact: true }).waitFor();
      assert.equal(site.store.db.prepare('SELECT review_id FROM listing_claims WHERE listing_slug=? AND withdrawn_at IS NULL')
        .get('test-listing').review_id, expected.reviews.at(-1));
      assert.equal((await page.goto(expiredUrl)).status(), 409);
      await capture('stale');
      await activate(link('Refresh listing claims'));
      await activate(branch('previous-0', 4));
      await page.waitForURL(origin + '/claims');
      assert.ok(site.store.db.prepare('SELECT withdrawn_at FROM listing_claims WHERE claim_id=?')
        .get(expected.claims.at(-1)).withdrawn_at);
      assert.deepEqual(refused, []);
    });
  }
  assert.equal(external.mock.callCount(), 0);
});
