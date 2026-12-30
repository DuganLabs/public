/* Offline regression for the prebuilt game. Requires T4BS_ARTIFACT_SHA256.
   Play against the real compiled routes and an in-memory game database.
   No external login, share, credentials, stores, or deployment. */
import assert from "node:assert/strict";
import { before, after, it } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createTenant } from "../../../../libs/greenput/src/tenant.js";
import { launchBrowser } from "../../../../tools/audit/visual-qa.mjs";
import brand from "../../../../services/tenant-site/tenants/t4bs/brand/assets.generated.js";
import { harden } from "../functions/_shared/security.js";
import { audit, origin } from "./operator-fixture.mjs";
import { openArtifact } from "./operator-artifact.mjs";

const content = new URL("../../../../services/tenant-site/tenants/t4bs/content.json", import.meta.url);
const hub = createTenant(JSON.parse(readFileSync(content, "utf8")), brand, { ownerMount: "/owner" });
const media = { js: "text/javascript", css: "text/css", png: "image/png", svg: "image/svg+xml", ico: "image/x-icon", woff2: "font/woff2" };
const owner = { name: "dl_owner_session", value: "synthetic", url: origin, httpOnly: true, secure: true, sameSite: "Lax" };
let build, browser;

before(async () => {
  build = await openArtifact(process.env.T4BS_ARTIFACT_SHA256);
  console.log("Pages directory SHA-256", build.receipt.tree);
  browser = await launchBrowser(audit("playwright").chromium);
});
after(async () => { build?.restore(); await browser?.close(); });

function game(t, errors) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const dir = new URL("../migrations/", import.meta.url);
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  for (const file of readdirSync(dir).filter(name => name.endsWith(".sql")).sort()) {
    db.exec(readFileSync(new URL(file, dir), "utf8"));
  }
  db.exec("INSERT INTO puzzles(id, category, phrase, anchors, par) VALUES(501,'NATURE','MOSS','[]',60)");
  db.exec("INSERT INTO users(id,handle,role) VALUES('a','maple','admin')");
  function prepare(sql, values = []) {
    if (!/^\s*(SELECT\b|INSERT(?: OR IGNORE)? INTO (daily_schedule|sessions|daily_results|share_cards)\b|UPDATE sessions\b)/i.test(sql)) {
      errors.push("unexpected database operation");
      throw new Error("Unexpected write");
    }
    const query = db.prepare(sql);
    return {
      bind: (...args) => prepare(sql, args), first: () => query.get(...values) ?? null,
      all: () => ({ results: query.all(...values) }), run: () => ({ meta: query.run(...values) }),
    };
  }
  const OWNER = { async fetch(url, init) {
    assert.equal(url, "https://hub.internal/internal/owner-session");
    const cookie = new Headers(init.headers).get("cookie");
    return Response.json(cookie?.split("; ").includes(owner.name + "=" + owner.value)
      ? { ok: true, primary: true, role: "owner", email: "fixture@example.com" } : { ok: false });
  } };
  return { db, env: { DB: { prepare }, ADMIN_HANDLES: "maple", OWNER, ASSETS: build.ASSETS } };
}

