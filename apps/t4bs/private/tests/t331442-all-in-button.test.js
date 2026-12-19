/* t4bs/T331442 — ALL IN button: border >=3:1, 44px hit target, 14px label.

   Static checks over src/styles.css and src/theme.css (no browser):
   - the button border comes from the button-only token --t4bs-allin-border,
     which is >= 3:1 (composited) on the keyboard card and the page surface
     in dark and in light;
   - the shared --t4bs-danger-border-strong keeps its old values, so the
     all-in keyboard card and cbar borders are unchanged;
   - min-height 44px, font-size 14px, pill radius kept, disabled opacity .4;
   - no raw colour literal in any button[data-bn-action="all-in"] rule;
   - label >= 4.5:1 in default, hover and [data-on]; focus outline >= 3:1.
   Rendered sizes and computed colours are checked in headless Chromium QA. */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const STYLES = readFileSync(join(here, "..", "src", "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const THEME = readFileSync(join(here, "..", "src", "theme.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function block(css, selector) {
  const i = css.indexOf(selector + " {");
  assert.notEqual(i, -1, "missing block " + selector);
  const start = css.indexOf("{", i);
  let depth = 0;
  for (let j = start; j < css.length; j++) {
    if (css[j] === "{") depth++;
    if (css[j] === "}") { depth--; if (depth === 0) return css.slice(start + 1, j); }
  }
  throw new Error("unterminated " + selector);
}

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
  let m = str.match(/^#([0-9a-f]{6})$/i);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]; }
  m = str.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  throw new Error("unparsed colour " + str);
}
const over = (fg, bg) => fg.slice(0, 3).map((c, i) => c * fg[3] + bg[i] * (1 - fg[3])).concat([1]);
function lum([r, g, b]) {
  const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const DARK = block(THEME, ":root");
const LIGHT = block(THEME, ':root[data-theme="light"]');
const BTN = 'main[data-bn-view] button[data-bn-action="all-in"]';
const btnRules = rules(STYLES, 'button[data-bn-action="all-in"]');
const base = btnRules.find((r) => r.sel === BTN);
assert.ok(base, "base ALL IN rule");
const decl = (body, prop) => {
  const m = body.match(new RegExp("(?:^|;)\\s*" + prop + "\\s*:\\s*([^;]+)"));
  return m ? m[1].trim() : null;
};

const SCHEMES = [
  { name: "dark", t: DARK, shared: "rgba(255, 77, 77, 0.5)" },
  { name: "light", t: LIGHT, shared: "rgba(184, 29, 29, 0.55)" },
];

describe("t4bs/T331442 ALL IN button", () => {
  it("uses a button-only border token, with no raw colour in any ALL IN rule", () => {
    assert.match(decl(base.body, "border"), /var\(--t4bs-allin-border\)/);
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
    assert.equal(decl(dis.body, "cursor"), "default");
  });

  it("is at least 44px tall with a 14px label", () => {
    assert.equal(decl(base.body, "min-height"), "44px");
    assert.equal(decl(base.body, "font-size"), "14px");
  });

  it("leaves the shared --t4bs-danger-border-strong and its users unchanged", () => {
    for (const s of SCHEMES) assert.equal(token(s.t, "--t4bs-danger-border-strong").replace(/\s+/g, " "), s.shared);
    const users = rules(STYLES, "--t4bs-danger-border-strong", "body").map((r) => r.sel).sort();
    assert.deepEqual(users, [
      'main[data-bn-view] [data-bn-region="play-cbar"][data-allin]',
      'main[data-bn-view] section[data-bn-region="keyboard"][data-allin]',
    ]);
    assert.deepEqual(rules(STYLES, "--t4bs-allin-border", "body").map((r) => r.sel), [BTN]);
  });

  for (const s of SCHEMES) {
    const T = (n) => parseColor(token(s.t, n));
    const card = T("--t4bs-surface-card");
    const page = T("--color-surface");

    it(s.name + ": border >= 3:1 on the keyboard card and the page surface", () => {
      const border = over(T("--t4bs-allin-border"), card);
      const onCard = contrast(border, card);
      const onPage = contrast(over(T("--t4bs-allin-border"), page), page);
      assert.ok(onCard >= 3, "card " + onCard.toFixed(2));
      assert.ok(onPage >= 3, "page " + onPage.toFixed(2));
    });

    it(s.name + ": label >= 4.5:1 in default, hover and [data-on]", () => {
      const label = T("--color-text-error");
      const def = contrast(label, card);
      const hoverBg = over(T("--t4bs-danger-bg-hover"), card);
      const hov = contrast(label, hoverBg);
      const on = contrast(T("--t4bs-danger-on"), T("--t4bs-danger-bright"));
      assert.ok(def >= 4.5, "default " + def.toFixed(2));
      assert.ok(hov >= 4.5, "hover " + hov.toFixed(2));
      assert.ok(on >= 4.5, "on " + on.toFixed(2));
    });

    it(s.name + ": :focus-visible outline >= 3:1 on the keyboard card", () => {
      assert.match(STYLES, /:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--t4bs-focus-outline\)/);
      const c = contrast(T("--t4bs-focus-outline"), card);
      assert.ok(c >= 3, "focus " + c.toFixed(2));
    });
  }
});
