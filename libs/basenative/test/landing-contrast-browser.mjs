import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { AA_TEXT, contrastRatio, parseCssColor } from '@basenative/theme/contrast';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { appDir } from '../../../tools/deploy/app-dir.mjs';
import { MARK_KEYS } from '../src/marks/index.js';
import { renderSitePage } from '../src/builder.js';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');

// Exercise both components even for brands whose current home omits the points grid.
function landing(siteId) {
  const url = new URL('../../../' + appDir(siteId) + '/content.json', import.meta.url);
  const { name, brand } = JSON.parse(readFileSync(url, 'utf8'));
  const manifest = {
    schemaVersion: 1, siteId, siteName: name, brand,
    pages: [{ path: '/', template: 'LandingPage', meta: { title: name }, sections: [
      { id: 'hero', type: 'hero', props: { headline: name } },
      { id: 'points', type: 'points-grid', props: { items: [{ title: 'Updates' }] } },
      { id: 'signup', type: 'lead-capture-form', props: { mode: 'email-signup' } },
    ] }],
  };
  return renderSitePage(manifest, '/', { pageAppearance: true, publicGlass: true }).html;
}

function measureLanding() {
  const root = document.documentElement;
  const email = document.querySelector('#lead input[type=email]');
  const action = document.querySelector('#lead button');
  const status = document.querySelector('#lead .status');
  email.focus();
  const focus = getComputedStyle(email).outlineWidth;
  const actionWidth = action.getBoundingClientRect().width;
  email.setAttribute('aria-invalid', 'true');
  status.classList.add('err');
  status.textContent = 'Please enter a valid email address.';
  const error = getComputedStyle(email).outlineColor;
  const samples = Array.from(document.querySelectorAll('#lead input:placeholder-shown, .num, #lead .consent-text, #lead .status, #lead button'), el => {
    const placeholder = el.matches('input');
    const style = getComputedStyle(el, placeholder ? '::placeholder' : null);
    // The input is transparent and the badge has a translucent brand tint.
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      layers.unshift(getComputedStyle(node).backgroundColor);
      if (node === document.body) break;
    }
    const kind = placeholder ? 'placeholder' : el.matches('.num') ? 'badge'
      : el === action ? 'action' : el === status ? 'error' : 'consent';
    return { kind, color: style.color, opacity: style.opacity, layers };
  });
  email.removeAttribute('aria-invalid');
  status.classList.remove('err');
  status.textContent = 'Requesting…';
  action.disabled = true;
  action.setAttribute('aria-busy', 'true');
  const motion = getComputedStyle(status, '::before').animationName;
  const shift = action.getBoundingClientRect().width - actionWidth;
  return { overflow: root.scrollWidth - root.clientWidth, samples, focus, error, motion, shift };
}

test('landing forms and badges meet AA with visible focus and motion-aware pending states', async t => {
  const browser = process.env.CHROMIUM_PATH
    ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
    : await launchBrowser(chromium);
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, javaScriptEnabled: false });
  const failures = [];
  let states = 0, minimum = Infinity;
  for (const name of MARK_KEYS) {
    const html = landing(name);
    for (const width of [390, 1440]) for (const colorScheme of ['light', 'dark']) {
      const label = name + ' ' + width + ' ' + colorScheme;
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const reducedMotion = width === 390 ? 'reduce' : 'no-preference';
      await page.emulateMedia({ colorScheme, reducedMotion });
      await page.setContent(html);
      const { overflow, samples, focus, error, motion, shift } = await page.evaluate(measureLanding);
      assert.ok(overflow <= 0, label + ' root overflow ' + overflow + 'px');
      assert.deepEqual(samples.map(s => s.kind), ['badge', 'placeholder', 'action', 'consent', 'error'], label);
      assert.equal(focus, '2px', label + ' focuses the field independently');
      assert.equal(error, samples.at(-1).color, label + ' marks the invalid field');
      assert.equal(motion, reducedMotion === 'reduce' ? 'none' : 'spin', label + ' respects motion preference');
      assert.equal(shift, 0, label + ' pending indicator does not resize submit');
      for (const { kind, color, opacity, layers } of samples) {
        assert.equal(opacity, '1', label + ' ' + kind + ' has additional opacity');
        let background;
        for (const layer of layers) {
          background = parseCssColor(layer, background);
          assert.ok(background, label + ' unsupported background ' + layer);
        }
        const ratio = contrastRatio(color, background);
        minimum = Math.min(minimum, ratio);
        if (ratio < AA_TEXT) failures.push(label + ' ' + kind + ' ' + ratio.toFixed(2) + ':1');
      }
      states++;
    }
  }
  assert.ok(states >= 44, 'expected both viewports and schemes for at least 11 brands');
  t.diagnostic('Checked ' + states + ' landing states, minimum contrast ' + minimum.toFixed(2) + ':1');
  assert.deepEqual(failures, []);
});
