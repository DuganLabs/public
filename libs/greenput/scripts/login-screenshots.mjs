#!/usr/bin/env node
// Regenerate owner-login reference screenshots (320/768/1280, light+dark).
// Usage, from the repo root:
//   node libs/greenput/scripts/login-screenshots.mjs
// Writes PNGs to libs/greenput/test/screenshots/.
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createTenant as createSite } from '../src/tenant.js';

const c = JSON.parse(readFileSync(new URL('../../../services/tenant-site/tenants/pendingbusiness/content.json', import.meta.url), 'utf8'));
const site = createSite(c);
const env = {
  LEADS: { fetch: async () => new Response(JSON.stringify({ ok: true, passkeys: [] })) },
  OWNER_EMAILS: 'owner@example.com',
  OWNER_AUTH_SECRET: 'screenshot',
};
const pages = {
  '/login.html': await (await site.fetch(new Request('https://pendingbusiness.com/login'), env)).text(),
  '/owner-setup.html': await (await site.fetch(new Request('https://pendingbusiness.com/owner-setup'), env)).text(),
};

const server = createServer((req, res) => {
  const html = pages[req.url?.split('?')[0]];
  if (!html) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const out = new URL('../test/screenshots/', import.meta.url);
mkdirSync(out, { recursive: true });

const chrome = process.env.CHROME || 'google-chrome';
const sizes = [[320, 780], [768, 960], [1280, 960]];
for (const [page, file] of [['login', 'login.html'], ['owner-setup', 'owner-setup.html']]) {
  for (const [width, height] of sizes) {
    for (const scheme of ['light', 'dark']) {
      const dest = new URL(`./${page}-${width}-${scheme}.png`, out);
      const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-sandbox', '--force-device-scale-factor=1', `--window-size=${width},${height}`, `--screenshot=${dest.pathname}`];
      if (scheme === 'dark') args.unshift('--force-dark-mode');
      args.push(`http://127.0.0.1:${port}/${file}`);
      const r = spawnSync(chrome, args, { encoding: 'utf8' });
      if (r.status !== 0) {
        console.error(r.stderr || r.stdout);
        server.close();
        process.exit(r.status || 1);
      }
      console.log(dest.pathname);
    }
  }
}
server.close();
