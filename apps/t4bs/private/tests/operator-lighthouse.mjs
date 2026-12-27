/* node apps/t4bs/private/tests/operator-lighthouse.mjs
   Local-only DevTools/Lighthouse report for the same authenticated visual
   fixtures as operator-browser.mjs. No arbitrary URL, tokens or saved HTML. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { env } from "node:process";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { audit, bundle, fixture, output, routes } from "./operator-fixture.mjs";

const entry = audit.resolve("lighthouse");
const { default: lighthouse, desktopConfig } = await import(pathToFileURL(entry));
const require = createRequire(entry);
const puppeteer = require("puppeteer-core");
const executablePath = env.CHROMIUM_PATH || require("chrome-launcher").getChromePath();
const categories = ["performance", "accessibility", "best-practices"];
const assets = await bundle();

async function run(route, preset) {
  const site = fixture(assets, route);
  const unexpected = [];
  const server = createServer((req, res) => {
    if (req.method !== "GET" || req.headers.host !== "127.0.0.1:" + server.address().port ||
        !req.url.startsWith("/") || req.url.startsWith("//")) {
      unexpected.push("request outside the local GET fixture");
      return res.writeHead(403).end();
    }
    const url = new URL(req.url, "http://127.0.0.1");
    const reply = site.get(url);
    if (!reply) {
      unexpected.push(url.pathname);
      return res.writeHead(404).end();
    }
    res.writeHead(reply.status ?? 200, {
      "Content-Type": reply.contentType, "Content-Encoding": "gzip",
      "Cache-Control": url.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "private, no-store",
      "X-Robots-Tag": "noindex",
    });
    res.end(gzipSync(reply.body));
  });
  let browser;
  try {
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const url = "http://127.0.0.1:" + server.address().port + "/" + route;
    browser = await puppeteer.launch({
      headless: true, executablePath,
      args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
        "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=127.0.0.1"],
    });
    const page = await browser.newPage();
    const { lhr } = await lighthouse(url, {
      onlyCategories: categories, output: "json", blockedUrlPatterns: ["https://*"],
    }, preset === "desktop" ? desktopConfig : undefined, page);
    assert.ok(!lhr.runtimeError && lhr.finalDisplayedUrl === url, "unexpected navigation");
    assert.deepEqual(unexpected, []);
    assert.ok(site.requests.includes(route === "admin" ? "/api/admin/catalogue" : "/api/moderate/pending"));
    const text = await page.$eval("main", el => el.innerText);
    assert.ok(text.includes(route === "admin" ? "FRESH APPLE PIE" : "GARDEN AFTER THE RAIN"), "wrong page");
    const scores = Object.fromEntries(categories.map(key => {
      assert.equal(typeof lhr.categories[key].score, "number", key);
      return [key, Math.round(lhr.categories[key].score * 100)];
    }));
    // As in tools/audit/tenant-lighthouse.mjs, retain only aggregate
    // scores and actionable audit IDs/selectors. These pages are private.
    const failures = categories.flatMap(category => lhr.categories[category].auditRefs
      .filter(({ id, weight }) => weight && lhr.audits[id].score !== null && lhr.audits[id].score < 0.9)
      .map(({ id }) => ({
        category, id, selectors: [...new Set((lhr.audits[id].details?.items ?? [])
          .map(item => item.node?.selector).filter(Boolean))],
      })));
    return { route, preset, scores, failures };
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
}

await mkdir(output, { recursive: true });
const results = [];
for (const route of routes) for (const preset of ["desktop", "mobile"]) {
  const report = await run(route, preset);
  console.log(JSON.stringify(report));
  results.push(report);
}
await writeFile(join(output, "lighthouse.json"), JSON.stringify(results, null, 2) + "\n");
