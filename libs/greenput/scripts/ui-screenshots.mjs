#!/usr/bin/env node
// Render every owner-facing page (login, owner-setup, /app hub, /app/leads) from the
// shared lib at 320/768/1280 in light and dark. Usage from the repo root:
//   node libs/greenput/scripts/ui-screenshots.mjs [outDir] [app]
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createTenant as createSite } from '../src/tenant.js';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';

const app = process.argv[3] ?? 'basenative';
const outDir = process.argv[2] ?? 'libs/greenput/test/screenshots';
const c = JSON.parse(readFileSync(new URL(`../../../${appDir(app)}/content.json`, import.meta.url), 'utf8'));
const site = createSite(c);
const leads = [
  ['ada@lovelace.dev', 'Ada Lovelace', 'Design system for our internal tools'],
  ['grace@hopper.io', 'Grace Hopper', ''],
  ['linus@kernel.org', '', 'Early access, please'],
  ['margaret@apollo.space', 'Margaret Hamilton', 'Embedding the kit in a flight dashboard'],
].map(([email, name, interest], i) => ({ email, name: name || null, interest: interest || null, source: c.source, created_at: new Date(Date.now() - i * 86400000 * 1.7).toISOString() }));
const env = {
  DEV_ACCESS_EMAIL: 'owner@example.com',
  OWNER_EMAILS: 'owner@example.com',
  OWNER_AUTH_SECRET: 'screenshot',
  LEADS: {
    fetch: async (url) => {
      if (String(url).includes('/leads')) return new Response(JSON.stringify({ leads, stats: { total: 128, last7: 14, last1: 3, sources: 1 }, sourceList: [c.source] }));
      return new Response(JSON.stringify({ ok: true, passkeys: [] }));
    },
  },
};
const get = async (path) => (await site.fetch(new Request(`http://localhost${path}`), env)).text();
const getApex = async (path) => (await site.fetch(new Request(`https://${c.domain}${path}`), env)).text();
const pages = { login: await get('/login'), 'owner-setup': await get('/owner-setup'), hub: await get('/'), leads: await get('/leads'), landing: await getApex('/') };

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = createServer((req, res) => {
  const html = pages[req.url.slice(1).split('?')[0]];
  if (!html) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
for (const page of Object.keys(pages)) {
  for (const [width, height] of [[320, 780], [768, 960], [1280, 900]]) {
    for (const colorScheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width, height }, colorScheme });
      const tab = await ctx.newPage();
      await tab.goto(`http://127.0.0.1:${port}/${page}`);
      await tab.screenshot({ path: `${outDir}/${app}-${page}-${width}-${colorScheme}.png`, fullPage: page === 'leads' || page === 'hub' });
      await ctx.close();
    }
  }
}
await browser.close();
server.close();
console.log(`wrote ${outDir}`);