async function play(t, mobile = false, signedIn = !mobile) {
  const errors = [], requests = [];
  const context = await browser.newContext({
    offline: true, bypassCSP: false, serviceWorkers: "block", reducedMotion: "reduce",
    isMobile: mobile, hasTouch: mobile, colorScheme: mobile ? "dark" : "light",
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  });
  if (signedIn) await context.addCookies([owner]);
  const { db, env } = game(t, errors);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (/content[- ]security[- ]policy/i.test(message.text())) errors.push("CSP violation");
  });
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  // Intercept each native redirect, including the mounted logout and legacy login alias.
  // Playwright routing can stop at the first response in offline Chromium.
  const session = await context.newCDPSession(page);
  await session.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  session.on("Fetch.requestPaused", async ({ requestId, request, resourceType }) => {
    const url = new URL(request.url), path = url.pathname;
    async function send(response) {
      await session.send("Fetch.fulfillRequest", {
        requestId, responseCode: response.status,
        responseHeaders: [...response.headers].map(([name, value]) => ({ name, value })),
        body: Buffer.from(await response.arrayBuffer()).toString("base64"),
      });
    }
    try {
      if (url.origin === "https://fonts.googleapis.com" && path === "/css2") {
        return await send(new Response("", { headers: { "content-type": "text/css" } }));
      }
      assert.equal(url.origin, origin);
      if (build.files.has(path) && request.method === "GET") {
        return await send(new Response(build.files.get(path), { headers: { "content-type": media[path.split(".").at(-1)] } }));
      }
      if (path === "/api/log") return await send(new Response(null, { status: 204 }));
      if (path === "/owner/api/auth/login/options") return await send(Response.json({ error: "offline" }, { status: 403 }));
      if (path.startsWith("/og/score/")) {
        return await send(new Response(build.files.get("/favicon-light.png"), { headers: { "content-type": "image/png" } }));
      }
      const req = new Request(url, { method: request.method, headers: request.headers, body: request.postData });
      const isHub = path === "/owner/logout" || path === "/owner/login";
      const result = await (isHub ? hub : build.worker).fetch(req, isHub ? {} : env, { waitUntil() {} });
      requests.push([path, result.status]);
      if (!isHub && result.status === 200 && resourceType === "Document") {
        assert.equal(result.headers.get("x-t4bs-ssr"), "bn");
        assert.equal(result.headers.get("content-security-policy"),
          harden(new Response(""), { request: req }).headers.get("content-security-policy"));
      }
      if (path === "/owner/logout" || path === "/login" || path === "/owner/login") {
        assert.equal(resourceType, "Document");
        assert.equal(req.method, "GET");
        const hasOwner = req.headers.get("cookie")?.split("; ").some(c => c.startsWith(owner.name + "=")) ?? false;
        assert.equal(hasOwner, path === "/owner/logout", "unexpected session state at " + path);
      }
      if (path === "/owner/logout") {
        assert.equal(result.status, 302);
        assert.equal(result.headers.get("location"), "/owner/login");
        assert.equal(result.headers.get("cache-control"), "no-store");
        assert.match(result.headers.get("set-cookie"), /^dl_owner_session=;.*Max-Age=0/i);
      }
      if (path === "/login") {
        assert.equal(result.status, 301);
        assert.equal(new URL(result.headers.get("location"), origin).href, origin + "/owner/login?next=%2F");
      }
      await send(result);
    } catch (error) {
      errors.push(error.message);
      await session.send("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch(() => {});
    }
  });

  async function visit(path = "/") {
    await page.goto(origin + path);
    await page.locator('[data-bn-region="keyboard"] [data-kb-key="M"]:enabled').first().waitFor();
  }
  const rounds = () => db.prepare("SELECT state FROM sessions ORDER BY rowid").all().map(row => JSON.parse(row.state));
  async function guess(round, correct) {
    const letters = [..."MOSS"].filter((_, i) => !round.locked[0][i]).map(c => correct ? c : "Z");
    const response = page.waitForResponse(origin + "/api/guess");
    if (mobile) {
      for (const ch of [...letters, "ENTER"]) await page.locator('[data-kb-key="' + ch + '"]').first().tap();
    } else {
      await page.keyboard.type(letters.join(""));
      await page.keyboard.press("Enter");
    }
    const result = await (await response).json();
    if (!correct) return assert.ok(!result.finished);
    assert.equal(result.finished, "won");
    await page.locator("#play-end-title").waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(db.prepare("SELECT COUNT(*) n FROM share_cards").get().n, 1);
    assert.equal(requests.filter(([p]) => p === "/api/share-cards").length, 1);
    const credited = db.prepare("SELECT player_key FROM daily_results").all().map(r => r.player_key);
    assert.deepEqual(credited, round.mode === "daily" ? [round.playerKey] : []);
  }
  return { page, context, visit, guess, rounds, requests, db };
}

