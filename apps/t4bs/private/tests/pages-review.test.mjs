import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { capture, prepare, snapshot } from "./pages-review.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "pages-review-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(path, content) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return file;
  }
  const config = 'name = "t4bs"\npages_build_output_dir = "dist"\n';
  const manifest = readFileSync(new URL("../deploy.json", import.meta.url));
  write("apps/t4bs/private/wrangler.toml", config);
  write("apps/t4bs/private/deploy.json", manifest);
  const extracted = join(root, "dist/apps");
  const game = "dist/apps/t4bs-game/";
  for (const name of ["_worker.js/index.js", "_headers", "asset-manifest.json", "index.html",
    "bn-appearance.js", "bn-appearance.css"]) write(game + name, "fixture " + name);
  write(game + "_routes.json", JSON.stringify({ version: 1, include: ["/*"], exclude: [] }));
  write("dist/apps/tenant-site-worker/index.js", "excluded");
  const report = { status: "passed", counts: { "operator-browser.mjs": 54, "session-browser.mjs": 7 },
    ...snapshot(join(root, game)).receipt };
  write("dist/audit/t4bs-operator/compiled/check.json", JSON.stringify(report));
  const archive = write("archive.zip", "synthetic archive bytes");
  const expected = { commit: "d".repeat(40), run: "123-2", tree: report.tree, config: sha(config),
    manifest: sha(manifest), archive: sha(readFileSync(archive)) };
  const env = { GITHUB_SHA: expected.commit, GITHUB_REF: "refs/heads/main", GITHUB_RUN_ID: "123",
    GITHUB_RUN_ATTEMPT: "2", ARCHIVE_DIGEST: expected.archive, T4BS_REVIEW: JSON.stringify({
      scope: "game-only", staging_apps: [], production_apps: ["t4bs-game"],
    }) };
  const evidence = capture(root, env);
  const output = join(root, "inspection");
  return { root, expected, extracted, archive, evidence, output, write, game, env };
}

test("prepare copies the reviewed game and configuration once, without neighboring output or source", t => {
  const x = fixture(t);
  assert.deepEqual(prepare(x), { tree: x.expected.tree, files: 7 });
  assert.deepEqual(readdirSync(x.output).sort(), ["dist", "wrangler.toml"]);
  assert.equal(sha(readFileSync(join(x.output, "wrangler.toml"))), x.expected.config);
  assert.equal(snapshot(join(x.output, "dist")).receipt.tree, x.expected.tree);
  assert.throws(() => prepare(x), { code: "EEXIST" });
});

test("a co-selected Worker needs its independently verified serving module", t => {
  const x = fixture(t);
  x.evidence.plan = { scope: "reconcile", staging_apps: ["tenant-site-worker"],
    production_apps: ["tenant-site-worker", "t4bs-game"] };
  x.write("dist/apps/shared/index.js", "reviewed");
  assert.throws(() => prepare(x));
  x.expected.liveTenant = sha("other");
  assert.throws(() => prepare(x));
  x.expected.liveTenant = sha("reviewed");
  assert.throws(() => prepare(x), /compiled play/);
  x.evidence.report.tenant = x.expected.liveTenant;
  x.evidence.report.counts["t4bs-play-browser.mjs"] = 3;
  assert.throws(() => prepare(x), /incomplete compiled play/);
  x.evidence.report.counts["t4bs-play-browser.mjs"] = 4;
  x.write("dist/apps/shared/index.js", "different");
  assert.throws(() => prepare(x), /differs from production/);
  x.write("dist/apps/shared/index.js", "reviewed");
  assert.equal(prepare(x).tree, x.expected.tree);
});

