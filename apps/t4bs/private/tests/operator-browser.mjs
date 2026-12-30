/* node --test apps/t4bs/private/tests/operator-browser.mjs
   Default: render the current source. T4BS_ARTIFACT_SHA256 selects the
   separately inventoried Pages build and an isolated set of captures. */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { collectPageFacts, launchBrowser } from "../../../../tools/audit/visual-qa.mjs";
import { audit, bundle, fixture, origin, output, routes } from "./operator-fixture.mjs";

const built = process.env.T4BS_ARTIFACT_SHA256 !== undefined;
const captures = built ? join(output, "..", "compiled") : output;
const screen = { 320: 720, 390: 844, 768: 1024, 1440: 900 };
const heading = { admin: "Game administration", moderate: "Moderation" };
const primary = { admin: "/api/admin/catalogue", moderate: "/api/moderate/pending" };
let browser, assets;

before(async () => {
  assets = built ? await (await import("./operator-artifact.mjs")).openArtifact(process.env.T4BS_ARTIFACT_SHA256)
    : await bundle();
  await mkdir(captures, { recursive: true });
  if (built) {
    console.log("Pages directory SHA-256", assets.receipt.tree);
    await writeFile(join(captures, "inventory.json"), JSON.stringify(assets.receipt, null, 2) + "\n");
  }
  browser = await launchBrowser(audit("playwright").chromium);
});
after(async () => { assets?.restore?.(); await browser?.close(); });

async function open(t, route, width, colorScheme, options = {}) {
  const site = fixture(assets, route, options);
  if (built) await assets.render(t, site, route, options);
  const touch = width <= 768;
  const ctx = await browser.newContext({
    viewport: { width, height: screen[width] }, hasTouch: touch, isMobile: width < 600,
    deviceScaleFactor: 1, colorScheme, reducedMotion: "reduce", timezoneId: "UTC",
    offline: true, bypassCSP: false, serviceWorkers: "block", javaScriptEnabled: !options.static,
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  if (options.noStorage) await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Disabled", "SecurityError"); } });
  });
  const issues = [];
  page.on("console", message => {
    if (/content[- ]security[- ]policy/i.test(message.text())) issues.push("browser reported a CSP violation");
  });
  const gate = Promise.withResolvers();
  t.after(async () => {
    gate.resolve();
    await ctx.close();
    assert.deepEqual(issues, [], "unexpected request, write or page exception");
  });
  page.on("pageerror", err => issues.push(err.message));
  await ctx.route("**/*", async r => {
    const req = r.request();
    const url = new URL(req.url());
    // Match the shell's optional font stylesheet with local system fallbacks.
    if (req.method() === "GET" && url.origin === "https://fonts.googleapis.com" && url.pathname === "/css2") {
      return r.fulfill({ contentType: "text/css", body: "" });
    }
    if (options.decide && req.method() === "POST" && url.href === origin + "/api/moderate/decide") {
      return r.fulfill(await options.decide(req.postDataJSON(), site));
    }
    if (options.pin && req.method() === "PUT" && url.href === origin + "/api/admin/schedule") {
      return r.fulfill(await options.pin(req.postDataJSON()));
    }
    if (site.catalogue && url.origin === origin &&
        (url.pathname === "/admin" || url.pathname === "/api/admin/catalogue" || url.pathname.startsWith("/api/admin/puzzles"))) {
      if (url.pathname === "/api/admin/catalogue" && await options.failRead?.(url)) {
        return r.fulfill({ status: 503, json: { error: "http-503" } });
      }
      const result = await site.catalogue(req);
      if (url.pathname === "/api/admin/catalogue") options.changeRead?.(result);
      return r.fulfill(result);
    }
    const response = req.method() === "GET" && url.origin === origin ? site.get(url) : null;
    if (!response) {
      issues.push(req.method() + " " + url.pathname);
      return r.abort();
    }
    if (options.failRead && url.pathname.startsWith("/api/") && await options.failRead(url)) {
      return r.fulfill({ status: 503, json: { error: "http-503" } });
    }
    if (options.pause && url.pathname.startsWith("/api/") && url.pathname !== "/api/daily") await gate.promise;
    if (url.pathname === assets.assets.js) await options.holdHydration?.();
    return r.fulfill(response);
  });
  // Wait for the actual client requests, not an identically worded SSR row.
  const loaded = options.static || options.gate || options.pause ? [] :
    [primary[route], ...(route === "moderate" ? ["/api/moderate/catalogue"] : [])]
      .map(path => page.waitForResponse(origin + path).then(r => r.finished()));
  await Promise.all([page.goto(origin + "/" + route), ...loaded]);

  const main = page.getByRole("main");
  async function capture(state = "") {
    const label = [route, width, colorScheme, state].filter(Boolean).join("-");
    const fullPage = !["reject", "daily", "daily-picker", "pin-error", "pinned", "schedule-restored"].includes(state);
    // Full-page capture positions sticky elements at the current scroll
    // offset. Measure the actual focused viewport before returning to the top.
    const top = fullPage && await page.evaluate(() => scrollY);
    if (top) await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    try {
      await page.screenshot({
        path: join(captures, label + ".png"), fullPage, animations: "disabled", scale: "css",
      });
    } finally {
      if (top) await page.evaluate(y => window.scrollTo({ top: y, behavior: "instant" }), top);
    }
  }
  async function activate(locator) {
    if (touch) return locator.tap();
    await locator.press("Enter");
  }
  return { page, main, site, touch, capture, activate, release: gate.resolve };
}

