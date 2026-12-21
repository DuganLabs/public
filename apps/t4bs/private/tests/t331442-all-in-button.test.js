/* t4bs/T331442 — ALL IN button: border >=3:1, 44px hit target, 14px label.

   Static checks over src/styles.css and apps/t4bs/www/brand/brand.t4bs.css (no browser):
   - the button border and label use --color-danger-strong (>= 3:1 border and
     >= 4.5:1 label on the keyboard card and page surface in light and dark);
   - min-height 44px, font-size 14px, pill radius kept, disabled opacity .4;
   - no raw colour literal in any button[data-bn-action="all-in"] rule;
   - :focus-visible outline uses --color-focus-ring (>= 3:1).
   Rendered sizes and computed colours are checked in headless Chromium QA. */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const STYLES = readFileSync(join(here, "..", "src", "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const BRAND = readFileSync(join(here, "..", "..", "..", "..", "services", "tenant-site", "tenants", "t4bs", "brand", "brand.t4bs.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function token(css, name) {
  const m = css.match(new RegExp(name.replace(/-/g, "\\-") + "\\s*:\\s*([^;]+);"));
  assert.ok(m, "missing token " + name);
  return m[1].trim();
}

function rules(css, needle, where = "sel") {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const hit = where === "sel" ? m[1].includes(needle) : m[2].includes(needle);
    if (hit) out.push({ sel: m[1].trim().replace(/\s+/g, " "), body: m[2] });
  }
  return out;
}

function parseColor(str) {
  str = str.trim();
  const m = str.match(/^#([0-9a-f]{6})$/i);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]; }
  throw new Error("unparsed colour " + str);
}
const over = (fg, bg, alpha = fg[3]) => fg.slice(0, 3).map((c, i) => c * alpha + bg[i] * (1 - alpha)).concat([1]);
function lum([r, g, b]) {
  const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const LIGHT = BRAND.match(/:root\s*\{([\s\S]*?)\n\}/)[1];
const DARK = BRAND.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root(?::not\(\[data-theme="light"\]\))?\s*\{([\s\S]*?)\n\s*\}\s*\n\}/)[1];
const BTN = 'main[data-bn-view] button[data-bn-action="all-in"]';
const btnRules = rules(STYLES, 'button[data-bn-action="all-in"]');
const base = btnRules.find((r) => r.sel === BTN);
assert.ok(base, "base ALL IN rule");
const decl = (body, prop) => {
  const m = body.match(new RegExp("(?:^|;)\\s*" + prop + "\\s*:\\s*([^;]+)"));
  return m ? m[1].trim() : null;
};

const SCHEMES = [
  { name: "light", t: LIGHT },
  { name: "dark", t: DARK },
];

describe("t4bs/T331442 ALL IN button", () => {
  it("uses --color-danger-strong for border and label, with no raw colour in any ALL IN rule", () => {
    assert.match(decl(base.body, "border"), /var\(--color-danger-strong\)/);
    assert.match(decl(base.body, "color"), /var\(--color-danger-strong\)/);
    assert.ok(btnRules.length >= 4);
    for (const r of btnRules) {
      assert.doesNotMatch(r.body, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, r.sel);
    }
  });

  it("keeps the pill radius and disabled opacity .4 (with cursor cue)", () => {
    assert.equal(decl(base.body, "border-radius"), "100px");
    const dis = btnRules.find((r) => r.sel.endsWith(":disabled"));
    assert.ok(dis);
    assert.equal(decl(dis.body, "opacity"), ".4");
    assert.equal(decl(base.body, "cursor"), "pointer");
    assert.equal(decl(dis.body, "cursor"), "default");
  });

  it("is at least 44px tall with a 14px label", () => {
    assert.equal(decl(base.body, "min-height"), "44px");
    assert.equal(decl(base.body, "font-size"), "14px");
  });

  for (const s of SCHEMES) {
    const T = (n) => parseColor(token(s.t, n));
    const card = T("--color-background-grouped-2");
    const page = T("--color-background");
    const danger = T("--color-danger-strong");

    it(s.name + ": border >= 3:1 on the keyboard card and the page surface", () => {
      const onCard = contrast(danger, card);
      const onPage = contrast(danger, page);
      assert.ok(onCard >= 3, "card " + onCard.toFixed(2));
      assert.ok(onPage >= 3, "page " + onPage.toFixed(2));
    });

    it(s.name + ": label >= 4.5:1 in default, hover and [data-on]", () => {
      const def = contrast(danger, card);
      const hoverBg = over(danger, card, 0.14);
      const hov = contrast(danger, hoverBg);
      const on = contrast(page, danger);
      assert.ok(def >= 4.5, "default " + def.toFixed(2));
      assert.ok(hov >= 4.5, "hover " + hov.toFixed(2));
      assert.ok(on >= 4.5, "on " + on.toFixed(2));
    });

    it(s.name + ": :focus-visible outline >= 3:1 on the keyboard card", () => {
      assert.match(STYLES, /:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-focus-ring\)/);
      const c = contrast(T("--color-focus-ring"), card);
      assert.ok(c >= 3, "focus " + c.toFixed(2));
    });
  }
});
