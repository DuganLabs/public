// Offline inspection only. Never import a downloaded Worker or run a deploy.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const sha = data => createHash("sha256").update(data).digest("hex");
export const entry = "/_worker.js/index.js";
export function snapshot(dir) {
  const files = new Map();
  function visit(path, key) {
    const info = lstatSync(path);
    assert.ok(!info.isSymbolicLink(), "Pages review does not follow links");
    if (info.isFile()) {
      assert.ok(info.size > 0 && key.length, "missing or empty Pages file");
      files.set(key, readFileSync(path));
      return;
    }
    assert.ok(info.isDirectory());
    for (const name of readdirSync(path).sort()) {
      assert.ok(!name.includes("\\") && !name.startsWith(".") && name.toLowerCase() !== "functions", "unexpected Pages input");
      visit(join(path, name), key + "/" + name);
    }
  }
  visit(dir, "");
  for (const key of [entry, "/_headers", "/asset-manifest.json", "/_routes.json", "/index.html"]) {
    assert.ok(files.has(key), "missing " + key);
  }
  const routing = JSON.parse(files.get("/_routes.json"));
  assert.equal(routing.version, 1);
  assert.deepEqual(routing.include, ["/*"]);
  assert.deepEqual(routing.exclude, []);
  const digests = Object.fromEntries([...files].map(([key, bytes]) => [key, sha(bytes)]));
  const tree = sha(JSON.stringify(digests));
  return { files, receipt: { tree, digests } };
}

const game = "t4bs-game";
const directory = "apps/t4bs/private";
const digest = /^[0-9a-f]{64}$/;
const load = path => JSON.parse(readFileSync(path));

function checkReport(report, receipt) {
  assert.equal(report.status, "passed");
  for (const [suite, minimum] of [["operator-browser.mjs", 54], ["session-browser.mjs", 7]]) {
    assert.ok(Number.isSafeInteger(report.counts[suite]) && report.counts[suite] >= minimum, suite);
  }
  assert.equal(report.tree, receipt.tree, "different Pages tree");
  assert.deepEqual(report.digests, receipt.digests, "different Pages inventory");
}

function checkPair(report, tenant) {
  assert.match(tenant, digest);
  assert.equal(report.tenant, tenant, "compiled play used a different tenant Worker");
  const count = report.counts["t4bs-play-browser.mjs"];
  assert.ok(Number.isSafeInteger(count) && count >= 4, "incomplete compiled play coverage");
}

function checkRetained(root, plan, report) {
  const pins = load(join(root, directory, "tests/worker-review.json"));
  assert.deepEqual(plan, { staging_apps: ["tenant-site-worker"],
    production_apps: ["tenant-site-worker", game], scope: "reconcile" }, "unexpected retained Worker selection");
  assert.match(pins.source, /^[a-f0-9]{40}$/);
  assert.match(pins.run, /^[1-9]\d*$/);
  assert.match(pins.archive, digest);
  checkPair(report, pins.sha256);
  assert.ok(report.counts["t4bs-play-browser.mjs"] >= 5, "missing cross-host play coverage");
  return pins;
}

// No credentials or generated Worker imports. Keep this file OUTSIDE dist/apps.
export function capture(root, env) {
  const report = load(join(root, "dist/audit/t4bs-operator/compiled/check.json"));
  const { receipt } = snapshot(join(root, "dist/apps", game));
  checkReport(report, receipt);
  const plan = JSON.parse(env.T4BS_REVIEW);
  if (report.tenant !== undefined || plan.production_apps.includes("tenant-site-worker")) {
    checkPair(report, sha(readFileSync(join(root, "dist/apps/tenant-site-worker/index.js"))));
  }
  const archive = env.ARCHIVE_DIGEST.replace(/^sha256:/, "");
  assert.match(archive, digest);
  assert.match(env.GITHUB_SHA, /^[0-9a-f]{40}$/);
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  const run = env.GITHUB_RUN_ID + "-" + env.GITHUB_RUN_ATTEMPT;
  assert.match(run, /^[1-9]\d*-[1-9]\d*$/);
  return {
    commit: env.GITHUB_SHA, run, archive, plan,
    ...(env.RETAINED_WORKER === "true" ? { retainedWorker: checkRetained(root, plan, report) } : {}),
    config: sha(readFileSync(join(root, directory, "wrangler.toml"))),
    manifest: sha(readFileSync(join(root, directory, "deploy.json"))),
    report,
  };
}