async function layout(page) {
  const facts = await page.evaluate(collectPageFacts);
  assert.ok(facts.scrollWidth <= facts.innerWidth + 1, "page overflow: " + JSON.stringify(facts.widest));
  assert.deepEqual(facts.controls.filter(c => !c.name), [], "every visible control has a name");
  assert.equal(await page.getByRole("main").count(), 1);
  assert.equal(await page.locator('svg[data-bn="icon-sprite"]').count(), 1);
  const missingIcons = await page.locator('svg[data-bn="icon"]:visible use').evaluateAll(nodes =>
    nodes.filter(el => el.getBBox().width === 0).map(el => el.getAttribute("href")));
  assert.deepEqual(missingIcons, [], "icons still resolve after hydration");
  assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
  const bad = await page.locator("main :is(button, input, textarea, select, summary):visible").evaluateAll(nodes =>
    nodes.flatMap(el => {
      const box = el.getBoundingClientRect();
      if (box.width >= 24 && box.height >= 24 && box.left >= -1 && box.right <= innerWidth + 1) return [];
      return [(el.getAttribute("aria-label") || el.name || el.innerText).trim().slice(0, 40)
        + " " + Math.round(box.width) + "x" + Math.round(box.height) + " at " + Math.round(box.left)];
    }));
  assert.deepEqual(bad.slice(0, 3), [], "unreachable or undersized control");
  const wrapped = await page.locator('footer fieldset[data-bn="appearance"]:visible label span').evaluateAll(nodes =>
    nodes.filter(el => {
      const range = document.createRange();
      range.selectNodeContents(el.lastChild);
      return range.getClientRects().length !== 1 || el.scrollWidth > el.clientWidth + 1;
    }).map(el => el.innerText));
  assert.deepEqual(wrapped, [], "theme labels fit without clipping or breaking words");
  const clipped = await page.locator(':is([role="alert"], [role="status"]):visible').evaluateAll(nodes =>
    nodes.some(node => {
      const box = node.getBoundingClientRect();
      return box.left < -1 || box.right > innerWidth + 1 || node.scrollWidth > node.clientWidth + 1;
    }));
  assert.equal(clipped, false, "announcements fit the viewport");
}

async function skip(page) {
  await page.keyboard.press("Tab");
  assert.ok(await page.locator("a.skip:focus").count(), "skip link is first");
  await page.keyboard.press("Enter");
  assert.ok(await page.locator("main#main:focus").count(), "skip focuses the main landmark");
  await page.keyboard.press("Tab");
  assert.ok(await page.locator("main :focus").count(), "Tab stays inside main after skipping");
}

async function disclosure(summary, open) {
  const chevron = summary.locator(':scope > svg[data-bn="icon"][aria-hidden="true"]:last-child');
  assert.equal(await chevron.locator('use[href="#bn-icon-down"]').count(), 1);
  // The same symbol must actually turn when its parent details opens.
  const direction = await chevron.evaluate(async svg => {
    // Even reduced-motion transitions can end on the next frame.
    await Promise.all(svg.getAnimations().map(animation => animation.finished));
    return Math.sign(new DOMMatrixReadOnly(getComputedStyle(svg).transform).d);
  });
  assert.equal(direction, open ? -1 : 1, "disclosure points up when expanded and down when collapsed");
}

function pinPicker(scope, day) {
  return {
    trigger: scope.getByRole("combobox", { name: "Pin a puzzle to " + day }),
    control: scope.locator("select#pin-" + day + "[data-bn-picker-control]"),
  };
}

async function choosePuzzle({ trigger, control }, id, touch = false) {
  const page = trigger.page();
  if (touch) {
    await trigger.tap();
    await page.getByRole("listbox").getByRole("option", { name: "#" + id + " ·" }).tap();
  } else {
    await trigger.press("Alt+ArrowDown");
    await page.keyboard.type("#" + id);
    assert.equal(await control.inputValue(), "", "typeahead does not commit");
    await page.keyboard.press("Enter");
  }
  assert.equal(await control.inputValue(), String(id));
}

