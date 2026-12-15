#!/usr/bin/env node
// Landing screenshots at 1280 in light and dark for every branded site.
//   node tools/brand/shots.mjs <outDir> [local|live] [app...]
// local: renders through createSite in-process (pre-ship QA); live: https://<domain>/.
import { createServer } from 'node:http';
import { appDir, siteNames } from '../deploy/app-dir.mjs';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { createTenant as createSite } from '../../libs/greenput/src/tenant.js';

const [outDir = 'dist/brand-shots', mode = 'local', ...only] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '../audit/node_modules/playwright');
const apps = siteNames().filter((a) => (!only.length || only.includes(a)))
  .filter((a) => JSON.parse(readFileSync(`${appDir(a)}/content.json`, 'utf8')).brand);
const browser = await chromium.launch();
for (const app of apps) {
  const content = JSON.parse(readFileSync(`${appDir(app)}/content.json`, 'utf8'));
  let base = `https://${content.domain}`;
  let server;
  if (mode === 'local') {
    const assets = (await import(`../../${appDir(app)}/brand/assets.generated.js`)).default;
    const site = createSite(content, assets);
    server = createServer(async (req, res) => {
      const r = await site.fetch(new Request(`https://${content.domain}${req.url}`), {});
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
    });
    await new Promise((ok) => server.listen(0, ok));
    base = `http://127.0.0.1:${server.address().port}`;
  }
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme });
    const page = await ctx.newPage();
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: `${outDir}/${app}-landing-1280-${scheme}.png`, fullPage: false });
    await ctx.close();
  }
  server?.close();
  console.log('shot', app);
}
await browser.close();