// Match an independently reviewed record to the original archive AND the
// extracted files. The only output is a fresh directory for local inspection.
// A passing comparison cannot establish remote state or grant permission.
export function prepare({ root, evidence, expected, archive, extracted, output }) {
  for (const key of ["archive", "config", "manifest", "tree"]) assert.match(expected[key], digest, key);
  assert.match(expected.commit, /^[a-f0-9]{40}$/);
  assert.match(expected.run, /^[1-9]\d*-[1-9]\d*$/);
  for (const key of ["commit", "run", "archive", "config", "manifest"]) {
    assert.equal(evidence[key], expected[key], "different " + key);
  }
  if (Object.hasOwn(evidence, "retainedWorker")) {
    assert.deepEqual(evidence.retainedWorker, checkRetained(root, evidence.plan, evidence.report),
      "retained Worker provenance changed");
  }
  if (evidence.plan.scope === "reconcile" && expected.liveTenant) {
    // The shared Worker must already serve the exact co-selected module.
    // Neither a missing stage nor a forced or broader selection is accepted.
    assert.deepEqual(evidence.plan, { staging_apps: ["tenant-site-worker"],
      production_apps: ["tenant-site-worker", game], scope: "reconcile" });
    checkPair(evidence.report, expected.liveTenant);
    assert.equal(sha(readFileSync(join(extracted, "shared/index.js"))), expected.liveTenant,
      "co-selected tenant module differs from production");
  } else {
    assert.deepEqual(evidence.plan, { staging_apps: [], production_apps: [game], scope: "game-only" },
      "unresolved deployment selection");
  }
  assert.equal(sha(readFileSync(archive)), expected.archive, "archive changed");
  const config = readFileSync(join(root, directory, "wrangler.toml"));
  const manifest = readFileSync(join(root, directory, "deploy.json"));
  assert.equal(sha(config), expected.config, "game configuration changed");
  assert.equal(sha(manifest), expected.manifest, "deployment configuration changed");
  const target = JSON.parse(manifest);
  assert.equal(target.kind, "pages");
  assert.equal(target.config, directory + "/wrangler.toml");
  assert.equal(target.artifact, "dist/apps/" + game);
  assert.equal(target.pagesProject.production, "t4bs");
  assert.ok(target.stages.staging.blocked && !target.stages.production.blocked);
  assert.equal(target.stages.production.url, "https://private.t4bs.com");
  assert.match(config.toString(), /^pages_build_output_dir\s*=\s*"dist"\s*$/m);
  assert.match(config.toString(), /^name\s*=\s*"t4bs"\s*$/m);
  const { files, receipt } = snapshot(join(extracted, game));
  checkReport(evidence.report, receipt);
  assert.equal(receipt.tree, expected.tree, "independent review mismatch");
  assert.ok(files.has("/bn-appearance.css") && files.has("/bn-appearance.js"), "missing theme controls");
  mkdirSync(output); // refuse to overwrite or merge with prior files
  const dist = join(output, "dist");
  for (const [name, bytes] of files) {
    const path = join(dist, name.slice(1));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes, { flag: "wx" });
  }
  writeFileSync(join(output, "wrangler.toml"), config, { flag: "wx" });
  assert.deepEqual(readdirSync(output).sort(), ["dist", "wrangler.toml"]);
  assert.deepEqual(snapshot(dist).receipt, receipt);
  return { tree: receipt.tree, files: files.size };
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  const root = resolve(".");
  if (command === "capture" && !args.length) {
    const record = capture(root, process.env);
    writeFileSync("dist/audit/t4bs-operator/compiled/review.json", JSON.stringify(record, null, 2) + "\n");
  } else {
    assert.ok(command === "prepare" && args.length === 5,
      "prepare <review.json> <independent.json> <archive.zip> <extracted> <fresh-output>");
    const [record, pins, archive, extracted, output] = args;
    console.log("Local comparison only. No release authorized.", prepare({
      root, evidence: load(record), expected: load(pins), archive, extracted, output,
    }));
  }
}