async function adminTabs({ page, main, touch, capture }) {
  const tabs = main.getByRole("tab");
  assert.deepEqual(await tabs.allTextContents(), ["Catalogue", "Daily", "Queue", "People", "Stats"]);
  if (!touch) {
    await skip(page);
    assert.equal(await tabs.first().evaluate(el => el === document.activeElement), true);
  }
  const panel = main.getByRole("tabpanel");
  for (const [name, expected] of [["Daily", "2026-09-15"], ["Queue", "Duplicate phrase"], ["People", "fern"], ["Stats", "264"]]) {
    const tab = main.getByRole("tab", { name, exact: true });
    if (touch) await tab.tap();
    else await page.keyboard.press("ArrowRight");
    assert.equal(await tab.getAttribute("aria-selected"), "true");
    if (!touch) assert.ok(await tab.evaluate(el => el === document.activeElement && el.matches(":focus-visible")));
    assert.equal(await panel.getAttribute("id"), await tab.getAttribute("aria-controls"));
    await panel.getByText(expected, { exact: false }).first().waitFor();
    if (name === "Daily") {
      assert.equal(await panel.getByRole("combobox").count(), 30, "past days cannot be pinned");
      const { trigger: first, control } = pinPicker(panel, "2026-09-15");
      assert.equal(await control.inputValue(), "");
      assert.ok(await first.isEnabled());
      {
        const writes = [];
        const observe = req => { if (req.method() === "PUT") writes.push(req.url()); };
        page.on("request", observe);
        try {
          if (touch) await first.tap();
          else await first.press("Alt+ArrowDown");
          const menu = page.locator('[data-bn="picker-panel"][role="listbox"]');
          await menu.waitFor();
          assert.equal(await menu.count(), 1);
          assert.equal(await first.getAttribute("aria-expanded"), "true");
          assert.equal(await first.getAttribute("aria-controls"), await menu.getAttribute("id"));
          assert.ok(await menu.getByRole("option").count() > 1);
          assert.ok(await menu.getByRole("option").first().isVisible());
          assert.ok(await menu.evaluate(el => {
            const box = el.getBoundingClientRect();
            return box.left >= 0 && box.top >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1;
          }), "open picker fits the viewport");
          assert.ok(await menu.locator('use[href="#bn-icon-check"]').first().evaluate(el => el.getBBox().width > 0), "the selected option renders the shared check");
          const pie = menu.getByRole("option", { name: "FRESH APPLE PIE (#102 · FOOD AND DRINK)", exact: true });
          assert.equal(await pie.locator("small").innerText(), "#102 · FOOD AND DRINK");
          assert.ok(await menu.evaluate(el => {
            const labels = [...el.querySelectorAll("[data-option-label]")];
            return labels.length === el.querySelectorAll("[role=option]").length - 1 &&
              labels.every(label => {
                const detail = label.querySelector("small").getBoundingClientRect();
                const name = label.getBoundingClientRect();
                return detail.top > name.top && Math.abs(detail.left - name.left) < 1;
              }) && el.scrollWidth <= el.clientWidth + 1;
          }), "puzzle labels and categories share a consistent leading edge");
          if (!touch) {
            await page.keyboard.type("Fresh apple");
            assert.equal(await first.getAttribute("aria-activedescendant"), await pie.getAttribute("id"));
            assert.equal(await control.inputValue(), "");
          }
          await capture("daily-picker");
          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("Escape");
          await menu.waitFor({ state: "hidden" });
          assert.equal(await first.getAttribute("aria-expanded"), "false");
          assert.equal(await control.inputValue(), "");
          assert.ok(await first.evaluate(el => el === document.activeElement));
          assert.deepEqual(writes, [], "dismissing the picker cannot pin a puzzle");
        } finally {
          page.off("request", observe);
        }
      }
      const history = panel.locator("details");
      const summary = history.locator("summary");
      const today = panel.locator("[data-today]");
      assert.ok(await today.evaluate(el => el.getBoundingClientRect().top < innerHeight), "today is visible without scrolling");
      assert.equal(await history.getByRole("combobox", { includeHidden: true }).count(), 0);
      assert.ok(await today.getByRole("button", { name: "Pin puzzle for 2026-09-15" }).isDisabled());
      await disclosure(summary, false);
      await summary.press("Enter");
      assert.equal(await history.getByRole("listitem").count(), 14);
      await disclosure(summary, true);
      await summary.press("Enter");
      assert.ok(await history.getByRole("list").isHidden());
      if (!touch) await tab.focus();
      assert.equal(await panel.locator("style,[style]").count(), 0, "no inline styling in schedule controls");
      assert.equal(await panel.locator('option[value="105"]').count(), 0, "retired puzzle is never offered");
    }
    if (name === "People") {
      await panel.getByRole("searchbox").fill("reed");
      await panel.getByText("reed", { exact: false }).first().waitFor();
      if (!touch) {
        for (let i = 0; i < 4 && !await tab.evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Shift+Tab");
        assert.ok(await tab.evaluate(el => el === document.activeElement), "Shift+Tab reaches active tab from search");
      }
    }
    await capture(name.toLowerCase());
    await layout(page);
  }
  if (touch) await tabs.first().tap();
  else await page.keyboard.press("Home");
  assert.equal(await tabs.first().getAttribute("aria-selected"), "true");
}

async function catalogue({ page, main, touch, activate, capture }) {
  const filter = main.getByRole("searchbox", { name: /find puzzles/i });
  if (touch) await filter.tap();
  else {
    for (let i = 0; i < 6 && !await filter.evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
    assert.ok(await filter.evaluate(el => el === document.activeElement), "filter in Tab sequence");
  }
  await page.keyboard.type("apple");
  const edit = main.locator('[data-action="adm-edit"]:visible');
  await main.getByText("A WALK IN THE PARK", { exact: true }).first().waitFor({ state: "hidden" });
  assert.equal(await edit.count(), 1);
  assert.equal(await edit.first().getAttribute("data-id"), "102");
  await activate(edit.first());
  const phrase = main.locator('input[name="phrase"]');
  assert.ok(await main.locator('input[name="category"]:focus').count(), "editor takes focus");
  assert.equal(await phrase.inputValue(), "FRESH APPLE PIE");
  await phrase.fill("NEW APPLE PIE");
  await capture("edit");
  await layout(page);
  const cancel = main.getByRole("button", { name: /cancel/i });
  await activate(cancel);
  await phrase.waitFor({ state: "hidden" });
  assert.ok(await edit.first().evaluate(el => el === document.activeElement), "editor restores focus");
  await main.getByText("FRESH APPLE PIE", { exact: true }).first().waitFor();
  await filter.fill("");
  await activate(main.getByRole("button", { name: /add (?:a )?puzzle/i }));
  assert.equal(await phrase.inputValue(), "");
  assert.ok(await main.getByRole("button", { name: /save/i }).isVisible());
  await activate(cancel);
  await phrase.waitFor({ state: "hidden" });
}

async function rejectAndCancel({ page, main, touch, activate, capture }) {
  const reject = main.getByRole("button", { name: /reject/i }).first();
  await activate(reject);
  const dialog = page.getByRole("dialog", { name: /reject submission/i });
  const reason = dialog.getByRole("textbox", { name: /reason for rejection/i });
  const cancel = dialog.getByRole("button", { name: /cancel/i });
  await cancel.waitFor();
  assert.ok(await reason.evaluate(el => el.required && el === document.activeElement));
  assert.ok(await dialog.getByText("GARDEN AFTER THE RAIN").isVisible());
  await reason.fill("Duplicate phrase");
  await capture("reject");
  const title = await dialog.getByRole("heading").boundingBox();
  const field = await reason.boundingBox();
  assert.ok(field.width >= 200 && title.y + title.height < field.y, "readable, vertically stacked dialog");
  const devtools = await page.context().newCDPSession(page);
  const { nodes } = await devtools.send("Accessibility.getFullAXTree");
  await devtools.detach();
  const ax = nodes.filter(n => !n.ignored);
  const modal = ax.find(n => n.role.value === "dialog");
  assert.match(modal.name.value, /reject submission/i);
  assert.match(modal.description.value, /GARDEN AFTER THE RAIN.*Your reason will be saved with this decision/i);
  assert.ok(ax.some(n => n.name?.value === "GARDEN AFTER THE RAIN"));
  assert.ok(ax.some(n => n.role.value === "textbox" && /reason for rejection/i.test(n.name.value)));
  assert.deepEqual(ax.filter(n => n.role.value === "button").map(n => n.name.value).sort(), ["Cancel", "Reject submission"]);
  await layout(page);
  await activate(cancel);
  await dialog.waitFor({ state: "hidden" });
  if (!touch) {
    assert.ok(await reject.evaluate(el => el === document.activeElement), "returns to originating action");
    await page.keyboard.press("Enter");
    assert.equal(await reason.inputValue(), "", "dismissed reason cleared");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  }
  assert.equal(await main.getByRole("button", { name: /reject/i }).count(), 3);
}

async function moderation(x) {
  const { page, main, touch, activate } = x;
  await main.getByRole("heading", { name: /pending submissions/i, level: 2 }).waitFor();
  if (!touch) await skip(page);
  await rejectAndCancel(x);
  const summary = main.locator("summary").filter({ hasText: /outdoors/i });
  await disclosure(summary, false);
  await activate(summary);
  await disclosure(summary, true);
  if (touch) {
    const edges = await summary.evaluate(el => {
      const style = getComputedStyle(el);
      return { shadow: style.boxShadow, outline: style.outlineStyle };
    });
    assert.deepEqual(edges, { shadow: "none", outline: "none" }, "a tap must not leave a hover or focus ring on the summary");
  } else {
    assert.ok(await summary.evaluate(el => el.matches(":focus-visible")), "keyboard focus remains visible after opening");
  }
  const categories = main.locator('details[name="mod-catalogue"]');
  assert.ok(await categories.count() > 1, "catalogue fixture has distinct category disclosures");
  const other = categories.locator('summary').filter({ hasNotText: /outdoors/i }).first();
  await activate(other);
  assert.equal(await categories.locator('summary').filter({ hasText: /outdoors/i }).evaluate(el => el.parentElement.open), false);
  await activate(summary);
  assert.equal(await categories.locator('summary').filter({ hasNotText: /outdoors/i }).first().evaluate(el => el.parentElement.open), false);
  await x.capture("catalogue-open");
  const link = main.getByRole("link", { name: /preview.*walk in the park/i });
  assert.equal(await link.getAttribute("href"), "/play?play=101");
  assert.ok(await link.isVisible());
  assert.equal(await main.getByText("BETTER LATE THAN NEVER").count(), 0);
  await layout(page);
  const search = main.getByRole("searchbox", { name: /find phrases/i });
  await search.fill("no matching fixture");
  await main.getByRole("status").filter({ hasText: /no matching phrases/i }).waitFor();
  await search.fill("pie");
  assert.equal(await main.getByRole("link", { name: /preview.*fresh apple pie/i }).getAttribute("href"), "/play?play=102");
  assert.equal(await main.getByRole("link", { name: /preview/i }).count(), 1);
}

describe("private T4BS operator screens", { concurrency: 3 }, () => {
  // Only the compiled Pages Worker handles these writes. The regular
  // operator fixture remains read-only and cannot fake a successful save.
  if (built) for (const [width, theme] of [[1440, "light"], [390, "dark"]]) {
    it("Catalogue persists a new puzzle and an edited puzzle at " + width, async t => {
      let missNextRead = false, differentRead = false;
      const { page, main, activate, capture } = await open(t, "admin", width, theme, {
        editPuzzles: true, large: true,
        changeRead: response => {
          if (!differentRead) return;
          differentRead = false;
          const records = JSON.parse(response.body);
          records.find(row => row.id === 144).phrase = "WINTER SUNSET";
          response.body = JSON.stringify(records);
        },
        failRead: () => {
          const fail = missNextRead;
          missNextRead = false;
          return fail;
        },
      });
      const writes = [];
      page.on("request", req => { if (req.method() !== "GET") writes.push(req.method()); });
      const find = main.getByRole("searchbox", { name: /find puzzles/i });
      const add = main.getByRole("button", { name: "Add puzzle", exact: true });
      const form = main.locator("form[data-bn-region=edit-form]");
      const field = name => form.locator("input[name=" + name + "]");
      const save = form.getByRole("button", { name: "Save" });
      const row = main.getByRole("button", { name: "Edit puzzle 144", exact: true });
      const submit = async (method, status) => {
        const [response] = await Promise.all([
          page.waitForResponse(r => r.request().method() === method && r.url().startsWith(origin + "/api/admin/puzzles")),
          activate(save),
        ]);
        assert.equal(response.status(), status);
        return response.json();
      };
      await find.fill("apple");
      await activate(add);
      await field("category").fill(" outdoors ");
      await field("phrase").fill("winter    sunset");
      await field("anchors").fill("1:2, 0:0");
      await field("par").fill("91");
      assert.deepEqual(await submit("POST", 201), { id: 144 });
      await row.waitFor();
      assert.ok(await row.evaluate(el => el.matches(":focus")), "reveal the saved item beyond page one");
      await main.getByText("WINTER SUNSET", { exact: true }).waitFor();
      await layout(page);
      const added = main.getByText("Puzzle #144 added.", { exact: true });
      await added.waitFor();
      await capture("added");
      await activate(row);
      assert.equal(await added.count(), 0);
      assert.equal(await page.getByText("Puzzle added", { exact: true }).count(), 0);
      assert.equal(await field("category").inputValue(), "OUTDOORS");
      assert.equal(await field("anchors").inputValue(), "0:0, 1:2");
      assert.equal(await field("par").inputValue(), "91");
      await field("phrase").fill("spring   mist");
      await field("category").fill("Nature");
      await field("anchors").fill("8:7");
      await activate(save);
      assert.ok(await field("anchors").evaluate(el => el.matches(":invalid:focus") && !!el.validationMessage));
      assert.deepEqual(writes, ["POST"], "invalid coordinates keep the draft local");
      await field("anchors").fill("");
      await field("par").fill("");
      missNextRead = true;
      const changed = await submit("PATCH", 200);
      assert.deepEqual(changed, { id: 144, category: "NATURE", phrase: "SPRING MIST",
        anchors: [{ wi: 0, li: 0 }, { wi: 1, li: 1 }], par: null });
      const retry = main.getByRole("button", { name: "Try again" });
      await retry.waitFor();
      await main.getByText(/could not confirm puzzle #144.*refresh/i).first().waitFor();
      assert.equal(await page.getByText("Puzzle #144 saved.", { exact: true }).count(), 0);
      assert.equal(await main.getByText("WINTER SUNSET", { exact: true }).count(), 0);
      await capture("saved-refresh");
      // The next list may contain a conflicting edit. Never show a success
      // message for a row that differs from the validated submission.
      differentRead = width === 390;
      await activate(retry);
      await row.waitFor();
      assert.ok(await row.evaluate(el => el.matches(":focus")));
      if (width === 390) {
        await main.getByText(/#144 has different details/i).waitFor();
        assert.equal(await page.getByText("Puzzle #144 saved.", { exact: true }).count(), 0);
        await capture("saved-conflict");
        await activate(retry);
        await main.getByText("SPRING MIST", { exact: true }).waitFor();
      } else await page.getByText("Puzzle #144 saved.", { exact: true }).waitFor();
      await capture("saved");
      const [list] = await Promise.all([page.waitForResponse(origin + "/api/admin/catalogue"), page.reload()]);
      const records = await list.json();
      assert.equal(records.length, 44);
      const saved = records.find(p => p.id === 144);
      assert.equal(saved.category, "NATURE");
      assert.equal(saved.phrase, "SPRING MIST");
      assert.equal(saved.parIsDerived, true);
      assert.deepEqual(saved.anchors, changed.anchors);
      await find.fill("#144");
      await activate(row);
      assert.equal(await field("phrase").inputValue(), saved.phrase);
      assert.equal(await field("anchors").inputValue(), "0:0, 1:1");
      assert.equal(await field("par").inputValue(), "");
      assert.deepEqual(writes, ["POST", "PATCH"]);
      await capture("reopened");
      await layout(page);
    });
  }
  for (const [width, theme] of [[1440, "light"], [390, "dark"]]) {
    it("Daily retains its retry after visiting Stats at " + width, async t => {
      let attempts = 0;
      const { page, main, site, touch, capture, activate } = await open(t, "admin", width, theme, {
        failRead: url => url.pathname === "/api/admin/schedule" && ++attempts === 1,
      });
      const tab = name => main.getByRole("tab", { name });
      const retry = main.getByRole("button", { name: /try again/i });
      if (touch) await tab("Daily").tap();
      else { await skip(page); await page.keyboard.press("ArrowRight"); }
      await retry.waitFor();
      if (touch) await tab("Stats").tap();
      else await page.keyboard.press("End");
      await main.getByText("Game activity").waitFor();
      assert.equal(await retry.count(), 0);
      if (touch) await tab("Daily").tap();
      else {
        await page.keyboard.press("Home");
        await page.keyboard.press("ArrowRight");
      }
      assert.equal(await tab("Daily").getAttribute("aria-selected"), "true");
      assert.equal(await retry.count(), 1, "returning must not strand the operator in a loading state");
      assert.equal(await main.getByText(/loading the schedule/i).count(), 0);
      assert.equal(attempts, 1);
      if (!touch) {
        await page.keyboard.press("Shift+Tab");
        assert.ok(await retry.evaluate(el => el === document.activeElement && el.matches(":focus-visible")));
      }
      await layout(page);
      await capture("schedule-retry");
      await activate(retry);
      await main.getByRole("combobox", { name: "Pin a puzzle to 2026-09-15" }).waitFor();
      assert.equal(await main.getByRole("combobox").count(), 30);
      if (!touch) assert.ok(await tab("Daily").evaluate(el => el === document.activeElement && el.matches(":focus-visible")));
      assert.deepEqual(site.requests, [primary.admin, "/api/admin/schedule", "/api/admin/stats", "/api/admin/schedule"]);
      assert.equal(await retry.count(), 0);
      await layout(page);
      await capture("schedule-restored");
    });
  }
  it("a late failure in Queue stays there while Stats remains usable", async t => {
    const held = Promise.withResolvers();
    const started = Promise.withResolvers();
    t.after(() => held.resolve());
    let attempts = 0;
    const { main, page, site, activate } = await open(t, "admin", 390, "light", {
      async failRead(url) {
        if (url.pathname !== "/api/moderate/decided" || ++attempts !== 1) return false;
        started.resolve();
        await held.promise;
        return true;
      },
    });
    const queue = main.getByRole("tab", { name: "Queue" });
    const retry = main.getByRole("button", { name: /try again/i });
    await activate(queue);
    await started.promise;
    await activate(main.getByRole("tab", { name: "Stats" }));
    await main.getByText("Game activity").waitFor();
    const failed = page.waitForResponse(r => r.url().includes("/api/moderate/decided") && r.status() === 503);
    held.resolve();
    await (await failed).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await retry.count(), 0, "the hidden queue must not report a Stats failure");
    await activate(queue);
    await retry.waitFor();
    assert.equal(await main.getByRole("button", { name: /approve submission/i }).count(), 0);
    await activate(retry);
    await main.getByText(/Duplicate phrase/).first().waitFor();
    assert.equal(attempts, 2);
    assert.equal(site.requests.filter(path => path === "/api/admin/stats").length, 1);
  });
  it("retrying the queue after an approval never offers the old decision during refresh", async t => {
    const held = Promise.withResolvers();
    const refreshing = Promise.withResolvers();
    const decisions = [];
    let reads = 0;
    const { main, activate } = await open(t, "admin", 390, "dark", {
      decide(data, site) {
        decisions.push(data.id);
        return site.reviewed(data);
      },
      async failRead(url) {
        if (url.pathname !== "/api/moderate/pending") return false;
        if (++reads === 3) {
          refreshing.resolve();
          await held.promise;
        }
        return reads === 2;
      },
    });
    const approve = main.getByRole("button", { name: /approve submission 21/i });
    await activate(main.getByRole("tab", { name: "Queue" }));
    await activate(approve);
    const retry = main.getByRole("button", { name: /try again/i });
    await retry.waitFor();
    try {
      await activate(retry);
      await refreshing.promise;
      assert.equal(await approve.count(), 0);
      await main.getByText(/loading the queue/i).waitFor();
    } finally { held.resolve(); }
    await main.getByRole("button", { name: /approve submission 22/i }).waitFor();
    assert.equal(await approve.count(), 0);
    assert.deepEqual(decisions, [21]);
  });
  it("Daily can retry a failed catalogue without requesting the schedule twice", async t => {
    let attempts = 0;
    const { main, site, activate } = await open(t, "admin", 390, "light", {
      failRead: url => url.pathname === primary.admin && ++attempts === 1,
    });
    const retry = main.getByRole("button", { name: /try again/i });
    await retry.waitFor();
    await activate(main.getByRole("tab", { name: "Daily" }));
    await main.getByRole("alert").filter({ hasText: /could not load the catalogue/i }).waitFor();
    assert.equal(await main.getByRole("combobox").count(), 0);
    await activate(retry);
    const first = pinPicker(main, "2026-09-15");
    await first.trigger.waitFor();
    assert.equal(await first.control.locator('option[value="102"]').count(), 1);
    assert.deepEqual(site.requests, [primary.admin, "/api/admin/schedule", primary.admin]);
  });
  it("People retries the failed search with the current handle only", async t => {
    const queries = [];
    const { main, activate } = await open(t, "admin", 390, "light", {
      failRead(url) {
        if (url.pathname !== "/api/moderate/users") return false;
        queries.push(url.searchParams.get("q") || "");
        return queries.length === 2;
      },
    });
    await activate(main.getByRole("tab", { name: "People" }));
    await main.getByText(/fern/).first().waitFor();
    await main.getByRole("searchbox").fill("reed");
    const retry = main.getByRole("button", { name: /try again/i });
    await retry.waitFor();
    await activate(main.getByRole("tab", { name: "Catalogue" }));
    assert.equal(await retry.count(), 0);
    await activate(main.getByRole("tab", { name: "People" }));
    await activate(retry);
    await main.getByText(/reed/).first().waitFor();
    assert.deepEqual(queries, ["", "reed", "reed"]);
  });
  it("a failed Stats read survives a successful Queue read", async t => {
    let attempts = 0;
    const { main, activate } = await open(t, "admin", 390, "dark", {
      failRead: url => url.pathname === "/api/admin/stats" && ++attempts === 1,
    });
    const stats = main.getByRole("tab", { name: "Stats" });
    const retry = main.getByRole("button", { name: /try again/i });
    await activate(stats);
    await retry.waitFor();
    await activate(main.getByRole("tab", { name: "Queue" }));
    await main.getByText(/Duplicate phrase/).first().waitFor();
    assert.equal(await retry.count(), 0);
    await activate(stats);
    await activate(retry);
    await main.getByText("Game activity").waitFor();
    assert.equal(attempts, 2);
  });
  for (const [width, theme] of [[1440, "light"], [390, "dark"]]) {
    it("Daily requires an explicit pin and preserves other choices at " + width, async t => {
      const writes = [];
      const held = Promise.withResolvers();
      const day = "2026-09-16";
      const expected = { day, puzzleId: 102 };
      const { page, main, activate, touch, capture } = await open(t, "admin", width, theme, {
        async pin(data) {
          writes.push(data);
          if (writes.length === 1) return { status: 503, json: { error: "http-503" } };
          await held.promise;
          return { json: { ...data, pinned: true } };
        },
      });
      await activate(main.getByRole("tab", { name: "Daily" }));
      const choice = pinPicker(main, day);
      const other = pinPicker(main, "2026-09-17");
      const row = main.locator('[data-bn-region="day-row"]').filter({ hasText: day });
      const pin = row.getByRole("button", { name: "Pin puzzle for " + day });
      await choosePuzzle(choice, 102, touch);
      assert.deepEqual(writes, [], "moving through puzzle choices never changes the schedule");
      await row.locator('[data-bn-region="selection"]').getByText(/FRESH APPLE PIE/).waitFor();
      if (!touch) {
        await page.keyboard.press("Tab");
        assert.ok(await pin.evaluate(el => el.matches(":focus-visible")));
      }
      await activate(pin);
      await row.getByRole("alert").waitFor();
      assert.equal(await choice.control.inputValue(), "102");
      assert.deepEqual(writes, [expected]);
      assert.ok(await pin.isEnabled());
      await capture("pin-error");
      await choosePuzzle(other, 103, touch);
      try {
        const sent = page.waitForRequest(r => r.method() === "PUT");
        await activate(pin);
        await sent;
        assert.ok(await choice.trigger.isDisabled());
        assert.ok(await choice.control.isDisabled());
        assert.ok(await pin.isDisabled());
        await page.keyboard.press("Enter");
        assert.deepEqual(writes, [expected, expected]);
      } finally {
        held.resolve();
      }
      await row.getByText("#102 · pinned", { exact: true }).waitFor();
      assert.equal(await row.getByRole("alert").count(), 0);
      assert.equal(await choice.control.inputValue(), "");
      assert.ok(await pin.isDisabled());
      if (!touch) assert.ok(await choice.trigger.evaluate(el => el === document.activeElement));
      assert.equal(await other.control.inputValue(), "103");
      assert.deepEqual(writes, [expected, expected], "only the explicit retry can pin");
      await capture("pinned");
      await layout(page);
    });
  }
  it("Daily only confirms the requested puzzle and day without taking focus from another date", async t => {
    const held = Promise.withResolvers();
    const { main } = await open(t, "admin", 1440, "dark", {
      async pin(data) {
        await held.promise;
        return { json: { ...data, pinned: true, day: "2026-09-17" } };
      },
    });
    await main.getByRole("tab", { name: "Daily" }).press("Enter");
    const first = pinPicker(main, "2026-09-16");
    const next = main.getByRole("combobox", { name: "Pin a puzzle to 2026-09-17" });
    try {
      await choosePuzzle(first, 103);
      await main.getByRole("button", { name: "Pin puzzle for 2026-09-16" }).press("Enter");
      await next.focus();
    } finally {
      held.resolve();
    }
    await main.getByRole("alert").filter({ hasText: "2026-09-16" }).waitFor();
    assert.equal(await first.control.inputValue(), "103");
    assert.ok(await next.evaluate(el => el === document.activeElement));
    assert.equal(await main.getByText("#103 · pinned", { exact: true }).count(), 0);
  });
  it("an operator can page and filter the full catalogue", async t => {
    const { main, page, site } = await open(t, "admin", 390, "dark", { large: true });
    assert.equal((site.html.match(/data-action="adm-edit"/g) ?? []).length, 20, "first paint matches page size");
    const pager = main.getByRole("navigation", { name: /catalogue pages/i });
    const previous = pager.getByRole("button", { name: /previous/i });
    const next = pager.getByRole("button", { name: /next/i });
    const rows = main.locator('[data-action="adm-edit"]');
    assert.equal(await rows.count(), 20);
    assert.ok(await previous.isDisabled());
    await next.tap();
    assert.equal(await rows.first().getAttribute("data-id"), "121");
    await next.tap();
    assert.equal(await rows.count(), 3);
    assert.ok(await next.isDisabled());
    await layout(page);
    await previous.tap();
    assert.equal(await rows.first().getAttribute("data-id"), "121");
    const search = main.getByRole("searchbox", { name: /find puzzles/i });
    await search.fill("#143");
    assert.equal(await rows.count(), 1);
    assert.equal(await rows.first().getAttribute("data-id"), "143");
    assert.ok(await pager.isHidden());
    await search.fill("not in this catalogue");
    await main.getByText(/no matching puzzles/i).waitFor();
    assert.equal(await rows.count(), 0);
    await search.fill("");
    assert.ok(await previous.isDisabled());
    assert.equal(await rows.first().getAttribute("data-id"), "101");
  });

  for (const route of routes) {
    it(route + " footer follows the system and restores an explicit choice before hydration", async t => {
      let pause;
      const { main, page, touch, capture } = await open(t, route, route === "admin" ? 1440 : 320, "light",
        { holdHydration: () => pause?.promise });
      const group = main.getByRole("group", { name: "Theme" });
      const option = name => group.getByRole("radio", { name, exact: true });
      // Media emulation and the reduced-motion transition can complete
      // on different frames. Wait for the actual rendered color.
      const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const painted = expected => page.waitForFunction(color =>
        getComputedStyle(document.body).backgroundColor === color, expected);
      const stored = () => page.evaluate(() => localStorage.getItem("bn:appearance"));
      await group.waitFor();
      assert.equal(await option("System").isChecked(), true);
      const original = await background();
      const leave = main.getByRole("link", { name: /leave .* and play today's puzzle/i });
      assert.equal(await leave.getAttribute("href"), "/");
      if (touch) await option("Dark").tap();
      else {
        await leave.focus();
        await page.keyboard.press("Tab");
        assert.ok(await option("System").evaluate(el => el === document.activeElement));
        await page.keyboard.press("ArrowRight");
        assert.ok(await option("Light").isChecked());
        await page.keyboard.press("ArrowRight");
        assert.ok(await option("Dark").evaluate(el => {
          const ring = getComputedStyle(el.nextElementSibling);
          return el === document.activeElement && el.checked && ring.outlineStyle === "solid" &&
            parseFloat(ring.outlineWidth) >= 2 && ring.outlineColor !== "rgba(0, 0, 0, 0)";
        }), "arrow keys move the visible focus ring to Dark");
      }
      await page.waitForFunction(color => getComputedStyle(document.body).backgroundColor !== color, original);
      const dark = await background();
      assert.notEqual(dark, original);
      assert.equal(await stored(), "dark");
      assert.equal(await page.locator('meta[name="color-scheme"]').getAttribute("content"), "dark");
      assert.equal(await page.locator('meta[name="theme-color"][media="all"]').getAttribute("data-bn-media"),
        "(prefers-color-scheme: dark)");
      assert.ok(await group.getByRole("radio").evaluateAll(nodes => nodes.length === 3 && nodes.every(node => {
        const rect = node.getBoundingClientRect();
        return rect.width >= 44 && rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth;
      })));
      assert.ok(await option("Dark").evaluate(el => {
        const rect = el.getBoundingClientRect();
        return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === el;
      }), "the focused choice is unobscured in the viewport");
      await capture("footer-dark");
      // Observe the parsed theme with the module that mounts the SPA held back.
      pause = Promise.withResolvers();
      try {
        await page.reload({ waitUntil: "commit" });
        await main.locator("footer").waitFor({ state: "attached" });
        assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
      } finally { pause.resolve(); }
      await page.waitForLoadState("load");
      await main.getByRole("searchbox").first().waitFor();
      await group.waitFor();
      assert.ok(await option("Dark").isChecked());
      if (!touch) {
        await page.getByRole("link", { name: "Moderation", exact: true }).click();
        await main.getByRole("heading", { name: "Moderation", exact: true }).waitFor();
        assert.ok(await option("Dark").isChecked());
        await page.getByRole("link", { name: "Game administration", exact: true }).click();
        await main.getByRole("heading", { name: "Game administration", exact: true }).waitFor();
        assert.ok(await option("Dark").isChecked());
      }
      await page.emulateMedia({ colorScheme: "dark" });
      await option("Light").click();
      await painted(original);
      await option("System").click();
      await painted(dark);
      assert.equal(await stored(), null);
      await page.emulateMedia({ colorScheme: "light" });
      await painted(original);
      assert.equal(await page.locator('meta[name="color-scheme"]').getAttribute("content"), "light dark");
      assert.equal(await page.locator('meta[name="theme-color"][media^="(prefers-color-scheme:"]').count(), 2);
      await layout(page);
      if (!touch) {
        const second = await page.context().newPage();
        await second.goto(origin + "/" + route);
        await second.getByRole("searchbox").first().waitFor();
        await second.getByRole("radio", { name: "Dark", exact: true }).click();
        await page.locator('html[data-theme="dark"]').waitFor();
        assert.ok(await option("Dark").isChecked());
        await second.close();
      }
      if (touch) await leave.tap();
      else await leave.press("Enter");
      await page.waitForURL(origin + "/");
      assert.equal(await main.locator("footer").count(), 0);
    });
    it(route + " footer still works with browser storage disabled", async t => {
      const { main, page } = await open(t, route, 390, "dark", { noStorage: true });
      const light = main.getByRole("radio", { name: "Light", exact: true });
      await light.tap();
      assert.ok(await light.isChecked());
      assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
      await layout(page);
    });
    for (const width of [1440, 390, 768, 320]) for (const scheme of ["light", "dark"]) {
      it(route + " " + width + " " + scheme, async t => {
        const x = await open(t, route, width, scheme);
        const { page, main, capture } = x;
        await main.getByText(route === "admin" ? "FRESH APPLE PIE" : "SWEET AND SOUR", { exact: true }).first().waitFor();
        const type = await main.evaluate(async el => {
          await document.fonts.ready;
          const family = node => getComputedStyle(node).fontFamily.split(",")[0].replaceAll('"', "");
          const loaded = new Set([...document.fonts].filter(font => font.status === "loaded").map(font => font.family.replaceAll('"', "")));
          return [family(el), family(el.querySelector("h1"))].filter(name => loaded.has(name));
        });
        assert.deepEqual(type, ["Instrument Sans", "Alata"], "staff copy and heading use locally served Glass fonts");
        await capture();
        await main.getByRole("heading", { name: heading[route], level: 1 }).waitFor();
        await layout(page);
        if (route === "admin") {
          await adminTabs(x);
          await catalogue(x);
        } else await moderation(x);
      });
    }
    for (const scheme of ["light", "dark"]) it(route + " SSR before hydration " + scheme, async t => {
      const { main, capture, page } = await open(t, route, 390, scheme, { static: true });
      await capture("ssr");
      assert.equal(await main.locator('footer fieldset[data-bn="appearance"][hidden]').count(), 1);
      assert.equal(await main.getByRole("radio").count(), 0);
      assert.ok(await main.getByText(route === "admin" ? "FRESH APPLE PIE" : "SWEET AND SOUR", { exact: true }).first().isVisible());
      await layout(page);
    });
    it(route + " retains inert rows during a delayed first read", async t => {
      const { main, page, release } = await open(t, route, 390, "light", { pause: true });
      const admin = route === "admin";
      // Wait for the client controls so the static server frame cannot satisfy this check.
      await main.getByRole("searchbox").waitFor();
      const phrase = main.getByText(admin ? "FRESH APPLE PIE" : "GARDEN AFTER THE RAIN", { exact: true }).first();
      assert.ok(await phrase.isVisible(), "keep the populated rows in place");
      const action = main.locator(admin ? '[data-action="adm-edit"][data-id="102"]' : '[data-decision="rejected"][data-id="21"]');
      const marker = admin ? phrase : main.locator("#moderate-catalogue-title");
      const position = () => marker.evaluate(el => el.getBoundingClientRect().top + scrollY);
      const before = await position();
      if (admin) {
        const add = main.getByRole("button", { name: /add (?:a )?puzzle/i });
        if (await add.isEnabled()) {
          await add.tap();
          await main.getByRole("button", { name: "Cancel" }).tap();
        }
      } else {
        assert.ok(await main.locator('[data-bn-bind="moderate-catalogue"][inert][aria-busy="true"] summary').first().isVisible());
      }
      assert.ok(await action.evaluate(el => {
        el.focus();
        return el.closest('[aria-busy="true"][inert]') !== null && document.activeElement !== el;
      }), "a stale row action cannot take focus");
      const refreshed = page.waitForResponse(origin + primary[route]);
      release();
      await refreshed;
      await main.locator('[aria-busy="true"]').first().waitFor({ state: "detached" });
      assert.ok(Math.abs(await position() - before) < 1, "unchanged rows keep their position after refresh");
      await action.tap();
      if (admin) assert.equal(await main.locator('input[name="phrase"]').inputValue(), "FRESH APPLE PIE");
      else await page.getByRole("dialog", { name: /reject submission/i }).waitFor();
    });
    for (const scheme of ["light", "dark"]) it(route + " loading resolves to empty " + scheme, async t => {
      const { main, release, page, capture } = await open(t, route, 390, scheme, { state: "empty", pause: true });
      await main.getByRole("status").filter({ hasText: /loading/i }).first().waitFor();
      await capture("loading");
      release();
      await main.getByText(route === "admin" ? /no puzzles/i : /no approved phrases/i).first().waitFor();
      if (route === "moderate") await main.getByRole("status").filter({ hasText: /all caught up/i }).waitFor();
      assert.equal(await main.getByRole("status").filter({ hasText: /loading/i }).count(), 0);
      assert.equal(await main.locator('[data-action="adm-edit"], [data-action="mod-decide"]').count(), 0);
      await capture("empty");
      await layout(page);
    });
    for (const scheme of ["light", "dark"]) it(route + " request failure and retry " + scheme, async t => {
      const { main, page, site, activate, capture } = await open(t, route, 390, scheme, { state: "error" });
      const retry = main.getByRole("button", { name: /try again/i });
      await retry.waitFor();
      assert.ok(await main.getByRole("alert").first().isVisible());
      assert.equal(await page.getByText(/server had a problem/i).count(), 1, "announce the error once");
      assert.equal(await main.getByRole("status").filter({ hasText: /loading/i }).count(), 0);
      await capture("error");
      await layout(page);
      site.recover();
      await activate(retry);
      await main.getByText(route === "admin" ? "FRESH APPLE PIE" : "SWEET AND SOUR", { exact: true }).first().waitFor();
      assert.equal(site.requests.filter(path => path === primary[route]).length, 2);
      await retry.waitFor({ state: "hidden" });
    });
    it(route + " prevents duplicate decisions and moves focus to the next submission", async t => {
      const reject = route === "moderate";
      const posts = [];
      const held = Promise.withResolvers();
      // Only this page may issue this one request shape. Resolve it inside
      // the browser interceptor, with no D1, API server or request forwarding.
      const { main, page, capture } = await open(t, route, 390, reject ? "dark" : "light", {
        async decide(data, site) {
          posts.push(data);
          if (reject && posts.length === 1) return { status: 503, json: { error: "http-503" } };
          await held.promise;
          return site.reviewed(data);
        },
      });
      const dialog = page.getByRole("dialog", { name: /reject submission/i });
      const expected = { id: 21, status: reject ? "rejected" : "approved", reason: reject ? "Duplicate phrase" : "" };
      const button = reject ? dialog.getByRole("button", { name: /reject submission/i }) :
        main.getByRole("button", { name: /approve submission 21/i });
      if (reject) {
        await main.getByRole("button", { name: /reject submission 21/i }).press("Enter");
        const reason = dialog.getByRole("textbox");
        await reason.fill("  ");
        await button.click();
        assert.ok(await reason.evaluate(el => !el.validity.valid));
        assert.deepEqual(posts, []);
        await reason.fill("  Duplicate phrase  ");
        await button.click();
        await dialog.getByRole("alert").waitFor();
        assert.equal(await reason.inputValue(), "  Duplicate phrase  ");
        assert.deepEqual(posts, [expected]);
      } else {
        await main.getByRole("tab", { name: "Queue" }).press("Enter");
      }
      try {
        const submitted = page.waitForRequest(origin + "/api/moderate/decide");
        await button.dblclick();
        await submitted;
        assert.ok(await button.isDisabled());
        if (reject) {
          await page.keyboard.press("Escape");
          assert.ok(await dialog.isVisible(), "cannot dismiss a pending decision");
        }
      } finally {
        held.resolve();
      }
      const toast = page.getByText(reject ? /submission rejected/i : /submission approved/i);
      await toast.and(page.getByRole("status")).waitFor();
      await main.locator('button[data-decision="approved"][data-id="22"]:focus').waitFor();
      assert.equal(await main.getByRole("button", { name: /submission 21/i }).count(), 0);
      assert.deepEqual(posts, reject ? [expected, expected] : [expected], "one successful decision");
      await capture("reviewed");
      await layout(page);
    });
    for (const role of (route === "admin" ? [null, "user", "moderator"] : [null, "user"])) {
      it(route + " hides tools from " + (role ?? "signed out"), async t => {
        const { main, page, site } = await open(t, route, 390, "light", { role, gate: true });
        await main.locator('[data-bn-region="gate"]').waitFor();
        assert.equal(new URL(page.url()).pathname, "/" + route);
        assert.deepEqual(site.requests, []);
        assert.doesNotMatch(site.html, /FRESH APPLE PIE|SWEET AND SOUR|Duplicate phrase/);
        assert.equal(await main.locator("form, button, [role=tab], input, summary").count(), 0);
        if (!role) assert.equal(await main.getByRole("link", { name: /sign in/i }).getAttribute("href"), "/owner/login?next=%2F" + route);
        await layout(page);
      });
    }
  }
});
