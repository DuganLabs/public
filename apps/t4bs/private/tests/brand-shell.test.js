/* t4bs/T6 — private brand shell (brief pendingbusiness/F4).

   Pins the acceptance criteria that can be checked without a browser:
   brand assets byte-identical to services/tenant-site/tenants/t4bs/brand, icon links, a
   light/dark theme-color pair, the branded OG image, a skip link that
   targets a real <main id="main">, canonical / og:url on the private
   host, /login redirecting to /owner/login, and the static files
   bypassing SSR. tools/pm/verify-t6-t4bs-brand-shell.mjs runs the same
   facts from the repo root and adds the opt-in live GET check. */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { renderPage, PRIVATE_ORIGIN } from "../src/bn/server/render.js";
import { shouldRenderSsr, STATIC_FILES } from "../src/bn/route-table.js";
import { onRequest } from "../functions/_middleware.js";

const here = dirname(fileURLToPath(import.meta.url));
const game = join(here, "..");
const pub = join(game, "public");
const brand = join(game, "..", "..", "..", "services", "tenant-site", "tenants", "t4bs", "brand");
const ASSETS = { js: "/assets/bn-hydrate.js", css: ["/assets/app.css"] };

const ROUTES = {
  home: { route: "home", pathname: "/" },
  play: { route: "play", pathname: "/play" },
  submit: { route: "submit", pathname: "/submit" },
  moderate: { route: "moderate", pathname: "/moderate" },
  admin: { route: "admin", pathname: "/admin" },
  "not-found": { route: "not-found", pathname: "/nope" },
};
const render = (o) => renderPage({
  user: null, error: null, daily: null, play: null,
  submit: { existingCategories: [] },
  moderate: { pending: null, forbidden: false },
  admin: { elevated: null, currentHandle: null, forbidden: false },
  ...o,
}, ASSETS);

const pngSize = (p) => {
  const b = readFileSync(p);
  assert.equal(b.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", p + " is a PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

describe("brand assets (AC1, AC3)", () => {
  for (const [served, source] of [
    ["favicon.svg", "favicon.svg"], ["favicon.ico", "favicon.ico"],
    ["favicon-light.png", "favicon-light.png"], ["favicon-dark.png", "favicon-dark.png"],
    ["apple-touch-icon.png", "apple-touch-icon.png"], ["og-default.png", "og-home.png"],
    ["brand/brand.t4bs.css", "brand.t4bs.css"],
  ]) {
    it("public/" + served + " is byte-identical to services/tenant-site/tenants/t4bs/brand/" + source, () => {
      assert.ok(existsSync(join(pub, served)), served + " exists");
      assert.equal(Buffer.compare(readFileSync(join(pub, served)), readFileSync(join(brand, source))), 0);
    });
  }
  it("apple-touch icon is 180x180 and the OG card is 1200x630", () => {
    assert.deepEqual(pngSize(join(pub, "apple-touch-icon.png")), [180, 180]);
    assert.deepEqual(pngSize(join(pub, "og-default.png")), [1200, 630]);
  });
  it("favicon.ico carries the ICO signature", () => {
    assert.equal(readFileSync(join(pub, "favicon.ico")).subarray(0, 4).toString("hex"), "00000100");
  });
  it("favicon.svg uses the branded tile and contrasting ink in both modes", () => {
    const svg = readFileSync(join(pub, "favicon.svg"), "utf8");
    assert.match(svg, /<rect [^>]*fill="#c4168a"/i);
    assert.match(svg, /<g [^>]*color="#ffffff"/i);
    assert.doesNotMatch(svg, /prefers-color-scheme/);
  });
});

describe("rendered shell on every route", () => {
  for (const [name, ctx] of Object.entries(ROUTES)) {
    describe(name, () => {
      const html = render(ctx);
      it("links the favicon set and the 180px apple-touch icon", () => {
        assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"/);
        assert.match(html, /href="\/favicon-light\.png"[^>]*prefers-color-scheme: light/);
        assert.match(html, /href="\/favicon-dark\.png"[^>]*prefers-color-scheme: dark/);
        assert.match(html, /<link rel="icon" href="\/favicon\.ico"/);
        assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="\/apple-touch-icon\.png"/);
      });
      it("declares a theme-color for light and dark", () => {
        assert.match(html, /<meta name="theme-color" content="#[0-9A-Fa-f]{6}" media="\(prefers-color-scheme: dark\)"/);
        assert.match(html, /<meta name="theme-color" content="#[0-9A-Fa-f]{6}" media="\(prefers-color-scheme: light\)"/);
      });
      it("canonical, og:url and the social image are on the private host", () => {
        const want = PRIVATE_ORIGIN + ctx.pathname;
        assert.ok(html.includes('rel="canonical" href="' + want + '"'), "canonical " + want);
        assert.ok(html.includes('property="og:url" content="' + want + '"'), "og:url " + want);
        assert.ok(html.includes('property="og:image" content="' + PRIVATE_ORIGIN + '/og-default.png"'));
        assert.ok(html.includes('name="twitter:image" content="' + PRIVATE_ORIGIN + '/og-default.png"'));
        assert.ok(!/https:\/\/t4bs\.com/.test(html), "no apex t4bs.com URL in the shell");
      });
      it("opens with a skip link whose target is the one <main id=\"main\">", () => {
        const body = html.slice(html.indexOf("<body "));
        assert.match(body.replace(/^<body[^>]*>\s*/, ""), /^<a class="skip" href="#main" tabindex="0">Skip to main content<\/a>/);
        assert.equal((html.match(/<main\b[^>]*\bid="main"/g) || []).length, 1);
        assert.equal((html.match(/<main\b/g) || []).length, 1);
      });
    });
  }
  it("the skip link is hidden until focused, then fixed top-left", () => {
    const styles = readFileSync(join(game, "src/styles.css"), "utf8");
    assert.match(styles, /a\.skip\s*\{[^}]*position:\s*fixed;[^}]*top:\s*8px;[^}]*left:\s*8px;[^}]*transform:\s*translateY\(-200%\)/);
    assert.match(styles, /a\.skip:focus\s*\{[^}]*transform:\s*none/);
  });
});

