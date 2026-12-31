// basenative/T157755: a disabled ringed primary .btn (BaseNative and HiPowerInc) keeps its 1px ring at full opacity
// (>= 3:1 against the light page #fbfbfa and card #fff) while only its fill and label are muted, so it still reads disabled.
// Pages are rendered from the real site Workers and measured in headless Chrome/Chromium (computed styles).
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSite } from '../src/site.js';
import { appDir } from '../../../tools/deploy/app-dir.mjs';

registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

const SITES = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const RINGED = { basenative: 'rgb(178, 141, 0)', hipowerinc: 'rgb(163, 147, 0)' };
const ROOT = new URL('../../../', import.meta.url);

function findBrowser() {
  const candidates = [process.env.CHROME_PATH, process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

async function renderHome(site) {
  const dir = appDir(site);
  const content = JSON.parse(readFileSync(new URL(`${dir}/content.json`, ROOT), 'utf8'));
  const entryUrl = new URL(`${dir}/src/index.js`, ROOT);
  let worker;
  if (existsSync(entryUrl)) {
    ({ default: worker } = await import(entryUrl));
  } else {
    const brandAssets = (await import(new URL(`${dir}/brand/assets.generated.js`, ROOT))).default;
    worker = createSite(content, brandAssets);
  }
  const domain = content.domain;
  const env = { TURNSTILE_SITE_KEY: '1x00000000000000000000AA', LEADS: { fetch: async () => new Response('{}', { status: 404 }) } };
  const res = await worker.fetch(new Request('https://' + domain + '/'), env, { waitUntil() {}, passThroughOnException() {} });
  assert.equal(res.status, 200, site + ' home renders');
  return res.text();
}

// Adds a standalone primary .btn outside .signup (the signup button keeps its own opacity:1 rule), measures
// enabled + disabled, and a disabled signup button, then reports through the document title.
const PROBE = `<script>addEventListener('load', () => {
  const read = (b) => { const cs = getComputedStyle(b); let minOp = 1; for (let n = b; n; n = n.parentElement) minOp = Math.min(minOp, Number(getComputedStyle(n).opacity));
    return { disabled: b.disabled, border: cs.borderTopColor, borderWidth: cs.borderTopWidth, opacity: cs.opacity, minOpacity: minOp, bg: cs.backgroundColor, color: cs.color, cursor: cs.cursor }; };
  const signup = document.querySelector('.signup .btn[type=submit]');
  const solo = signup.cloneNode(true); solo.id = 'qa-standalone'; signup.closest('.signup').after(solo);
  const out = { enabled: read(solo) };
  solo.disabled = true; out.disabled = read(solo);
  signup.disabled = true; out.signupDisabled = read(signup);
  document.title = 'QA' + JSON.stringify(out);
});</script>`;

function measure(browser, file, scheme) {
  const r = spawnSync(browser, ['--headless=new', '--disable-gpu', '--no-sandbox', `--blink-settings=preferredColorScheme=${scheme === "dark" ? 0 : 1}`, '--virtual-time-budget=2000', '--dump-dom', 'file://' + file], { encoding: 'utf8', timeout: 60000 });
  const m = r.stdout.match(/<title>QA([^<]*)<\/title>/);
  assert.ok(m, 'probe reported computed styles: ' + (r.stderr || '').slice(0, 300));
  return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
}

const parse = (s) => {
  const n = (s.match(/[\d.]+/g) || []).map(Number);
  if (s.startsWith('color(srgb')) return { rgb: n.slice(0, 3).map((v) => v * 255), a: n.length > 3 ? n[3] : 1 };
  return { rgb: n.slice(0, 3), a: n.length > 3 ? n[3] : 1 };
};
const lum = (rgb) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); };
const over = (c, alpha, bg) => c.map((v, i) => v * alpha + bg[i] * (1 - alpha));
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const fmt = (c) => 'rgb(' + c.rgb.map(Math.round).join(', ') + ')';

