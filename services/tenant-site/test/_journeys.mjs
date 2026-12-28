// One product workflow per tenant. Keep this separate from the common publishing
// matrix. All pages use synthetic stores and the selected local Worker.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { digest, layouts } from './_portfolio-evidence.mjs';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { fingerprint } from './_compiled-worker.mjs';

// Browser suite, test name prefix and the document at the visual checkpoint.
// Use fixed routes only. No user IDs, query strings, answers or cookies in reports.
export const tasks = {
  basenative: ['package-guides', 'package tutorials support', 'docs.basenative.com/packages/components'],
  boxsized: ['editorial-review-discovery', 'generated BoxSized index', 'boxsized.com/articles'],
  duganlabs: ['studio', 'owner operations separates', 'admin.duganlabs.com/operations'],
  greenput: ['workspaces', 'owner can reach scoped tools', 'admin.greenput.com/workspaces'],
  hipowerinc: ['service-requests', 'a separate account request', 'admin.hipowerinc.com/jobs'],
  pendingbusiness: ['treasury', 'native treasury dashboard and account', 'app.pendingbusiness.com/app'],
  t4bs: ['t4bs-player-history', 'member history appears', 'account.t4bs.com/membership'],
  theduganhouse: ['renewals', 'owner tracks a date', 'app.theduganhouse.com/renewals'],
  visitnorthwood: ['editorial-directory', 'directory search and category', 'visitnorthwood.com/directory'],
  warrendugan: ['inquiries', 'compiled inquiry and owner review', 'warrendugan.com/inquiries/sample'],
  warrenmd: ['archive', 'actual primary owner reviews synthetic scan', 'warrenmd.com/articles/sample'],
};
export const output = 'dist/audit/tenant-journeys';
const documentUrl = slug => 'https://' + tasks[slug][2];
const expected = new WeakMap();

// Keep a fingerprint in memory only. The browser must receive the same HTML,
// status and CSP as the selected entry, even through a synthetic upstream.
export function trackDocument(worker, workerSha256, slug) {
  if (!slug) return worker;
  assert.ok(Object.hasOwn(tasks, slug));
  const target = documentUrl(slug);
  const tracked = {
    async fetch(request, ...rest) {
      const response = await worker.fetch(request, ...rest);
      if (request.url === target && response.ok) {
        expected.set(tracked, { workerSha256, slug, status: response.status,
          csp: response.headers.get('content-security-policy'),
          html: digest(new Uint8Array(await response.clone().arrayBuffer())) });
      }
      return response;
    },
  };
  return tracked;
}

export function checkDocument(issued, browser) {
  assert.ok(issued && browser, 'missing selected Worker or browser document');
  assert.ok(issued.status === 200 || issued.status === 201, 'unexpected checkpoint status');
  assert.ok(issued.status === browser.status, 'substituted status');
  assert.ok(issued.csp && /(?:^|;)\s*(?:default|script)-src\s/.test(issued.csp) && issued.csp === browser.csp,
    'missing or substituted response CSP');
  assert.ok(issued.html === browser.html, 'substituted document');
}

// One real destination per checkpoint, using the same synthetic records as
// the browser suites. Name patterns may include changing publication counts.
const targets = {
  basenative: ['Guard a busy button', /^Button reference$/],
  boxsized: ['Articles', /^Article title\b/],
  duganlabs: ['Studio operations', /^Portfolio costs\b/],
  greenput: ['Workspaces', /^GreenPut tools$/],
  hipowerinc: ['Job schedule', /^View service requests$/],
  pendingbusiness: ['Dashboard', /^Account$/],
  t4bs: ['T4BS membership', /^Return to GreenPut$/],
  theduganhouse: ['Subscription renewals', /^History for Sample membership\b/],
  visitnorthwood: ['Directory', /^Avenue Cycles\b/],
  warrendugan: ['Project inquiry', /^Back to project$/],
  warrenmd: ['Synthetic illustration', /^View source$/],
};

// Use Chromium's computed semantics, including on script-free pages. Never
// write the tree, field values or accessible names to diagnostics or disk.
export function checkTaskTree(slug, nodes) {
  const [heading, link] = targets[slug];
  const exposed = nodes.filter(node => !node.ignored);
  const has = (node, name, value) => node.properties?.some(p => p.name === name && p.value.value === value);
  const mains = exposed.filter(n => n.role.value === 'main');
  const titles = exposed.filter(n => n.role.value === 'heading' && has(n, 'level', 1));
  assert.equal(mains.length, 1, 'expected one main landmark');
  assert.ok(titles.length === 1 && titles[0].name?.value === heading, 'missing or ambiguous task heading');
  const controls = exposed.filter(n => /^(link|button|textbox|searchbox|combobox|checkbox|radio|DisclosureTriangle)$/.test(n.role.value));
  assert.ok(controls.every(n => n.name?.value.trim()), 'unnamed control');
  const matches = controls.filter(n => n.role.value === 'link' && link.test(n.name.value));
  assert.ok(matches.length === 1 && has(matches[0], 'focused', true), 'task link absent, ambiguous or unfocused');
  return controls.length;
}

