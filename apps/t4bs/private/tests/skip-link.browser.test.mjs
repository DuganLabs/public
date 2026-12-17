/* t4bs/T6 skip-link behaviour, driven in a real browser (CDO QA of #235).

   The CDO found two defects that a hash-only check missed:
     1. on / the play view's physical-keyboard handler cancelled Enter on
        the focused skip link, so nothing happened;
     2. activating the skip link never moved focus into <main id="main">,
        so the next Tab went to the header logo (404 page).

   These are behaviour tests: they press real keys and read focus.
     SKIP_BASE=http://127.0.0.1:8788 node --test tests/skip-link.browser.test.mjs
   Needs Playwright (tools/audit) and Chrome or Edge; set SKIP_PW and
   SKIP_CHROME to point at them. Without SKIP_BASE the file skips, so
   plain "npm test" stays a no-browser run. Non-GET requests are aborted. */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";

const BASE = process.env.SKIP_BASE;
const candidates = [
  process.env.SKIP_PW,
  new URL("../../../../tools/audit/node_modules/playwright/index.mjs", import.meta.url).pathname,
].filter(Boolean);
const pwPath = candidates.find((p) => existsSync(p) || existsSync(decodeURIComponent(p)));
const chrome = process.env.SKIP_CHROME || [
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => existsSync(p));

const ROUTES = ["/", "/submit", "/moderate", "/admin", "/nope"];
const WIDTHS = [375, 1280];