test("a retained build remains pinned separately and requires live reconciliation", t => {
  const x = fixture(t);
  const plan = { scope: "reconcile", staging_apps: ["tenant-site-worker"],
    production_apps: ["tenant-site-worker", "t4bs-game"] };
  const env = { ...x.env, T4BS_REVIEW: JSON.stringify(plan), RETAINED_WORKER: "true" };
  const report = x.evidence.report;
  report.tenant = sha("excluded");
  const pins = { source: "d".repeat(40), run: "123", archive: sha("previous"), sha256: report.tenant };
  x.write("apps/t4bs/private/tests/worker-review.json", JSON.stringify(pins));
  const setCount = count => {
    report.counts["t4bs-play-browser.mjs"] = count;
    x.write("dist/audit/t4bs-operator/compiled/check.json", JSON.stringify(report));
  };
  setCount(4);
  assert.throws(() => capture(x.root, env), /cross-host/);
  setCount(5);
  assert.throws(() => capture(x.root, { ...env, T4BS_REVIEW: x.env.T4BS_REVIEW }), /selection/);
  x.evidence = capture(x.root, env);
  assert.deepEqual(x.evidence.retainedWorker, pins);
  x.write("dist/apps/shared/index.js", "excluded");
  assert.throws(() => prepare(x));
  x.expected.liveTenant = pins.sha256;
  x.evidence.retainedWorker.archive = sha("drift");
  assert.throws(() => prepare(x), /provenance/);
  x.evidence.retainedWorker = pins;
  assert.equal(prepare(x).tree, x.expected.tree);
});

test("co-selection binds the compiled play receipt to the archived Worker", t => {
  const x = fixture(t);
  const env = { ...x.env, T4BS_REVIEW: JSON.stringify({ scope: "reconcile",
    staging_apps: ["tenant-site-worker"], production_apps: ["tenant-site-worker", "t4bs-game"] }) };
  assert.throws(() => capture(x.root, env), /compiled play/);
  const report = x.evidence.report;
  report.tenant = sha("excluded");
  report.counts["t4bs-play-browser.mjs"] = 4;
  x.write("dist/audit/t4bs-operator/compiled/check.json", JSON.stringify(report));
  assert.equal(capture(x.root, env).report.tenant, report.tenant);
  x.write("dist/apps/tenant-site-worker/index.js", "changed");
  assert.throws(() => capture(x.root, env), /different tenant Worker/);
});

test("missing, partial, superseded or mixed-release evidence never prepares a directory", t => {
  const x = fixture(t);
  for (const field of Object.keys(x.expected)) {
    const expected = { ...x.expected, [field]: field === "run" ? "123-1" : "a".repeat(x.expected[field].length) };
    assert.throws(() => prepare({ ...x, expected }));
  }
  for (const change of [
    rec => rec.report.status = "incomplete",
    rec => rec.report.counts["session-browser.mjs"] = 6,
    rec => rec.report.counts["session-browser.mjs"] = 5,
    rec => rec.report.counts["session-browser.mjs"] = 4,
    rec => rec.report.counts["operator-browser.mjs"] = 53,
    rec => rec.report.counts["operator-browser.mjs"] = 52,
    rec => rec.report.counts["operator-browser.mjs"] = 45,
    rec => delete rec.report.digests["/_headers"],
    rec => rec.plan.scope = "reconcile",
    rec => rec.plan.staging_apps.push("tenant-site-worker"),
    rec => rec.plan.production_apps.push("tenant-site-worker"),
    rec => delete rec.plan,
  ]) {
    const evidence = structuredClone(x.evidence);
    change(evidence);
    assert.throws(() => prepare({ ...x, evidence }));
  }
  assert.throws(() => capture(x.root, { ...x.env, GITHUB_REF: "refs/pull/1/merge" }));
  assert.throws(() => capture(x.root, { ...x.env, ARCHIVE_DIGEST: "" }));
  assert.equal(existsSync(x.output), false);
});

test("reject changed archive, binding files, Worker, route or unexpected Pages input", t => {
  const x = fixture(t);
  for (const path of ["archive.zip", "apps/t4bs/private/deploy.json", "apps/t4bs/private/wrangler.toml",
    x.game + "_worker.js/index.js", x.game + "_routes.json", x.game + "bn-appearance.js"]) {
    const bytes = readFileSync(join(x.root, path));
    x.write(path, "different");
    assert.throws(() => prepare(x));
    x.write(path, bytes);
  }
  x.write(x.game + "extra.js", "extra");
  assert.throws(() => prepare(x), /different Pages tree/);
  assert.throws(() => capture(x.root, x.env), /different Pages tree/);
  x.write(x.game + "functions/index.js", "excluded");
  assert.throws(() => prepare(x), /unexpected Pages input/);
  assert.equal(existsSync(x.output), false);
});