export async function checkFocusRing(target) {
  const visible = () => target.evaluate(el => {
    const style = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const halo = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
    // A scroll container can crop the outline while leaving the link and
    // its center fully visible. The clip is inside its border.
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const css = getComputedStyle(p);
      if (css.overflowX === 'visible' && css.overflowY === 'visible') continue;
      const box = p.getBoundingClientRect();
      const left = box.left + p.clientLeft, top = box.top + p.clientTop;
      if (css.overflowX !== 'visible' && (r.left - halo < left - 1 || r.right + halo > left + p.clientWidth + 1)) return false;
      if (css.overflowY !== 'visible' && (r.top - halo < top - 1 || r.bottom + halo > top + p.clientHeight + 1)) return false;
    }
    // Fragment navigation to a heading marks its text. Actual controls
    // still need their complete focus ring, including inside scrollports.
    const heading = el.matches('h1[tabindex="-1"],h2[tabindex="-1"],h3[tabindex="-1"]');
    const visible = heading
      ? style.textDecorationLine.includes('underline') && parseFloat(style.textDecorationThickness) >= 2 &&
        style.textDecorationColor !== 'rgba(0, 0, 0, 0)'
      : style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    return document.documentElement.lang === 'en' && el.matches(':focus-visible') && el.contains(hit) && visible &&
      r.left - halo >= -1 && r.right + halo <= innerWidth + 1 &&
      r.top - halo >= -1 && r.bottom + halo <= innerHeight + 1;
  });
  // Native focus scrolling can finish after the key event.
  for (let i = 0; i < 20 && !await visible(); i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(await visible(), 'expected page language and visible, unobscured keyboard focus');
}

async function keyboardTask(page, slug, path) {
  const target = page.getByRole('link', { name: targets[slug][1] });
  assert.equal(await target.count(), 1, 'expected one task link');
  // Two workflows have already tabbed to their next action. Exercise the
  // return path there too. Never use focus(), click() or a scripted scroll.
  const focused = () => target.evaluate(el => el === document.activeElement);
  if (await focused()) await page.keyboard.press('Shift+Tab');
  let tabs = 0;
  do {
    await page.keyboard.press('Tab');
    tabs++;
  } while (!await focused() && tabs < 24);
  assert.ok(await focused(), 'task link unreachable by keyboard');
  await checkFocusRing(target);
  const session = await page.context().newCDPSession(page);
  try {
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    const controls = checkTaskTree(slug, nodes);
    const capture = await page.screenshot({ scale: 'css' });
    writeFileSync(path, capture);
    return { controls, tabs, focus: digest(capture) };
  } finally {
    await session.detach();
  }
}

// Only the dedicated runner opts in. Existing tests still have to finish all
// subsequent actions and assertions before the checkpoint counts.
export function observeJourney(t, page, worker) {
  const slug = process.env.TENANT_JOURNEY;
  if (!slug || !layouts.some(l => l.width + '-' + l.colorScheme === t.name)) return async () => {};
  const target = documentUrl(slug);
  let received;
  page.on('response', response => {
    if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) received = response;
  });
  return async () => {
    const issued = expected.get(worker);
    assert.ok(page.url() === target && received?.url() === target, 'unexpected product route for ' + slug);
    checkDocument(issued, { status: received.status(), csp: received.headers()['content-security-policy'],
      html: digest(await received.body()) });
    const { width, colorScheme, fits } = await page.evaluate(() => ({
      width: innerWidth, colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
      fits: document.documentElement.scrollWidth <= innerWidth + 1,
    }));
    assert.equal(width + '-' + colorScheme, t.name, 'unexpected browser layout');
    assert.ok(fits, 'horizontal overflow');
    const folder = output + '/' + slug;
    mkdirSync(folder, { recursive: true });
    const png = await page.screenshot({ fullPage: true, scale: 'css' });
    writeFileSync(folder + '/' + t.name + '.png', png);
    const keyboard = await keyboardTask(page, slug, folder + '/' + t.name + '-focus.png');
    t.diagnostic('journey ' + JSON.stringify({ slug, workerSha256: issued.workerSha256,
      width, colorScheme, keyboard, screenshot: digest(png) }));
  };
}