for (const mobile of [false, true]) {
  it((mobile ? "touch" : "keyboard") + " renders actual game state and help markers from the one SVG sprite", async t => {
    const x = await play(t, mobile);
    await x.visit();
    const page = x.page, round = x.rounds()[0];
    const visibleKey = letter => page.locator('[data-kb-key="' + letter + '"]').first();
    const letters = [..."SOME"].filter((_,i) => !round.locked[0][i]);
    const response = page.waitForResponse(origin + "/api/guess");
    if (mobile) {
      for (const ch of [...letters, "ENTER"]) await visibleKey(ch).tap();
    } else {
      await page.keyboard.type(letters.join(""));
      await page.keyboard.press("Enter");
    }
    assert.equal((await response).status(), 200);
    assert.equal(x.rounds().length, 1);
    for (const [letter, symbol, label] of [
      ["O", "check", "placed in this word"],
      ["S", "diamond", "in this word, not placed yet"],
      ["E", "close", "not in this word, unavailable"],
    ]) {
      const key = visibleKey(letter), marker = key.locator("[data-key-mark]");
      await marker.waitFor();
      assert.equal(await marker.count(), 1);
      assert.equal(await marker.getAttribute("data-key-mark"), symbol);
      assert.equal(await key.getAttribute("aria-label"), letter + " key, " + label);
      assert.equal(await marker.getAttribute("aria-hidden"), "true");
      assert.equal(await marker.getAttribute("focusable"), "false");
      assert.ok(await marker.locator("use").evaluate(el => {
        const ref = el.getAttribute("href"), rect = el.getBoundingClientRect();
        return !!document.getElementById(ref.slice(1)) && el.getBBox().width > 0 && rect.width > 0;
      }));
    }
    const history = page.locator('[data-bn-region="history"] [data-bn-region="past"]');
    await history.first().waitFor();
    for (const [feedback, symbol] of [["green","check"],["yellow","diamond"],["absent","close"]]) {
      const tile = history.locator('[data-feedback="' + feedback + '"]').first();
      const marker = tile.locator("[data-history-mark]");
      assert.equal(await marker.getAttribute("data-history-mark"), symbol);
      assert.ok(await marker.locator("use").evaluate(el=>el.getBBox().width>0));
      const ratio = await tile.evaluate(el=>{
        const style = getComputedStyle(el);
        const luminance = color => {
          const a = color.match(/[\d.]+/g).slice(0,3).map(n=>Number(n)/255)
            .map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
          return .2126*a[0]+.7152*a[1]+.0722*a[2];
        };
        const a = luminance(style.color), b = luminance(style.backgroundColor);
        return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      });
      assert.ok(ratio>=4.5, "history "+feedback+" actual text and marker contrast: "+ratio);
    }
    assert.ok(await visibleKey("E").isDisabled());
    assert.equal(await visibleKey("Z").locator("[data-key-mark]").count(), 0);
    assert.equal(await page.locator('svg[data-bn="icon-sprite"]').count(), 1);
    const help = page.getByRole("button", { name: "How to play" });
    if (mobile) await help.tap();else await help.press("Enter");
    const dialog = page.getByRole("dialog", { name: "HOW TO PLAY" });
    await dialog.waitFor();
    for (const symbol of ["check", "diamond", "close", "bolt"]) {
      const use = dialog.locator('use[href="#bn-icon-' + symbol + '"]');
      assert.equal(await use.count(), 1);
      assert.ok(await use.evaluate(el => el.getBBox().width > 0));
    }
    assert.doesNotMatch(await dialog.textContent(), /✓|◆|✕|⚡/);
    await dialog.getByRole("button", {name:"Got it"}).click();
    await dialog.waitFor({state:"hidden"});
    assert.equal(await visibleKey("O").locator("[data-key-mark]").count(), 1);
  });
}