describe("skip link activation moves focus into main", { skip: !BASE ? "set SKIP_BASE to run" : false }, () => {
  let browser;
  before(async () => {
    assert.ok(pwPath, "Playwright not found; set SKIP_PW");
    const { chromium } = await import(pathToFileURL(decodeURIComponent(pwPath.replace(/^\/([A-Za-z]:)/, "$1"))).href);
    browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
  });
  after(async () => { await browser?.close(); });

  for (const route of ROUTES) for (const width of WIDTHS) {
    it(route + " at " + width + ": Enter on the skip link is not cancelled, focuses main, next Tab stays in main", async () => {
      const ctx = await browser.newContext({ viewport: { width, height: 812 } });
      try {
        const page = await ctx.newPage();
        await page.route("**/*", (r) => {
          const q = r.request();
          const u = new URL(q.url());
          // The home board only mounts once the client starts the daily round
          // (POST /api/session, an anonymous game session, not a lead). Without
          // it the play view's keyboard handler never attaches.
          const startsRound = q.method() === "POST" && u.pathname === "/api/session" && u.origin === new URL(BASE).origin;
          return ["GET", "HEAD"].includes(q.method()) || startsRound ? r.continue() : r.abort();
        });
        const roundReady = page.waitForResponse((r) => r.url().includes("/api/session") && r.request().method() === "POST", { timeout: 8000 }).catch(() => null);
        await page.goto(BASE + route, { waitUntil: "networkidle" });
        if (route === "/") await roundReady;
        await page.waitForTimeout(800);
        if (route === "/") assert.ok(await page.evaluate(() => document.querySelectorAll("[class*='kb-key']").length > 0), "the home board is mounted, so the play keyboard handler is active");
        await page.evaluate(() => {
          window.__skipEnterPrevented = null;
          document.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && e.target?.closest?.("a.skip")) {
              // Runs after every other listener on the way back up? Record at the end of dispatch.
              setTimeout(() => { window.__skipEnterPrevented = e.defaultPrevented; }, 0);
            }
          }, true);
        });

        // Signed out, /submit, /moderate and /admin open the sign-in dialog as a
        // modal, which owns Tab. Close it (Escape) so the page's own tab order shows.
        if (await page.evaluate(() => !!document.querySelector("dialog[open]:modal"))) {
          await page.keyboard.press("Escape");
          await page.waitForTimeout(300);
          assert.equal(await page.evaluate(() => document.querySelectorAll("dialog[open]").length), 0, "Escape closes the sign-in dialog");
        }
        let first = "";
        for (let i = 0; i < 4 && first !== "skip"; i++) {
          await page.keyboard.press("Tab");
          first = await page.evaluate(() => document.activeElement?.className);
        }
        assert.equal(first, "skip", "Tab reaches the skip link");

        await page.keyboard.press("Enter");
        await page.waitForTimeout(250);
        const after = await page.evaluate(() => ({
          prevented: window.__skipEnterPrevented,
          hash: location.hash,
          active: document.activeElement?.tagName + "#" + (document.activeElement?.id || ""),
        }));
        assert.equal(after.prevented, false, "Enter keydown on the skip link must not be prevented");
        assert.equal(after.hash, "#main", "activation sets #main");
        assert.equal(after.active, "MAIN#main", "after activation document.activeElement is main");

        await page.keyboard.press("Tab");
        const next = await page.evaluate(() => {
          const a = document.activeElement;
          const main = document.getElementById("main");
          return { inside: !!a && a !== main && main.contains(a), tag: a?.tagName, label: (a?.getAttribute("aria-label") || a?.textContent || "").trim().slice(0, 30) };
        });
        assert.equal(next.inside, true, "the next Tab lands inside main, got " + next.tag + " " + next.label);
      } finally {
        await ctx.close();
      }
    });
  }

  it("the game still takes Enter, letters and Backspace when focus is not on a link or button", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 812 } });
    try {
      const page = await ctx.newPage();
      await page.route("**/*", (r) => {
          const q = r.request();
          const u = new URL(q.url());
          // The home board only mounts once the client starts the daily round
          // (POST /api/session, an anonymous game session, not a lead). Without
          // it the play view's keyboard handler never attaches.
          const startsRound = q.method() === "POST" && u.pathname === "/api/session" && u.origin === new URL(BASE).origin;
          return ["GET", "HEAD"].includes(q.method()) || startsRound ? r.continue() : r.abort();
        });
        const roundReady = page.waitForResponse((r) => r.url().includes("/api/session") && r.request().method() === "POST", { timeout: 8000 }).catch(() => null);
      await page.goto(BASE + "/", { waitUntil: "networkidle" });
      await roundReady;
      await page.waitForTimeout(800);
      assert.ok(await page.evaluate(() => document.querySelectorAll("[class*='kb-key']").length > 0), "the home board is mounted");
      const res = await page.evaluate(() => {
        const out = {};
        for (const key of ["a", "Enter", "Backspace"]) {
          const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
          document.body.dispatchEvent(e);
          out[key] = e.defaultPrevented;
        }
        return out;
      });
      assert.deepEqual(res, { a: true, Enter: true, Backspace: true });
    } finally {
      await ctx.close();
    }
  });
  /* t4bs/T332320: /s/:id and /?legacy=1 get the same skip link. The share
     landing carries no script, so it relies on native fragment navigation
     into <main id="main" tabindex="-1">; the legacy shell is the SPA
     bundle, where #253's installSkipLinkFocus handles activation. */
  const active = (page) => page.evaluate(() => {
    const a = document.activeElement;
    const main = document.getElementById("main");
    return {
      active: a ? a.tagName + "#" + (a.id || "") + (a.classList?.contains("skip") ? ".skip" : "") : "",
      hash: location.hash,
      tabindex: main?.getAttribute("tabindex") ?? null,
      mains: document.querySelectorAll("main").length,
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null,
    };
  });

  for (const [route, canonical] of [["/s/k5n4zwar", "https://private.t4bs.com/s/k5n4zwar"], ["/?legacy=1", null]]) {
    for (const width of WIDTHS) for (const how of ["Enter", "click"]) {
      it(route + " at " + width + ": skip link is the first Tab stop; " + how + " moves focus to main#main", async () => {
        const ctx = await browser.newContext({ viewport: { width, height: 812 } });
        try {
          const page = await ctx.newPage();
          await page.route("**/*", (r) => ["GET", "HEAD"].includes(r.request().method()) ||
            (r.request().method() === "POST" && new URL(r.request().url()).pathname === "/api/session") ? r.continue() : r.abort());
          const res = await page.goto(BASE + route, { waitUntil: "networkidle" });
          assert.equal(res.status(), 200, route + " is served");
          await page.waitForTimeout(800);
          const before = await active(page);
          assert.equal(before.mains, 1, "exactly one <main>");
          assert.equal(before.tabindex, "-1", "main has tabindex=-1");
          if (canonical) assert.equal(before.canonical, canonical, "canonical");

          await page.keyboard.press("Tab");
          const first = await page.evaluate(() => {
            const a = document.activeElement;
            const r = a.getBoundingClientRect();
            return { skip: a.classList.contains("skip"), href: a.getAttribute("href"), text: a.textContent.trim(), top: r.top };
          });
          assert.equal(first.skip, true, "the first Tab stop is the skip link, got " + JSON.stringify(first));
          assert.equal(first.href, "#main");
          assert.ok(first.top >= 0, "the focused skip link is visible (top " + first.top + ")");

          if (how === "Enter") await page.keyboard.press("Enter");
          else await page.locator("a.skip").click();
          await page.waitForTimeout(250);
          const after = await active(page);
          assert.equal(after.hash, "#main", how + " sets #main");
          assert.equal(after.active, "MAIN#main", "after " + how + " document.activeElement is main#main");

          await page.keyboard.press("Tab");
          const next = await page.evaluate(() => {
            const a = document.activeElement;
            const main = document.getElementById("main");
            return { inside: !!a && main.contains(a), tag: a?.tagName };
          });
          assert.equal(next.inside, true, "the next Tab lands inside main, got " + next.tag);
        } finally {
          await ctx.close();
        }
      });
    }
  }

  it("the share landing's not-found page is unchanged (no skip link added there)", async () => {
    const ctx = await browser.newContext();
    try {
      const page = await ctx.newPage();
      const res = await page.goto(BASE + "/s/zzzzzz", { waitUntil: "domcontentloaded" });
      assert.equal(res.status(), 404);
    } finally {
      await ctx.close();
    }
  });
});