function validateRows(rows, tenants, sha256, read) {
  assert.match(sha256, /^[a-f0-9]{64}$/);
  const seen = new Set();
  const missing = new Set(tenants.flatMap(({ slug }) => layouts.map(l => slug + '/' + l.width + '-' + l.colorScheme)));
  for (const row of rows) {
    const key = row.slug + '/' + row.width + '-' + row.colorScheme;
    assert.ok(missing.delete(key), 'duplicate or unexpected checkpoint ' + key);
    assert.equal(row.workerSha256, sha256, key + ' Worker mismatch');
    assert.deepEqual(Object.keys(row).sort(), ['colorScheme','keyboard','screenshot','slug','width','workerSha256'], key + ' unexpected receipt fields');
    const { controls, tabs, focus } = row.keyboard ?? {};
    assert.ok(Number.isInteger(controls) && controls > 0 &&
      Number.isInteger(tabs) && tabs > 0 && tabs <= 24 && /^[a-f0-9]{64}$/.test(focus ?? ''), key + ' missing keyboard evidence');
    assert.deepEqual(Object.keys(row.keyboard).sort(), ['controls','focus','tabs'], key + ' unexpected keyboard receipt fields');
    for (const [suffix, hash] of [['', row.screenshot], ['-focus', focus]]) {
      const png = read(key + suffix + '.png');
      assert.ok(!seen.has(hash), key + ' repeated screenshot');
      seen.add(hash);
      assert.ok(png?.length > 24 && png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) &&
        png.readUInt32BE(16) === row.width && digest(png) === hash,
        key + suffix + ' screenshot changed');
    }
  }
  assert.equal(missing.size, 0, 'incomplete product coverage');
  return rows.length;
}

export function checkJourneys(rows, tenants, sha256, read) {
  assert.deepEqual(tenants.map(t => t.slug).sort(), Object.keys(tasks).sort(), 'wrong tenant inventory');
  return validateRows(rows, tenants, sha256, read);
}

// A partial receipt is evidence only for the specified single product.
export function checkProductJourney(rows, slug, sha256, read) {
  assert.ok(Object.hasOwn(tasks, slug), 'unknown product');
  return validateRows(rows, [{ slug }], sha256, read);
}

// This upstream is a separate local app. Pin its rendered site inputs as
// well as the tenant Worker. No source maps, private configuration or data.
export function treasuryBundle() {
  const root = new URL('../../../apps/pendingbusiness/private/workspace/', import.meta.url);
  const { buildSync } = createRequire(new URL('apps/site/package.json', root))('esbuild');
  const {outputFiles} = buildSync({entryPoints:[fileURLToPath(new URL('worker/src/index.ts',root))],
    bundle:true,platform:'node',format:'esm',write:false});
  return outputFiles[0].contents;
}
export function treasurySite() {
  const root = new URL('../../../apps/pendingbusiness/private/workspace/dist/site/', import.meta.url);
  const files = ['app.html', 'account.html', 'manifest.json', 'main.js', 'account.js', 'styles.css',
    'brand.pendingbusiness.css', 'bn-appearance.css', 'bn-appearance.js'];
  return {...Object.fromEntries(files.map(name => [name, digest(readFileSync(new URL(name, root)))])), workerBundle:digest(treasuryBundle())};
}

// Explicitly distinguish a complete 66-case receipt from a single verified
// product. Every product must be from the same exact current selected Worker;
// PendingBusiness additionally pins its compiled upstream static files.
export function checkProductReceipt(receipt, artifact, slug, read) {
  assert.ok(artifact && /^[a-f0-9]{64}$/.test(artifact.sha256)
    && Number.isSafeInteger(artifact.uncompressedBytes) && artifact.uncompressedBytes > 0, 'invalid selected Worker');
  assert.equal(receipt?.status, 'passed', 'product receipt incomplete');
  assert.equal(receipt.scope, 'single-product-offline', 'not a product receipt');
  assert.equal(receipt.slug, slug, 'wrong product receipt');
  assert.equal(receipt.sha256, artifact.sha256, 'product Worker digest mismatch');
  assert.equal(receipt.uncompressedBytes, artifact.uncompressedBytes, 'product Worker byte count mismatch');
  if (slug === 'pendingbusiness') assert.deepEqual(receipt.treasurySite, treasurySite(), 'PendingBusiness upstream changed');
  assert.equal(checkProductJourney(receipt.rows, slug, artifact.sha256, read), 6);
  assert.equal(receipt.total, 6);
  return receipt.rows;
}

export function checkCompleteJourneys(artifact = fingerprint(), read = path => readFileSync(output + '/' + path)) {
  const tenants = loadAllDomainConfigs();
  const rows = tenants.flatMap(({ slug }) => {
    const receipt = JSON.parse(read(slug + '/check.json'));
    return checkProductReceipt(receipt, artifact, slug, read);
  });
  const total = checkJourneys(rows, tenants, artifact.sha256, read);
  assert.equal(total, 66);
  return { ...artifact, total, screenshots: total * 2 };
}
