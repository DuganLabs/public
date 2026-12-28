import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderAlert, renderBadge, renderButton, renderCard, renderDialog, renderAccordion, renderTable, renderTabs, renderSpinner, renderSkeleton } from "../src/lib/bn-components.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(import.meta.url);

describe("BaseNative 3.x component helpers (t4bs-game)", () => {
  it("runs against @basenative/components 3.x", () => {
    const pkg = JSON.parse(readFileSync(join(dirname(require_.resolve("@basenative/components")), "../package.json"), "utf8"));
    assert.match(pkg.version, /^3\./, `expected 3.x, got ${pkg.version}`);
  });

  it("delegates alert ARIA role to 3.x alert view model", () => {
    assert.match(renderAlert("Boom", { variant: "error" }), /role="alert"/);
    assert.match(renderAlert("Heads up", { variant: "info" }), /role="status"/);
    // 2.3.0 gave warning alerts role=alert too; 3.x reports status for warning.
    assert.match(renderAlert("No page at /owner/login.", { variant: "warning" }), /role="alert"/);
    assert.match(renderAlert("Boom", { variant: "danger" }), /role="alert"/);
  });

  it("emits modal dialog, card, button, badge, accordion, table, tabs, spinner, skeleton hooks", () => {
    assert.match(renderButton("Play", { variant: "primary" }), /data-bn="button"[^>]*data-variant="primary"/);
    assert.match(renderButton("Done", { variant: "secondary" }), /data-variant="default" data-size="md"/);
    assert.match(renderButton("Reject", { variant: "destructive" }), /data-variant="destructive"/);
    assert.match(renderBadge("ok", { variant: "success" }), /data-bn="badge"[^>]*data-variant="success"/);
    assert.match(renderCard({ body: "<p>hi</p>" }), /data-bn="card"/);
    assert.match(renderDialog({ id: "d1", modal: true }), /aria-modal="true"[^>]*data-modal="true"/);
    assert.match(renderAccordion({ id: "a1", items: [{ title: "Cat", content: "Body" }] }), /name="a1"/);
    assert.match(renderTable({ columns: [{ key: "a", label: "A" }], rows: [], emptyMessage: "Empty" }), /data-bn="table-empty"/);
    assert.match(renderTabs({ id: "t1", tabs: [{ id: "one", label: "One" }] }), /data-bn="tabs"[^>]*data-variant="default"/);
    assert.match(renderSpinner({ size: "sm" }), /data-bn="spinner"/);
    assert.match(renderSkeleton({ count: 2 }), /data-bn="skeleton"/);
  });

  it("has zero retired --bn-* declarations in brand.t4bs.css and styles.css", () => {
    const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const file of ["../../../services/tenant-site/tenants/t4bs/brand/brand.t4bs.css", "src/styles.css"]) {
      const css = strip(readFileSync(join(root, file), "utf8"));
      assert.doesNotMatch(css, /--bn-[a-z0-9-]+/, `${file} still references retired --bn-* tokens`);
    }
  });
});