for (const mobile of [false,true]) {
  it((mobile ? "touch" : "keyboard") + " keeps history and earned reveal controls on the same sprite",async t=>{
    const x=await play(t,mobile);
    x.db.exec("UPDATE puzzles SET phrase='MOSS PINE' WHERE id=501");
    await x.visit();
    const page=x.page, round=x.rounds()[0];
    const letters=[..."MOSS"].filter((_,i)=>!round.locked[0][i]);
    const response=page.waitForResponse(origin+"/api/guess");
    if(mobile){for(const ch of [...letters,"ENTER"])await page.locator('[data-kb-key="'+ch+'"]').first().tap()}
    else{await page.keyboard.type(letters.join(""));await page.keyboard.press("Enter")}
    const guessResult=await response;
    assert.equal(guessResult.status(),200);const result=await guessResult.json();
    assert.equal(result.cascadeEarned,true,JSON.stringify({feedback:result.feedback,letters:result.letters,finished:result.finished,words:result.words}));
    assert.equal(result.finished,null);
    const reveal=page.locator('button[data-bn-action="reveal"]');
    await reveal.waitFor();
    if ((await reveal.getAttribute("aria-label")).startsWith("Use a reveal token")) {
      if(mobile) await reveal.tap(); else await reveal.press("Enter");
    }
    await page.getByRole("button",{name:"Cancel reveal mode and save your token for later"}).waitFor();
    assert.equal(await reveal.locator("use").getAttribute("href"),"#bn-icon-close");
    const stat=page.locator('[data-bn-region="know-stat"][aria-label="1 reveal banked"]');
    await stat.waitFor();
    assert.ok(await stat.locator('use[href="#bn-icon-bolt"]').evaluate(el=>el.getBBox().width>0));
    const mini=page.locator('[data-bn-region="history-strip"] [data-history-mark="check"]').first();
    await mini.waitFor();
    assert.ok(await mini.locator("use").evaluate(el=>el.getBBox().width>0));
    if(mobile)await reveal.tap();else await reveal.press("Enter");
    await page.getByRole("button",{name:/Use a reveal token: 1 left/}).waitFor();
    assert.equal(await reveal.locator("use").getAttribute("href"),"#bn-icon-bolt");
    assert.equal(x.rounds()[0].tokens,1);
    if(mobile)await reveal.tap();else await reveal.press("Enter");
    const hidden=page.locator('[data-word-index="1"] [data-casc-pick]').first();
    const cascade=page.waitForResponse(origin+"/api/cascade");
    if(mobile)await hidden.tap();else await hidden.click();
    assert.equal((await cascade).status(),200);
    const toast=page.locator('[data-bn-region="toast"][data-tone="cascade"]');
    await toast.waitFor();
    assert.equal(await toast.textContent(),"FREE LETTER");
    assert.ok(await toast.locator('use[href="#bn-icon-bolt"]').evaluate(el=>el.getBBox().width>0));
    await page.locator('[data-bn-region="know-stat"][aria-label="0 reveals banked"]').waitFor();
    assert.equal(x.rounds()[0].tokens,0);
    assert.equal(await page.locator('svg[data-bn="icon-sprite"]').count(),1);
  });
}

it("the compiled schedule pins only one future date and leaves the current round alone", async t => {
  const x = await play(t);
  await x.visit();
  const rounds = x.rounds();
  x.db.exec("INSERT INTO puzzles(id,category,phrase,anchors,par) VALUES(502,'NATURE','PINE','[]',60)");
  const panel = x.page.getByRole("tabpanel");
  async function schedule() {
    await x.page.goto(origin + "/admin");
    await x.page.getByRole("tab", { name: "Daily" }).press("Enter");
    await panel.getByRole("combobox").first().waitFor();
  }
  await schedule();
  const snapshot = () => x.db.prepare("SELECT day,puzzle_id,pinned FROM daily_schedule ORDER BY day").all()
    .map(row => ({ ...row }));
  const before = snapshot();
  const day = await panel.getByRole("combobox").nth(1).evaluate(el => el.form.dataset.day);
  const original = before.find(r => r.day === day);
  assert.equal(original.pinned, 0);
  const puzzleId = original.puzzle_id === 501 ? 502 : 501;
  const writes = [];
  x.page.on("request", r => { if (r.method() === "PUT") writes.push(r.postDataJSON()); });
  const trigger = panel.getByRole("combobox", { name: "Pin a puzzle to " + day });
  await trigger.press("Alt+ArrowDown");
  await x.page.keyboard.type("#" + puzzleId);
  await x.page.keyboard.press("Enter");
  assert.equal(await panel.locator("select#pin-" + day + "[data-bn-picker-control]").inputValue(), String(puzzleId));
  assert.deepEqual(writes, []);
  assert.deepEqual(snapshot(), before);
  const response = x.page.waitForResponse(r => r.url() === origin + "/api/admin/schedule" && r.request().method() === "PUT");
  await panel.getByRole("button", { name: "Pin puzzle for " + day }).press("Enter");
  assert.equal((await response).status(), 200);
  const saved = panel.getByText("#" + puzzleId + " · pinned", { exact: true });
  await saved.waitFor();
  await schedule();
  await saved.waitFor();
  assert.deepEqual(snapshot(), before.map(r => r.day === day ? { day, puzzle_id: puzzleId, pinned: 1 } : r));
  assert.deepEqual(writes, [{ day, puzzleId }]);
  await x.visit();
  assert.deepEqual(x.rounds(), rounds);
});

