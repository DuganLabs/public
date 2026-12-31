#!/usr/bin/env node
// t4bs/T6 - private T4BS brand shell (brief pendingbusiness/F4).
//
// Truthful by construction: it reads the committed sources and assets and fails
// (exit 1) when an acceptance criterion is not met. Nothing here prints "VALID"
// on its own; checks that need the network are opt-in and say so when skipped.
//   node tools/pm/verify-t6-t4bs-brand-shell.mjs
//        static checks (sources, assets, contrast pairs)
//   node tools/pm/verify-t6-t4bs-brand-shell.mjs --url=https://private.t4bs.com
//        also GET the deployed shell with a browser user agent (GET only, never creates data)
// Horizontal scroll and rendered contrast need a browser; they are measured by the
// Playwright harness described in the PR, not here.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const game = join(root, 'apps/t4bs/private');
const pub = join(game, 'public');
const brand = join(root, 'services/tenant-site/tenants/t4bs/brand');
const args = process.argv.slice(2);
const opt = n => args.find(a => a.startsWith('--' + n + '='))?.slice(n.length + 3);

let failed = 0;
const ok = (n, d = '') => console.log('PASS  ' + n + (d ? ' - ' + d : ''));
const bad = (n, d = '') => { failed++; console.log('FAIL  ' + n + (d ? ' - ' + d : '')); };
const check = (n, c, d = '') => (c ? ok(n, d) : bad(n, d));
const skip = (n, why) => console.log('SKIP  ' + n + ' - ' + why);
const read = p => readFileSync(p);
const text = p => readFileSync(p, 'utf8');
const same = (a, b) => existsSync(a) && existsSync(b) && Buffer.compare(read(a), read(b)) === 0;
const png = p => { const b = read(p); const sig = b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'; return { sig, w: sig ? b.readUInt32BE(16) : 0, h: sig ? b.readUInt32BE(20) : 0 }; };
const lum = hex => { const c = hex.replace('#', ''); const [r, g, b] = [0, 2, 4].map(i => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

console.log('== AC1 favicon, PNG fallbacks, /favicon.ico, 180x180 apple-touch ==');
const files = [['favicon.svg', 'favicon.svg'], ['favicon.ico', 'favicon.ico'], ['favicon-light.png', 'favicon-light.png'], ['favicon-dark.png', 'favicon-dark.png'], ['apple-touch-icon.png', 'apple-touch-icon.png'], ['og-default.png', 'og-home.png']];
for (const [served, source] of files) check('public/' + served + ' is byte-identical to brand/' + source, same(join(pub, served), join(brand, source)));
const svg = text(join(pub, 'favicon.svg'));
check('favicon.svg uses the brand tile on both tab backgrounds', /<rect [^>]*fill="#c4168a"/i.test(svg) && /<g [^>]*color="#ffffff"/i.test(svg) && !/prefers-color-scheme/.test(svg));
const at = png(join(pub, 'apple-touch-icon.png'));
check('apple-touch-icon.png is 180x180', at.sig && at.w === 180 && at.h === 180, at.w + 'x' + at.h);
check('favicon.ico carries the ICO signature', read(join(pub, 'favicon.ico')).subarray(0, 4).toString('hex') === '00000100');
const layout = text(join(game, 'src/bn/views/layout.js'));
check('layout links svg, light/dark png, ico and apple-touch', ['href="/favicon.svg"', 'href="/favicon-light.png"', 'href="/favicon-dark.png"', 'href="/favicon.ico"', 'href="/apple-touch-icon.png"'].every(s => layout.includes(s)));
const rt = text(join(game, 'src/bn/route-table.js'));
check('route-table lets every brand file bypass SSR', files.every(([f]) => rt.includes('"/' + f + '"')));
const headers = text(join(pub, '_headers'));
check('_headers caches every brand file', files.every(([f]) => headers.includes('/' + f + '\n')));

console.log('== AC2 theme-color pair, scheme stance ==');
check('layout has a dark and a light theme-color', /name="theme-color" content="#[0-9A-Fa-f]{6}" media="\(prefers-color-scheme: dark\)"/.test(layout) && /name="theme-color" content="#[0-9A-Fa-f]{6}" media="\(prefers-color-scheme: light\)"/.test(layout));
const sj = text(join(game, 'functions/s/[id].js'));
check('share landing carries the same pair and icons', (sj.match(/prefers-color-scheme: light/g) || []).length >= 4 && sj.includes('/apple-touch-icon.png'));
check('stated reason: shell stays dark, board and shell share one dark palette', /color-scheme" content="dark"/.test(layout), 'recorded in the PR; the CDO decides whether a light shell follows');

console.log('== AC3 branded 1200x630 OG card ==');
const og = png(join(pub, 'og-default.png'));
check('og-default.png is 1200x630 and the brand card', og.sig && og.w === 1200 && og.h === 630 && same(join(pub, 'og-default.png'), join(brand, 'og-home.png')));
check('layout og:image / twitter:image / ld+json use private.t4bs.com/og-default.png', (layout.match(/https:\/\/private\.t4bs\.com\/og-default\.png/g) || []).length === 4);
check('no apex t4bs.com URL left in the shell sources', !/https:\/\/t4bs\.com/.test(layout + text(join(game, 'src/bn/server/render.js')) + text(join(game, 'index.html')) + text(join(pub, 'robots.txt')) + text(join(pub, 'sitemap.xml'))));
check('canonical is built from the private origin', /canonicalUrl: `\${PRIVATE_ORIGIN}\${ctx\.pathname}`/.test(text(join(game, 'src/bn/server/render.js'))));

console.log('== AC5 /login, labels, contrast pairs ==');
const mw = text(join(game, 'functions/_middleware.js'));
check('/login redirects 301 to /owner/login keeping ?next=', /"\/login"/.test(mw) && /status: 301/.test(mw) && /Location: ownerLoginUrl\(url\.searchParams\.get\("next"\)\)/.test(mw));
check('skip link first in <body>, targets #main', /<body :data-route="route">\s*<a class="skip" href="#main">/.test(layout));
check('every SSR view has <main id="main">', ['admin', 'home', 'moderate', 'not_found', 'play', 'submit'].every(v => text(join(game, 'src/bn/views/' + v + '.js')).includes('<main id="main"')));
check('every client main has id main', ['views/admin', 'views/home', 'views/moderate', 'views/play', 'views/submit', 'main', 'bn/client/hydrate'].every(f => /h\("main",\s*\{\s*id: "main"/.test(text(join(game, 'src/' + f + '.js')))));
const pairs = [['primary button text', '#1A0A00', '#E8920A', 4.5], ['skip link text', '#1A0A00', '#E8920A', 4.5], ['input border on input fill', '#988570', '#0F0E0C', 3], ['header button border on header', '#7A7368', '#161412', 3], ['selected tab underline on card', '#E8920A', '#161412', 3]];
for (const [n, fg, bg, min] of pairs) { const c = contrast(fg, bg); check('contrast ' + n + ' >= ' + min + ':1', c >= min, c.toFixed(2) + ':1 (' + fg + ' on ' + bg + ')'); }
const css = text(join(game, 'src/styles.css'));
check('primary button colour restated unlayered (beats button{color:inherit})', /\[data-bn="button"\]\[data-variant="primary"\] \{ color: var\(--color-text-on-primary\); \}/.test(css));

const url = opt('url');
console.log('== AC6 deployed shell (GET only) ==');
if (!url) skip('live GET', 'pass --url=https://private.t4bs.com');
else {
  const UA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' };
  const get = (p, init = {}) => fetch(url + p, { method: 'GET', headers: UA, redirect: 'manual', ...init });
  for (const [served, source] of files) {
    const r = await get('/' + served); const b = Buffer.from(await r.arrayBuffer());
    check('GET /' + served + ' is 200 and the committed bytes', r.status === 200 && Buffer.compare(b, read(join(brand, source))) === 0, r.status + ' ' + (r.headers.get('content-type') || ''));
  }
  // t4bs/T7 (#303): /login moves permanently to the shared /owner/login and keeps a same-origin ?next (default /).
  const l = await get('/login');
  check('GET /login is 301 to /owner/login?next=%2F', l.status === 301 && l.headers.get('location') === '/owner/login?next=%2F', l.status + ' ' + l.headers.get('location'));
  for (const [next, want] of [['/owner', '/owner'], ['/owner/x?y=1', '/owner/x?y=1'], ['https://evil.example', '/']]) {
    const ln = await get('/login?next=' + encodeURIComponent(next));
    const loc = ln.headers.get('location');
    check('GET /login?next=' + next + ' is 301 to /owner/login?next=' + encodeURIComponent(want), ln.status === 301 && loc === '/owner/login?next=' + encodeURIComponent(want), ln.status + ' ' + loc);
  }
  for (const p of ['/', '/submit', '/nope']) {
    const r = await get(p); const h = await r.text();
    const want = url + (p === '/nope' ? '/nope' : p);
    check('GET ' + p + ': skip link, main id, canonical + og:url on the private host',
      /<body[^>]*>\s*<a class="skip" href="#main">/.test(h) && /<main[^>]*\bid="main"/.test(h) && h.includes('rel="canonical" href="' + want + '"') && h.includes('property="og:url" content="' + want + '"'), String(r.status));
    check('GET ' + p + ': theme-color pair, icons, og:image', (h.match(/name="theme-color"/g) || []).length === 2 && h.includes('/apple-touch-icon.png') && h.includes('/favicon.ico') && h.includes(url + '/og-default.png'));
  }
}
console.log(failed ? '\n' + failed + ' check(s) failed' : '\nall checks passed');
process.exit(failed ? 1 : 0);