const browser = findBrowser();
const tmp = mkdtempSync(join(tmpdir(), 't157755-'));
const results = {};
for (const site of SITES) {
  const html = await renderHome(site);
  const file = join(tmp, site + '.html');
  writeFileSync(file, html.replace('</body>', PROBE + '</body>'));
  results[site] = { html };
  if (browser) for (const scheme of ['light', 'dark']) results[site][scheme] = measure(browser, file, scheme);
}

test('theme variables switch the disabled ring treatment on only for ringed brands in light mode', () => {
  for (const site of SITES) {
    const { html } = results[site];
    const light = html.match(/:root\{--accent:[^}]*\}/)[0];
    const dark = html.match(/prefers-color-scheme:dark\)\{:root\{--accent:[^}]*\}/)[0];
    if (site in RINGED) {
      assert.match(light, /--btn-disabled-opacity:1;--btn-disabled-mute:60%/, site + ' light'); 
      assert.match(dark, /--accent-ring:transparent;.*--btn-disabled-opacity:\.6;--btn-disabled-mute:100%/, site + ' dark resets to the old look');
    } else {
      assert.doesNotMatch(html, /--btn-disabled-(opacity|mute):/, site + ' keeps the default disabled look');
    }
  }
});

test('disabled ringed .btn keeps its ring at full opacity and >= 3:1 on #fbfbfa and #fff (light)', { skip: !browser && 'no Chrome/Chromium found' }, () => {
  for (const [site, ring] of Object.entries(RINGED)) {
    const d = results[site].light.disabled;
    assert.equal(d.disabled, true, site + ' disabled attribute stays');
    assert.equal(d.border, ring, site + ' computed border color');
    assert.equal(d.borderWidth, '1px', site + ' 1px ring');
    assert.equal(d.opacity, '1', site + ' element opacity');
    assert.equal(d.minOpacity, 1, site + ' no ancestor opacity < 1');
    const c = parse(d.border);
    assert.ok(ratio(over(c.rgb, c.a, [251, 251, 250]), [251, 251, 250]) >= 3, site + ' ring vs #fbfbfa');
    assert.ok(ratio(over(c.rgb, c.a, [255, 255, 255]), [255, 255, 255]) >= 3, site + ' ring vs #fff');
    assert.equal(d.cursor, 'progress', site + ' still reads disabled (cursor)');
    const bg = parse(d.bg), fg = parse(d.color), en = results[site].light.enabled;
    assert.ok(bg.a < 1 && fg.a < 1, site + ' fill and label are muted');
    assert.equal(fmt(parse(en.bg)), fmt({ rgb: bg.rgb }), site + ' muted fill is the same hue as enabled');
    const fillEff = over(bg.rgb, bg.a, [251, 251, 250]);
    assert.ok(ratio(over(fg.rgb, fg.a, fillEff), fillEff) >= 3, site + ' disabled label stays legible on the muted fill');
  }
});

test('dark mode and the other brands keep opacity .6 on a disabled .btn; signup disabled stays full strength', { skip: !browser && 'no Chrome/Chromium found' }, () => {
  for (const site of SITES) {
    for (const scheme of ['light', 'dark']) {
      if (scheme === 'light' && site in RINGED) continue;
      const d = results[site][scheme].disabled;
      assert.equal(d.opacity, '0.6', `${site} ${scheme} disabled opacity`);
      assert.equal(parse(d.bg).a, 1, `${site} ${scheme} fill not additionally muted`);
      assert.equal(parse(d.color).a, 1, `${site} ${scheme} label not additionally muted`);
    }
    for (const scheme of ['light', 'dark']) {
      const s = results[site][scheme].signupDisabled;
      assert.equal(s.opacity, '1', `${site} ${scheme} signup disabled opacity`);
      assert.equal(parse(s.bg).a, 1, `${site} ${scheme} signup disabled fill unchanged`);
      assert.equal(parse(s.color).a, 1, `${site} ${scheme} signup disabled label unchanged`);
    }
  }
});