for (const mobile of [false, true]) {
  it((mobile ? "touch" : "keyboard") + " leaves the game for the owner sign-in document with the original destination", async t => {
    const x = await play(t, mobile, false);
    const activate = link => mobile ? link.tap() : link.press("Enter");
    for (const path of ["/admin", "/moderate", "/submit?from=game"]) {
      await x.page.goto(origin + path);
      const link = x.page.locator('[data-bn-action="gate-sign-in"]');
      const destination = origin + "/owner/login?next=" + encodeURIComponent(path);
      // pushState can give the right URL and a Page not found screen. Require
      // an actual document response from the owner handler and its form.
      const [login] = await Promise.all([
        x.page.waitForResponse(r => r.url() === destination && r.request().isNavigationRequest()),
        activate(link),
      ]);
      assert.equal(login.status(), 200);
      await x.page.getByRole("button", { name: "Sign in with passkey" }).waitFor();
      assert.equal(x.page.url(), destination);
    }
    assert.ok(!x.requests.some(([path]) => /^\/api\/(?:admin|moderate)\//.test(path)));
    await x.page.goto(origin + "/moderate");
    await activate(x.page.locator('[data-bn-action="gate-home"]'));
    await x.page.waitForURL(origin + "/");
    assert.ok(!x.requests.some(([path]) => path === "/"), "the game home link stays in the client router");
  });
}

for (const [name, mobile, preview] of [["desktop daily", false, false], ["guest touch daily", true, false], ["free preview", false, true]]) {
  it(name + " survives reload and records exactly one result card", async t => {
    const x = await play(t, mobile);
    await x.visit(preview ? "/play?play=501" : "/");
    const [round] = x.rounds();
    assert.equal(round.mode, preview ? "free" : "daily");
    await x.visit(preview ? "/play" : "/");
    assert.equal(x.rounds().length, 1);
    assert.ok(x.requests.some(([p, status]) => p.startsWith("/api/session/") && status === 200));
    await x.guess(round, true);
    if (!preview) {
      const dialog = x.page.getByRole("dialog", { name: "Solved" });
      await dialog.getByText(/1-day streak/).waitFor();
      if (process.env.T4BS_DIALOG_SHOTS) await x.page.screenshot({
        path: process.env.T4BS_DIALOG_SHOTS + "/" + (mobile ? "phone-dark" : "desktop-light") + "-daily.png",
      });
      const done = dialog.getByRole("button", { name: "Done for today" });
      if (mobile) await done.tap();
      else await done.press("Enter");
      await x.page.locator('[data-bn-region="daily-done"]').waitFor();
      assert.equal(x.rounds().length, 1);
    }
  });
}

it("the old game login link still opens the mounted passkey page", async t => {
  const x = await play(t, false, false);
  await x.page.goto(origin + "/login");
  assert.equal(x.page.url(), origin + "/owner/login?next=%2F");
  await x.page.getByRole("button", { name: "Sign in with passkey" }).waitFor();
  assert.deepEqual(x.requests.filter(([path]) => ["/login", "/owner/login"].includes(path)),
    [["/login", 301], ["/owner/login", 200]]);
});

it("signed-out browser cannot resume or credit the previous player's daily", async t => {
  const x = await play(t);
  await x.visit();
  await x.guess(x.rounds()[0], false);
  const [prior] = x.rounds();
  assert.equal(prior.playerKey, "u:a");
  const start = x.requests.length;
  const destination = origin + "/owner/login";
  await Promise.all([
    x.page.waitForURL(destination),
    x.page.locator('button[data-bn-action="account"]').press("Enter"),
  ]);
  await x.page.getByRole("button", { name: "Sign in with passkey" }).waitFor();
  assert.deepEqual(x.requests.slice(start).filter(([path]) => ["/owner/logout", "/login", "/owner/login"].includes(path)),
    [["/owner/logout", 302], ["/owner/login", 200]]);
  assert.ok(!(await x.context.cookies()).some(c => c.name === owner.name));
  for (const path of ["/admin", "/moderate"]) {
    await x.page.goto(origin + path);
    await x.page.locator('[data-bn-region="gate"]').waitFor();
  }
  assert.ok(!x.requests.some(([path]) => /^\/api\/(?:admin|moderate)\//.test(path)));
  await x.visit();
  assert.equal(x.rounds().length, 2);
  const guest = x.rounds()[1];
  assert.match(guest.playerKey, /^a:/);
  await x.guess(guest, true);
  assert.deepEqual(x.rounds()[0], prior);
});

// The native share handler is a spy. This exercises the existing minted
// share card without opening a system sheet or accessing the clipboard.
for (const mobile of [false, true]) for (const theme of ["light", "dark"]) {
  const name = (mobile ? "phone" : "desktop") + "-" + theme;
  it("solved dialog " + name, async t => {
    const x = await play(t, mobile, true);
    const { page } = x;
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript(() => {
      window.shared = [];
      Object.defineProperty(navigator, "share", { value: async payload => { window.shared.push(payload); } });
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw Error("Unexpected copy"); } } });
    });
    await x.visit("/play?play=501");
    await x.guess(x.rounds()[0], true);
    const dialog = page.getByRole("dialog", { name: "Solved" });
    const share = dialog.getByRole("button", { name: "Share result", exact: true });
    const done = dialog.getByRole("button", { name: "Done", exact: true });
    await share.waitFor({ timeout: 4000 });
    await done.waitFor({ timeout: 4000 });
    await page.evaluate(() => document.fonts.ready);
    const capture = async state => {
      if (process.env.T4BS_DIALOG_SHOTS) await page.screenshot({
        path: process.env.T4BS_DIALOG_SHOTS + "/" + name + "-" + state + ".png", animations: "disabled",
      });
    };
    const measure = button => button.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const label = document.createRange();
      label.selectNodeContents(el);
      const r = label.getBoundingClientRect();
      function luminance([r, g, b]) {
        const [x, y, z] = [r, g, b].map(n => n / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
        return .2126*x + .7152*y + .0722*z;
      }
      // Resolve mixed colors and transparent fills over the actual card.
      const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const layers = [];
      for (let node = el; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
      const pixel = () => paint.getImageData(0, 0, 1, 1).data;
      for (const color of layers) {
        paint.fillStyle = color;
        paint.fillRect(0, 0, 1, 1);
      }
      const bg = pixel();
      paint.fillStyle = getComputedStyle(el).color;
      paint.fillRect(0, 0, 1, 1);
      const fg = pixel();
      const pair = [luminance(bg), luminance(fg)].sort((a, b) => a - b);
      return { height: rect.height, width: rect.width, dx: (r.left+r.right-rect.left-rect.right)/2,
        dy: (r.top+r.bottom-rect.top-rect.bottom)/2, inView: rect.left >= 0 && rect.right <= innerWidth &&
          rect.top >= 0 && rect.bottom <= innerHeight, contrast: bg[3] < 255 ? null : (pair[1]+.05)/(pair[0]+.05) };
    });
    const checks = { share: await measure(share), done: await measure(done) };
    await capture("solved");
    assert.equal(await done.getAttribute("data-variant"), "default");
    const hasRing = el => el.matches(":focus-visible") && parseFloat(getComputedStyle(el).outlineWidth) >= 2;
    if (!mobile) {
      for (const action of [share, done]) {
        await action.hover();
        await action.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
        checks[await action.textContent() + " hover"] = await measure(action);
      }
      await page.mouse.move(0, 0);
    }
    if (process.env.T4BS_DIALOG_SHOTS) console.log(name, JSON.stringify(checks));
    if (mobile) await share.tap();
    else {
      await share.focus();
      await page.keyboard.press("Tab");
      assert.ok(await done.evaluate(hasRing));
      await page.keyboard.press("Shift+Tab");
      assert.ok(await share.evaluate(hasRing));
      await page.keyboard.press("Enter");
    }
    await page.waitForFunction(() => window.shared.length === 1, null, { timeout: 3000 });
    const [payload] = await page.evaluate(() => window.shared);
    assert.match(payload.text, /Solved/);
    assert.match(payload.url, /\/s\//);
    assert.equal(x.requests.filter(([p]) => p === "/api/share-cards").length, 1);
    await dialog.getByRole("button", { name: "Shared", exact: true }).waitFor({ timeout: 3000 });
    await capture("shared");
    if (mobile) await done.tap();
    else {
      await page.keyboard.press("Tab");
      assert.ok(await done.evaluate(hasRing));
      await page.keyboard.press("Space");
    }
    await dialog.waitFor({ state: "hidden", timeout: 3000 });
    await page.waitForURL(origin + "/", { timeout: 3000 });
    await page.locator('main[data-bn-view="home"]').waitFor();
    assert.equal(x.rounds().length, 1);
    for (const [action, m] of Object.entries(checks)) {
      assert.ok(m.inView && m.height >= 44 && m.width >= 44 && Math.abs(m.dx) <= 2 && Math.abs(m.dy) <= 2 && m.contrast >= 4.5,
        name + " " + action + " " + JSON.stringify(m));
    }
  });
}
