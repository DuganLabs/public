/* t4bs/T6 — private brand shell (brief pendingbusiness/F4).

   Pins the acceptance criteria that can be checked without a browser:
   brand assets byte-identical to apps/t4bs/www/brand, icon links, a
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
const brand = join(game, "..", "www", "brand");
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
  ]) {
    it("public/" + served + " is byte-identical to apps/t4bs/www/brand/" + source, () => {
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
  it("favicon.svg is mono and follows prefers-color-scheme", () => {
    const svg = readFileSync(join(pub, "favicon.svg"), "utf8");
    assert.match(svg, /prefers-color-scheme:\s*dark/);
    assert.match(svg, /#000000/i);
    assert.match(svg, /#ffffff/i);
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
        assert.match(body.replace(/^<body[^>]*>\s*/, ""), /^<a class="skip" href="#main">Skip to main content<\/a>/);
        assert.equal((html.match(/<main\b[^>]*\bid="main"/g) || []).length, 1);
        assert.equal((html.match(/<main\b/g) || []).length, 1);
      });
    });
  }
  it("the skip link is hidden until focused, then fixed top-left", () => {
    const html = render(ROUTES.home);
    assert.match(html, /\.skip\{position:fixed;top:8px;left:8px;[^}]*transform:translateY\(-200%\)/);
    assert.match(html, /\.skip:focus\{transform:none/);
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
      "/apple-touch-icon.png", "/og-default.png", "/robots.txt", "/sitemap.xml"]) {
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
