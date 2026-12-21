#!/usr/bin/env node
// pendingbusiness/T6 - private PendingBusiness brand shell (brief F4).
//
// Truthful by construction: it reads the committed sources and assets and fails
// (exit 1) when an acceptance criterion is not met. Nothing here prints "VALID"
// on its own. Checks that need a browser or the network are opt-in and say so
// when skipped:
//   node tools/pm/verify-t6-pb-brand-shell.mjs                    static checks (CI)
//   node tools/pm/verify-t6-pb-brand-shell.mjs --browser          also measure horizontal scroll at 375/768/1280, light + dark
//                                                                 (needs tools/audit playwright and Chrome or Edge; reads workspace/dist/site)
//   node tools/pm/verify-t6-pb-brand-shell.mjs --url=https://private.pendingbusiness.com [--apex=https://pendingbusiness.com]
//                                                                 GET the deployed shell with a browser user agent (never creates data)
import { existsSync, readFileSync, readdirSync, statSync, createReadStream, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ws = join(root, 'apps/pendingbusiness/private/workspace');
const src = join(ws, 'apps/site/src');
const pub = join(src, 'public');
const brand = join(root, 'services/tenant-site/tenants/pendingbusiness/brand');
const args = process.argv.slice(2);
const flag = n => args.includes('--' + n);
const opt = n => args.find(a => a.startsWith('--' + n + '='))?.slice(n.length + 3);

let failed = 0;
const ok = (name, detail = '') => console.log('PASS  ' + name + (detail ? ' - ' + detail : ''));
const bad = (name, detail = '') => { failed++; console.log('FAIL  ' + name + (detail ? ' - ' + detail : '')); };
const check = (name, cond, detail = '') => (cond ? ok(name, detail) : bad(name, detail));
const skip = (name, why) => console.log('SKIP  ' + name + ' - ' + why);
const read = p => readFileSync(p);
const text = p => readFileSync(p, 'utf8');

// ---- colour math (WCAG 2.x relative luminance) -------------------------------------------
const lum = hex => {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// ---- png / ico ---------------------------------------------------------------------------
const png = p => {
  const b = read(p);
  const sig = b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  return { sig, w: sig ? b.readUInt32BE(16) : 0, h: sig ? b.readUInt32BE(20) : 0 };
};
const same = (a, b) => existsSync(a) && existsSync(b) && Buffer.compare(read(a), read(b)) === 0;

// ---- AC1: favicon set --------------------------------------------------------------------
console.log('== AC1 favicon, PNG fallbacks, /favicon.ico, 180x180 apple-touch ==');
const svg = join(pub, 'favicon.svg');
check('favicon.svg is byte-identical to services/tenant-site/tenants/pendingbusiness/brand/favicon.svg', same(svg, join(brand, 'favicon.svg')));
const svgText = existsSync(svg) ? text(svg) : '';
check('favicon.svg is mono: black in light, white in dark, transparent (no background)',
  /color:#000000/i.test(svgText) && /prefers-color-scheme:dark\)\{\.g\{color:#ffffff/i.test(svgText) && !/<rect/.test(svgText));
for (const f of ['favicon-light.png', 'favicon-dark.png', 'favicon.ico', 'apple-touch-icon.png']) {
  check(f + ' is byte-identical to the brand sheet copy', same(join(pub, f), join(brand, f)));
}
for (const f of ['favicon-light.png', 'favicon-dark.png']) {
  const d = existsSync(join(pub, f)) ? png(join(pub, f)) : { sig: false, w: 0, h: 0 };
  check(f + ' is a 32x32 PNG', d.sig && d.w === 32 && d.h === 32, d.w + 'x' + d.h);
}
{
  const d = existsSync(join(pub, 'apple-touch-icon.png')) ? png(join(pub, 'apple-touch-icon.png')) : { sig: false, w: 0, h: 0 };
  check('apple-touch-icon.png is a 180x180 PNG (iOS ignores SVG)', d.sig && d.w === 180 && d.h === 180, d.w + 'x' + d.h);
  const ico = existsSync(join(pub, 'favicon.ico')) ? read(join(pub, 'favicon.ico')) : Buffer.alloc(0);
  check('favicon.ico has a valid ICO header and at least one image', ico.length > 22 && ico.readUInt16LE(0) === 0 && ico.readUInt16LE(2) === 1 && ico.readUInt16LE(4) >= 1, ico.length + ' bytes');
}
const pages = readdirSync(src).filter(f => f.endsWith('.html')).sort();
check('all six pages are present', ['account', 'app', 'index', 'login', 'settings', 'welcome'].every(p => pages.includes(p + '.html')), pages.join(', '));
const attrsOf = tag => Object.fromEntries([...tag.matchAll(/([a-z-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
const links = h => [...h.matchAll(/<link\b[^>]*>/g)].map(m => attrsOf(m[0]));
for (const pg of pages) {
  const ls = links(text(join(src, pg)));
  const icon = (href, extra = () => true) => ls.some(l => l.rel === 'icon' && l.href === href && extra(l));
  check(pg + ': links svg + two PNG fallbacks (scheme media) + /favicon.ico + 180 PNG apple-touch',
    icon('/favicon.svg', l => l.type === 'image/svg+xml') &&
      icon('/favicon-light.png', l => l.media === '(prefers-color-scheme: light)' && l.type === 'image/png') &&
      icon('/favicon-dark.png', l => l.media === '(prefers-color-scheme: dark)' && l.type === 'image/png') &&
      icon('/favicon.ico') &&
      ls.some(l => l.rel === 'apple-touch-icon' && l.href === '/apple-touch-icon.png' && l.sizes === '180x180') &&
      !ls.some(l => /apple-touch-icon\.svg/.test(l.href || '')));
}
{
  const build = text(join(ws, 'apps/site/scripts/build.mjs'));
  check('build does not regenerate the old fixed-colour favicon or apple-touch SVGs', !/defineFavicon|apple-touch-icon\.svg|maskable\.svg/.test(build));
  const m = /const manifest = (\{[\s\S]*?\n\});/.exec(build);
  check('manifest icons point only at files that ship', !!m && [...m[1].matchAll(/src: '\/([^']+)'/g)].every(x => existsSync(join(pub, x[1]))));
}

// ---- AC2: theme-color pair + prefers-color-scheme ----------------------------------------
console.log('== AC2 light/dark theme-color pair, product respects prefers-color-scheme ==');
const css = text(join(src, 'styles.css'));
const hexOf = (block, name) => new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{6})').exec(block)?.[1];
const lightMedia = /@media \(prefers-color-scheme: light\) \{\s*:root \{([^}]*)\}/.exec(css);
const darkRoot = /:root \{([\s\S]*?)color-scheme:/.exec(css);
check('styles.css declares color-scheme: light dark (not dark-only)', /color-scheme:\s*light dark/.test(css) && !/color-scheme:\s*dark\s*;/.test(css));
check('styles.css has a prefers-color-scheme: light token override', !!lightMedia);
const dark = n => hexOf(darkRoot?.[1] ?? '', n);
const light = n => hexOf(lightMedia?.[1] ?? '', n);
let lightBg = light('bg'), darkBg = dark('bg');
for (const pg of pages) {
  const h = text(join(src, pg)).replace(/\s+/g, ' ');
  const l = /<meta name="theme-color" content="(#[0-9a-fA-F]{6})" media="\(prefers-color-scheme: light\)"/.exec(h)?.[1];
  const d = /<meta name="theme-color" content="(#[0-9a-fA-F]{6})" media="\(prefers-color-scheme: dark\)"/.exec(h)?.[1];
  check(pg + ': theme-color pair is the pendingbusiness brand block pair (T10: #475569 light, #1b1f25 dark)', !!l && !!d && l.toLowerCase() === '#475569' && d.toLowerCase() === '#1b1f25', (l ?? 'none') + ' / ' + (d ?? 'none'));
  check(pg + ': <meta name="color-scheme" content="light dark">', /<meta name="color-scheme" content="light dark"/.test(h));
  check(pg + ': no bare (un-media) theme-color left', ![...h.matchAll(/<meta name="theme-color"[^>]*>/g)].some(m => !/media=/.test(m[0])));
}

// ---- AC5 (contrast half) ------------------------------------------------------------------
console.log('== AC5 contrast recomputed from styles.css, both schemes ==');
const SURF = ['bg', 'surface', 'surface-2', 'surface-3'];
for (const [scheme, get] of [['dark', dark], ['light', n => light(n) ?? dark(n)]]) {
  let worst = 99, worstName = '';
  for (const role of ['ink', 'ink-muted', 'ink-dim', 'gain', 'loss', 'caution', 'accent']) {
    for (const s of SURF) {
      const a = get(role), b = get(s);
      if (!a || !b) { bad(scheme + ' ' + role + ' on ' + s + ': token missing'); continue; }
      const r = contrast(a, b);
      if (r < worst) { worst = r; worstName = role + ' on ' + s; }
    }
  }
  check(scheme + ': every text role >= 4.5:1 on every surface', worst >= 4.5, 'lowest ' + worst.toFixed(2) + ':1 (' + worstName + ')');
  check(scheme + ': primary button text (accent-ink on accent) >= 4.5:1', contrast(get('accent-ink'), get('accent')) >= 4.5, contrast(get('accent-ink'), get('accent')).toFixed(2) + ':1');
  check(scheme + ': destructive button text (bg on loss) >= 4.5:1', contrast(get('bg'), get('loss')) >= 4.5, contrast(get('bg'), get('loss')).toFixed(2) + ':1');
  check(scheme + ': success button text (bg on gain) >= 4.5:1', contrast(get('bg'), get('gain')) >= 4.5, contrast(get('bg'), get('gain')).toFixed(2) + ':1');
  const ui = Math.min(contrast(get('ink-muted'), get('surface-2')), contrast(get('accent'), get('bg')), contrast(get('accent'), get('surface')));
  check(scheme + ': UI pairs (control border ink-muted on surface-2, focus ring accent on bg/surface) >= 3:1', ui >= 3, 'lowest ' + ui.toFixed(2) + ':1');
}
check('no hard-coded status colour left in the login rules', !/#11743f|#b4231b/i.test(css));

// ---- AC3: OG ------------------------------------------------------------------------------
console.log('== AC3 branded 1200x630 OG card ==');
check('og-default.png is byte-identical to services/tenant-site/tenants/pendingbusiness/brand/og-home.png', same(join(pub, 'og-default.png'), join(brand, 'og-home.png')));
{
  const d = png(join(pub, 'og-default.png'));
  check('og-default.png is 1200x630', d.sig && d.w === 1200 && d.h === 630, d.w + 'x' + d.h);
}
for (const pg of pages) {
  const h = text(join(src, pg)).replace(/\s+/g, ' ');
  check(pg + ': og:image and twitter:image are the self-hosted card, 1200x630 declared',
    /property="og:image" content="https:\/\/private\.pendingbusiness\.com\/og-default\.png"/.test(h) &&
      /name="twitter:image" content="https:\/\/private\.pendingbusiness\.com\/og-default\.png"/.test(h) &&
      /og:image:width" content="1200"/.test(h) && /og:image:height" content="630"/.test(h));
}

// ---- AC5 (labels, /login) ----------------------------------------------------------------
console.log('== AC5 /login exists, every input is labelled ==');
{
  const idx = text(join(ws, 'worker/src/index.ts'));
  check("/login is served from login.html and is not gated", /'\/login': \{ asset: '\/login\.html', gated: false \}/.test(idx) && existsSync(join(src, 'login.html')));
  const partials = text(join(ws, 'apps/site/scripts/partials.mjs'));
  const fill = /<input class="webauthn-fill"[^>]*>/.exec(partials)?.[0] ?? '';
  check('the passkey-autofill input has an accessible name', /aria-label="[^"]+"/.test(fill), fill ? '' : 'input not found');
  check('every renderInput/renderSelect call passes a label', [...partials.matchAll(/render(?:Input|Select)\(\{([\s\S]*?)\n\s*\}\)/g)].every(m => /label:/.test(m[1])));
  let raw = 0;
  for (const pg of pages) for (const m of text(join(src, pg)).matchAll(/<(input|select|textarea)\b[^>]*>/g)) if (!/type="hidden"/.test(m[0]) && !/aria-label=|aria-labelledby=/.test(m[0])) raw++;
  check('no hand-written visible input/select/textarea lacks a name in the page sources', raw === 0, raw + ' unlabelled');
}

// ---- gates unchanged ----------------------------------------------------------------------
console.log('== gates ==');
{
  const idx = text(join(ws, 'worker/src/index.ts'));
  const gated = ['/app', '/settings', '/welcome'].every(r => new RegExp("'" + r + "': \\{ asset: '[^']+', gated: true \\}").test(idx));
  const open = ['/account', '/login'].every(r => new RegExp("'" + r + "': \\{ asset: '[^']+', gated: false \\}").test(idx));
  check('page gates match the contract (/app /settings /welcome gated; /account /login open)', gated && open);
}

// ---- optional: browser measurement ---------------------------------------------------------
if (flag('browser')) {
  console.log('== AC4 horizontal scroll at 375 / 768 / 1280, light + dark ==');
  const dist = join(ws, 'dist/site');
  if (!existsSync(join(dist, 'login.html'))) bad('dist/site is built (pnpm nx run site:build in the workspace)');
  else {
    const { chromium } = createRequire(join(root, 'tools/audit/'))('playwright');
    const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };
    const server = createServer((req, res) => {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.startsWith('/api/')) { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":"auth-required"}'); return; }
      let f = join(dist, p === '/' ? 'index.html' : p);
      if (!extname(f) && existsSync(f + '.html')) f += '.html';
      if (!existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
      res.writeHead(200, { 'content-type': mime[extname(f)] || 'application/octet-stream' });
      createReadStream(f).pipe(res);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const browser = await chromium.launch({ channel: opt('channel') || 'chrome', headless: true });
    const shots = opt('shots');
    if (shots) mkdirSync(shots, { recursive: true });
    let n = 0, over = [];
    for (const scheme of ['light', 'dark']) for (const w of [375, 768, 1280]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, colorScheme: scheme });
      for (const route of ['/', '/login', '/account', '/app', '/settings', '/welcome']) {
        const page = await ctx.newPage();
        await page.goto('http://127.0.0.1:' + port + route, { waitUntil: 'load' });
        await page.waitForTimeout(200);
        const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        n++;
        if (m.sw > m.cw) over.push(scheme + ' ' + w + ' ' + route + ' scrollWidth ' + m.sw + ' > ' + m.cw);
        if (shots && (route === '/' || route === '/login') && (w === 375 || w === 1280)) await page.screenshot({ path: join(shots, 'pb-' + (route === '/' ? 'home' : 'login') + '-' + w + '-' + scheme + '.png') });
        await page.close();
      }
      await ctx.close();
    }
    await browser.close(); server.close();
    check('no horizontal scroll: ' + n + ' page loads (6 pages x 3 widths x 2 schemes)', over.length === 0, over.join('; ') || 'scrollWidth <= clientWidth everywhere');
  }
} else skip('AC4 horizontal scroll at 375/768/1280', 'needs a browser: re-run with --browser');

// ---- optional: live GET ------------------------------------------------------------------------
const base = opt('url');
if (base) {
  console.log('== after deploy: GET ' + base + ' (browser user agent) ==');
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
  const get = async (u, o = {}) => fetch(u, { redirect: 'manual', headers: { 'user-agent': UA, accept: '*/*' }, ...o });
  const login = await get(base + '/login');
  const html = login.status === 200 ? await login.text() : '';
  check('GET /login is 200 text/html and is the brand shell', login.status === 200 && /theme-color" content="#475569" media="\(prefers-color-scheme: light\)"/.test(html) && /apple-touch-icon\.png/.test(html), 'status ' + login.status + (login.status >= 300 && login.status < 400 ? ' -> ' + login.headers.get('location') : ''));
  for (const [p, type, len] of [['/favicon.ico', /icon/, 1256], ['/apple-touch-icon.png', /png/], ['/favicon.svg', /svg/], ['/favicon-light.png', /png/], ['/favicon-dark.png', /png/], ['/og-default.png', /png/]]) {
    const r = await get(base + p);
    const b = r.status === 200 ? Buffer.from(await r.arrayBuffer()) : Buffer.alloc(0);
    const local = existsSync(join(pub, p.slice(1))) ? read(join(pub, p.slice(1))) : null;
    check('GET ' + p + ' is 200 and byte-identical to the committed asset', r.status === 200 && type.test(r.headers.get('content-type') || '') && !!local && Buffer.compare(b, local) === 0, 'status ' + r.status);
  }
  const app = await get(base + '/app');
  check('gate unchanged: GET /app without a session redirects (302) and does not render the app', app.status === 302, 'status ' + app.status);
  const apiMe = await get(base + '/api/situation');
  check('gate unchanged: GET /api/situation without a session is 401', apiMe.status === 401, 'status ' + apiMe.status);
  const apex = opt('apex');
  if (apex) {
    const a = await get(apex + '/');
    const ah = a.status === 200 ? await a.text() : '';
    check('apex is unaffected: GET ' + apex + '/ is 200 and is not the private app shell', a.status === 200 && !/PendingBusiness — treasury OS for one/.test(ah) && !/private\.pendingbusiness\.com\/og-default\.png/.test(ah), 'status ' + a.status);
  }
}

console.log(failed ? '\n' + failed + ' check(s) FAILED' : '\nall checks passed');
process.exit(failed ? 1 : 0);