describe("client views keep the skip-link target", () => {
  for (const f of ["src/views/home.js", "src/views/play.js", "src/views/submit.js", "src/views/moderate.js",
    "src/views/admin.js", "src/main.js", "src/bn/client/hydrate.js"]) {
    it(f + ' mounts <main id="main">', () => {
      const src = readFileSync(join(game, f), "utf8");
      const mains = src.match(/h\("main",\s*\{[^}]*/g) || [];
      assert.ok(mains.length > 0);
      for (const m of mains) assert.match(m, /id:\s*"main"/);
    });
  }
});

describe("static brand files and /login", () => {
  it("bypass SSR so Pages serves them", () => {
    for (const p of ["/favicon.svg", "/favicon.ico", "/favicon-light.png", "/favicon-dark.png",
      "/apple-touch-icon.png", "/og-default.png", "/robots.txt", "/sitemap.xml",
      "/share.css", "/brand/brand.t4bs.css"]) {
      assert.ok(STATIC_FILES.has(p), p);
      assert.equal(shouldRenderSsr(p, new URLSearchParams()), false, p);
    }
  });
  it("robots.txt and sitemap.xml name the private host", () => {
    for (const f of ["robots.txt", "sitemap.xml"]) {
      const t = readFileSync(join(pub, f), "utf8");
      assert.match(t, /https:\/\/private\.t4bs\.com\//);
      assert.ok(!/https:\/\/t4bs\.com/.test(t), f + " has no apex URL");
    }
  });
  it("/login moves to /owner/login (301, t4bs/T7), GET and HEAD", async () => {
    for (const method of ["GET", "HEAD"]) {
      const res = await onRequest({
        request: new Request("https://private.t4bs.com/login", { method }),
        env: {}, next: async () => new Response("next", { status: 404 }),
      });
      assert.equal(res.status, 301);
      assert.equal(res.headers.get("location"), "/owner/login?next=%2F");
    }
  });
  it("/login does not intercept POST", async () => {
    const res = await onRequest({
      request: new Request("https://private.t4bs.com/login", { method: "POST" }),
      env: {}, next: async () => new Response("next", { status: 404 }),
    });
    assert.notEqual(res.status, 301);
  });
});

import { deriveTheme, themeColors } from "../../../../libs/basenative/src/brand.js";
import { onRequestGet as shareOnRequestGet } from "../functions/s/[id].js";

const t4bsBrand = JSON.parse(readFileSync(join(game, "..", "..", "..", "services", "tenant-site", "tenants", "t4bs", "content.json"), "utf8")).brand;
const DERIVED_THEME_COLORS = themeColors(deriveTheme(t4bsBrand.primary));

describe("t4bs/T186518 derived theme-color, color-scheme, and tokenised shell (brief F4)", () => {
  const expectThemeAndScheme = (html, label) => {
    const darkMatches = html.match(/<meta\s+name="theme-color"[^>]*media="\(prefers-color-scheme:\s*dark\)"[^>]*>/gi) || [];
    const lightMatches = html.match(/<meta\s+name="theme-color"[^>]*media="\(prefers-color-scheme:\s*light\)"[^>]*>/gi) || [];
    assert.equal(darkMatches.length, 1, label + ": exactly one dark theme-color");
    assert.equal(lightMatches.length, 1, label + ": exactly one light theme-color");
    assert.match(darkMatches[0], new RegExp('content="' + DERIVED_THEME_COLORS.dark + '"', "i"), label + ": dark theme-color matches derived " + DERIVED_THEME_COLORS.dark);
    assert.match(lightMatches[0], new RegExp('content="' + DERIVED_THEME_COLORS.light + '"', "i"), label + ": light theme-color matches derived " + DERIVED_THEME_COLORS.light);
    assert.ok(!/name="theme-color"[^>]*content="#(?:0C0B09|2f1629)"/i.test(html), label + ": no legacy #0C0B09 or stale #2f1629 theme-color");
    assert.match(html, /<meta\s+name="color-scheme"\s+content="light dark"\s*\/?>/i, label + ": color-scheme is light dark");
  };

  it("derived themeColors for t4bs brand.primary equals #c4168a (light) / #2f1628 (dark)", () => {
    assert.equal(DERIVED_THEME_COLORS.light.toLowerCase(), "#c4168a");
    assert.equal(DERIVED_THEME_COLORS.dark.toLowerCase(), "#2f1628");
  });

  for (const [name, ctx] of Object.entries(ROUTES)) {
    it("SSR route " + name + " serves derived theme-color pair and color-scheme: light dark", () => {
      expectThemeAndScheme(render(ctx), "SSR " + name);
    });
  }

  it("index.html (?legacy=1) serves derived theme-color pair and color-scheme: light dark", () => {
    expectThemeAndScheme(readFileSync(join(game, "index.html"), "utf8"), "index.html");
  });

  it("/s/:id found and not-found templates serve derived theme-color pair and color-scheme: light dark", async () => {
    const fakeCard = { id: "abc123", category: "Test", score: 42, won: 1 };
    const foundRes = await shareOnRequestGet({
      request: new Request("https://private.t4bs.com/s/abc123"),
      env: { PUBLIC_ORIGIN: "https://private.t4bs.com", DB: { prepare: () => ({ bind: () => ({ first: async () => fakeCard }) }) } },
      params: { id: "abc123" },
    });
    assert.equal(foundRes.status, 200);
    expectThemeAndScheme(await foundRes.text(), "/s/:id found");

    const notFoundRes = await shareOnRequestGet({
      request: new Request("https://private.t4bs.com/s/missing1"),
      env: { PUBLIC_ORIGIN: "https://private.t4bs.com", DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) } },
      params: { id: "missing1" },
    });
    assert.equal(notFoundRes.status, 404);
    expectThemeAndScheme(await notFoundRes.text(), "/s/:id not-found");
  });

  it("src/styles.css has zero raw colour literals outside comments and never uses --color-text-subtle", () => {
    const css = readFileSync(join(game, "src/styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const raw = css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g) || [];
    assert.deepEqual(raw, [], "raw colour literals remain in src/styles.css");
    assert.ok(!/--color-text-subtle\b/.test(css), "--color-text-subtle must not be used for normal text");
  });

  it("every var(--*) in shell CSS and inline style blocks is defined", () => {
    const brandCss = readFileSync(join(brand, "brand.t4bs.css"), "utf8");
    const styles = readFileSync(join(game, "src/styles.css"), "utf8");
    const defs = new Set();
    const tokens = readFileSync(fileURLToPath(import.meta.resolve("@basenative/components/tokens.css")), "utf8");
    for (const m of [brandCss, styles, tokens].join("\n").matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) defs.add(m[1]);
    // Upstream @basenative/components tokens referenced by styles.css (none should be undefined)
    for (const tok of ["--color-surface", "--color-surface-raised", "--color-border", "--color-text-on-primary"]) defs.add(tok);
    const missing = [];
    for (const m of styles.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
      if (!defs.has(m[1])) missing.push(m[1]);
    }
    assert.deepEqual(missing, [], "undefined var() references in src/styles.css");

    // E16 contract: zero <style data-bn-critical> inline blocks in index.html or layout.js
    const indexHtml = readFileSync(join(game, "index.html"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
    const layoutSrc = readFileSync(join(game, "src/bn/views/layout.js"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
    assert.doesNotMatch(indexHtml, /<style\b/i, "index.html must carry zero inline <style> blocks");
    assert.doesNotMatch(layoutSrc, /<style\b/i, "layout.js must carry zero inline <style> blocks");

    const shareCss = readFileSync(join(pub, "share.css"), "utf8");
    const shareMissing = [];
    for (const m of shareCss.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
      if (!defs.has(m[1])) shareMissing.push(m[1]);
    }
    assert.deepEqual(shareMissing, [], "public/share.css has undefined var() references");
    const shareRaw = shareCss.replace(/\/\*[\s\S]*?\*\//g, "").match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g) || [];
    assert.deepEqual(shareRaw, [], "raw colour literals remain in public/share.css");
    const shareRouteSrc = readFileSync(join(game, "functions/s/[id].js"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(
      shareRouteSrc,
      /<style\b/i,
      "functions/s/[id].js must emit zero inline <style> blocks",
    );
  });

  it("defines BaseNative :root light defaults and @media (prefers-color-scheme: dark) in brand.t4bs.css", () => {
    const brandCss = readFileSync(join(brand, "brand.t4bs.css"), "utf8");
    const styles = readFileSync(join(game, "src/styles.css"), "utf8");
    assert.match(brandCss, /:root\s*\{/);
    assert.equal((brandCss.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/g) || []).length, 1);
    assert.ok(!/:root\[data-theme=/i.test(styles), "styles.css must not define custom :root[data-theme] overrides (brand.t4bs.css owns theme switching)");
    assert.ok(/:root\[data-theme="dark"\]/i.test(brandCss), "brand.t4bs.css defines explicit :root[data-theme=\"dark\"] override");
  });

  it("light and dark brand.t4bs.css token pairs clear WCAG 2.2 AA contrast", () => {
    const srgb = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const lum = (hex) => {
      const n = hex.replace("#", "");
      return 0.2126 * srgb(parseInt(n.slice(0, 2), 16)) + 0.7152 * srgb(parseInt(n.slice(2, 4), 16)) + 0.0722 * srgb(parseInt(n.slice(4, 6), 16));
    };
    const cr = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const parse = (block) => Object.fromEntries([...block.matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]));
    const brandCss = readFileSync(join(brand, "brand.t4bs.css"), "utf8");
    const lightBlock = brandCss.match(/:root\s*\{([\s\S]*?)\n\}/)[1];
    const darkBlock = brandCss.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root(?::not\(\[data-theme="light"\]\))?\s*\{([\s\S]*?)\n\s*\}\s*\n\}/)[1];
    const light = parse(lightBlock);
    const dark = { ...light, ...parse(darkBlock) };
    const pairs = [
      ["text on background", "--color-text-label", "--color-background", 4.5],
      ["text on grouped-2 card", "--color-text-label", "--color-background-grouped-2", 4.5],
      ["label-2 on background", "--color-text-label-2", "--color-background", 4.5],
      ["label-2 on grouped-2 card", "--color-text-label-2", "--color-background-grouped-2", 4.5],
      ["label-3 on background", "--color-text-label-3", "--color-background", 4.5],
      ["tint on background", "--color-tint", "--color-background", 4.5],
      ["on-tint on tint", "--color-text-on-tint", "--color-tint", 4.5],
      ["danger-strong on background", "--color-danger-strong", "--color-background", 4.5],
      ["danger-strong on grouped-2 card", "--color-danger-strong", "--color-background-grouped-2", 4.5],
      ["success-strong on background", "--color-success-strong", "--color-background", 4.5],
      ["warning-strong on background", "--color-warning-strong", "--color-background", 4.5],
      ["border-separator-opaque on background", "--color-border-separator-opaque", "--color-background", 3.0],
      ["focus-ring on background", "--color-focus-ring", "--color-background", 3.0],
      ["focus-ring on grouped-2 card", "--color-focus-ring", "--color-background-grouped-2", 3.0],
    ];
    for (const [label, fg, bg, min] of pairs) {
      assert.ok(cr(light[fg], light[bg]) >= min, "light " + label + " (" + cr(light[fg], light[bg]).toFixed(2) + ") below " + min);
      assert.ok(cr(dark[fg], dark[bg]) >= min, "dark " + label + " (" + cr(dark[fg], dark[bg]).toFixed(2) + ") below " + min);
    }
  });
});
