// Explicit offline QA: node --test services/tenant-site/test/signup-timeline-browser.mjs
// Only the two local Worker fixtures run. No live pages, posts, analytics or form values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixture } from './_signup.mjs';
import { CMP_COOKIE_NAME, encodeConsentCookieValue } from '@duganlabs/greenput/cmp';
import { matrix, assign, authorize, bind, digest } from './_signup-timeline.mjs';
import { applySignupSpacing } from '../../../libs/basenative/test/_signup-spacing.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');

// Operates only inside the synthetic page. Return a handle to event codes, no field data.
function watch() {
  const form = document.querySelector('form#lead');
  const input = form.querySelector('#lead-default-email');
  const status = form.querySelector('#status');
  const start = performance.now();
  const events = [[0, 0, 1]];
  const record = code => events.push([code, Math.floor((performance.now() - start) / 1000), 1]);
  input.addEventListener('focus', () => record(1), { once: true });
  form.addEventListener('submit', () => record(2), { capture: true, once: true });
  const observer = new MutationObserver(() => {
    if (status.getAttribute('role') === 'alert' && input.getAttribute('aria-invalid') === 'true') {
      record(4);
      observer.disconnect();
    }
  });
  observer.observe(status, { attributes: true, attributeFilter: ['role'] });
  return events;
}

async function measure(page, unit, state) {
  const frame = await page.evaluate(async invalid => {
    const field = document.querySelector('#lead-default-email');
    const alert = document.querySelector('#status[role=alert]');
    if (invalid !== !!alert || invalid !== (field.getAttribute('aria-invalid') === 'true'))
      throw Error('Unexpected validation state');
    const rect = node => {
      const { left, top, right, bottom } = node.getBoundingClientRect();
      return [left, top, right, bottom];
    };
    const before = [rect(field), alert && rect(alert)];
    const foreground = () => document.visibilityState === 'visible' && document.hasFocus();
    const active = foreground();
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const viewport = visualViewport;
    const x = viewport?.offsetLeft ?? 0, y = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? innerWidth, height = viewport?.height ?? innerHeight;
    function visibility(el, prior) {
      const now = rect(el);
      const [l, t, r, b] = now;
      const style = getComputedStyle(el);
      return {
        foreground: active && foreground(), settled: now.every((n, i) => n === prior[i]),
        inside: l >= x && r <= x + width && t >= y && b <= y + height && r > l && b > t &&
          style.visibility === 'visible' && +style.opacity > 0 &&
          el.contains(document.elementFromPoint((l + r) / 2, (t + b) / 2)),
      };
    }
    return {
      width, height, theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
      margin: getComputedStyle(field.form).marginBlockStart, attached: field.isConnected,
      field: visibility(field, before[0]), alert: alert && visibility(alert, before[1]),
    };
  }, state === 'invalid');
  const image = digest(await page.screenshot({ animations: 'disabled', scale: 'css' }));
  return { assignment: unit.id, ref: unit[state], ...frame, image };
}

test('24 spacing fixtures and 8 extra T4BS heights bind empty and invalid renders', { timeout: 120000 }, async t => {
  const x = fixture(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const receipts = [];
  for (const cell of matrix) {
    const unit = assign(x.store, cell);
    const { width, height, siteId, theme, variant } = unit;
    const url = 'https://' + siteId + '.com/';
    const page = await browser.newPage({ viewport: { width, height }, colorScheme: theme, hasTouch: width < 1024,
      reducedMotion: 'reduce', offline: true, serviceWorkers: 'block', bypassCSP: false });
    try {
      page.setDefaultTimeout(4000);
      const study = siteId === 't4bs';
      const value = encodeConsentCookieValue({ analytics: study });
      await page.context().addCookies([{ url, name: CMP_COOKIE_NAME, value, secure: true }]);
      let request;
      const errors = [];
      page.on('pageerror', e => errors.push(e.name));
      await page.route('**/*', async route => {
        const req = route.request();
        if (req.method() !== 'GET') { errors.push('non-GET'); return route.abort(); }
        if (req.url().startsWith('https://challenges.cloudflare.com/turnstile/'))
          return route.fulfill({ contentType: 'text/javascript', body:
            "window.turnstile={render(){return 1},getResponse(){return 'fixture'},reset(){}};window.__ts();" });
        if (!req.url().startsWith(url)) return route.abort();
        const local = new Request(req.url(), { headers: await req.allHeaders() });
        if (req.isNavigationRequest()) request = local;
        const response = await x.dispatch(local);
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()) });
      });
      assert.equal((await page.goto(url)).status(), 200);
      assert.equal(await page.locator('[data-cmp-action="accept"]:visible').count(), 0);
      await page.evaluate(applySignupSpacing, variant);
      const started = performance.now();
      if (study) assert.ok(authorize(x.store, unit, {
        request, purpose: 't4bs-signup-regression-v1', voluntary: true,
        mode: 'synthetic', expiresAt: Date.now() + 120000,
      }));
      const handle = study && await page.evaluateHandle(watch);
      const empty = await measure(page, unit, 'empty');
      await page.locator('#lead-default-email').press('Enter');
      await page.locator('#status[role=alert]').waitFor({ state: 'attached' });
      const invalid = await measure(page, unit, 'invalid');
      assert.equal(await page.locator('#lead-default-email:focus').count(), 1);
      assert.notEqual(empty.image, invalid.image);
      assert.equal(empty.margin, variant === 'A' ? '24px' : '40px');
      assert.equal(invalid.margin, empty.margin);
      // BaseNative is only a spacing control. Never attach a visit to it.
      const trace = study ? bind(x.store, unit, { version: 1, siteId, events: await handle.jsonValue() },
        { empty, invalid }, Math.ceil((performance.now() - started) / 1000)) : null;
      assert.deepEqual(errors, []);
      receipts.push({ unit, trace, empty, invalid });
    } finally { await page.close(); }
  }
  assert.equal(new Set(receipts.map(r => r.unit.id)).size, 32);
  const cases = receipts.filter(r => r.unit.siteId === 't4bs');
  const summary = {
    canonical: receipts.filter(r => r.unit.heightClass === 'regular').length,
    t4bsAssigned: cases.length, t4bsAttached: cases.filter(r => r.trace[3].attached).length,
    visibleField: cases.filter(r => r.trace[3].field === 'visible').length,
    visibleAlert: cases.filter(r => r.trace[3].alert === 'visible').length,
    unknownFrames: cases.flatMap(r => r.trace).filter(f => f.state === 'unknown').length,
  };
  assert.equal(summary.canonical, 24);
  assert.equal(summary.unknownFrames, 40);
  assert.equal(summary.visibleField, summary.t4bsAssigned);
  assert.equal(summary.visibleAlert, summary.t4bsAssigned);
  t.diagnostic(JSON.stringify(summary));
  const dir = 'dist/audit/signup-timeline';
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + '/receipt.json', JSON.stringify({ source: 'synthetic', browser: browser.version(), summary, receipts }, null, 2));
});
