/* Local review of a trusted, prebuilt T4BS Pages directory. Running this file
   without flags only inventories bytes. --check runs the offline suites on
   the existing build and checks the digest again. Neither step deploys. */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { glassFonts } from "../../../../libs/basenative/src/liquid-glass.js";
import { entry, snapshot as inspectPages } from "./pages-review.mjs";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { harden } from "../functions/_shared/security.js";
import { loadAssets } from "../src/bn/server/manifest.js";
import { PRIVATE_ORIGIN as origin } from "../src/bn/server/render.js";

const directory = resolve(process.env.T4BS_REVIEW_DIR || "dist/apps/t4bs-game");
const appearance = new Map([["/bn-appearance.js", "text/javascript"], ["/bn-appearance.css", "text/css"]]);

const fontAssets = JSON.parse(readFileSync(new URL("../../../../services/tenant-site/src/font-assets.json", import.meta.url)));
const fonts = new Map(glassFonts.map(([,file]) => ["/_bn/fonts/" + file, "font/woff2"]));
fonts.set("/_bn/fonts/OFL.txt", "text/plain");

export const snapshot = (dir = directory) => inspectPages(dir);

// CI checks the files already built by verify. The receipt binds this run
// to those bytes. It is not an external review, upload or release decision.
async function checkBuild() {
  const { run } = await import("node:test");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const report = resolve("dist/audit/t4bs-operator/compiled");
  mkdirSync(report, { recursive: true });
  const write = value => writeFileSync(join(report, "check.json"), JSON.stringify(value, null, 2) + "\n");
  write({ status: "incomplete" });
  assert.equal(directory, resolve("dist/apps/t4bs-game"), "check the staged build directory only");
  const { receipt } = snapshot();
  if (process.env.T4BS_ARTIFACT_SHA256 !== undefined) {
    assert.equal(receipt.tree, process.env.T4BS_ARTIFACT_SHA256, "different from supplied Pages digest");
  }
  // The browser suites independently compare their immutable inputs with
  // this hash before importing the compiled Worker in their own process.
  process.env.T4BS_ARTIFACT_SHA256 = receipt.tree;
  const counts = {};
  const suites = [["operator-browser.mjs", 54], ["session-browser.mjs", 7]];
  // Exercise both built applications together only when selected together.
  // A standalone Pages build has no tenant module and cannot provide this proof.
  let tenant;
  if (existsSync("dist/apps/tenant-site-worker") || process.env.TENANT_WORKER_SHA256 !== undefined) {
    const { fingerprint } = await import("../../../../services/tenant-site/test/_compiled-worker.mjs");
    tenant = fingerprint().sha256;
    if (process.env.TENANT_WORKER_SHA256 !== undefined) {
      assert.equal(tenant, process.env.TENANT_WORKER_SHA256, "different tenant Worker");
    }
    process.env.TENANT_WORKER_SHA256 = tenant;
    suites.push(["../../../../services/tenant-site/test/t4bs-play-browser.mjs", 4]);
  }
  for (const [relative, minimum] of suites) {
    const file = relative.split("/").at(-1);
    const path = fileURLToPath(new URL(relative, import.meta.url));
    let summary;
    for await (const { type, data } of run({ files: [path] })) {
      if (type === "test:fail") console.error(file, data.name, data.details.error?.message);
      if (type === "test:summary" && !data.file) summary = data;
    }
    assert.ok(summary?.success, file + " did not pass");
    assert.equal(summary.counts.tests, summary.counts.passed, file + " has incomplete cases");
    assert.ok(summary.counts.passed >= minimum, file + " lost required browser coverage");
    counts[file] = summary.counts.passed;
    console.log(file, counts[file], "passed");
  }
  assert.equal(snapshot().receipt.tree, receipt.tree, "Pages output changed during browser checks");
  write({ status: "passed", counts, tenant, ...receipt });
  if (tenant) console.log("Compiled play tenant Worker SHA-256", tenant);
  console.log("T4BS compiled browser checks passed. Pages tree SHA-256", receipt.tree);
}

if (import.meta.main) {
  if (process.argv.length === 2) console.log(JSON.stringify(snapshot().receipt, null, 2));
  else {
    assert.deepEqual(process.argv.slice(2), ["--check"]);
    await checkBuild();
  }
}

export async function openArtifact(expected) {
  const { files, receipt } = snapshot();
  assert.match(expected, /^[a-f0-9]{64}$/, "expected reviewed T4BS tree SHA-256");
  assert.equal(receipt.tree, expected, "Pages bytes differ from the reviewed directory");
  const ASSETS = { fetch(req) {
    const file = new URL(req.url).pathname;
    if (appearance.has(file) || fonts.has(file)) {
      assert.equal(req.url, origin + file);
      assert.ok(files.has(file), "missing " + file);
      return new Response(files.get(file), { headers: { "content-type": appearance.get(file) ?? fonts.get(file) } });
    }
    assert.equal(req.url, origin + "/asset-manifest.json");
    return new Response(files.get("/asset-manifest.json"));
  } };
  const assets = await loadAssets({ ASSETS }, new URL(origin));
  assert.ok(assets.css.length > 0);
  for (const file of [assets.js, ...assets.css, assets.views.admin, assets.views.moderate]) {
    assert.ok(files.has(file), "missing built view asset " + file);
  }

  // Load the exact immutable bytes checked above, including the bundled Wasm.
  // No build, Worker bindings, network fetch or filesystem asset fallback.
  // Node resolves the workspace junction before calling the module hooks.
  const root = realpathSync(directory);
  const moduleUrl = key => pathToFileURL(join(root, key.slice(1))).href;
  const wasm = new Map([...files].filter(([key]) => /^\/_worker\.js\/[\w.-]+\.wasm$/.test(key))
    .map(([key, bytes]) => [moduleUrl(key), bytes]));
  const hooks = registerHooks({ load(url, context, next) {
    if (url === moduleUrl(entry)) return { format: "module", source: files.get(entry), shortCircuit: true };
    if (wasm.has(url)) {
      const serialized = JSON.stringify(wasm.get(url).toString("base64"));
      return { format: "module", source: "export default new WebAssembly.Module(Buffer.from(" +
        serialized + ", 'base64'))", shortCircuit: true };
    }
    return next(url, context);
  } });
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("No outbound fetch in Pages review"); };
  function restore() { hooks.deregister(); globalThis.fetch = nativeFetch; }
  try {
    const worker = (await import(moduleUrl(entry))).default;
    const publicFiles = new Map([...files].filter(([path]) => !path.startsWith("/_") || fonts.has(path)));
    return { assets, files: publicFiles, receipt, restore, worker, ASSETS,
      render: (t, site, route, options) => render(worker, ASSETS, t, site, route, options) };
  } catch (error) {
    restore();
    throw error;
  }
}

// Query-only except for two explicit catalogue tests. Even in those tests,
// only puzzle inserts and updates may touch the private in-memory fixture.
function database(t, rows, allowed, editPuzzles) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const migrations = new URL("../migrations/", import.meta.url);
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  for (const sql of readdirSync(migrations).filter(name => name.endsWith(".sql")).sort()) {
    db.exec(readFileSync(new URL(sql, migrations), "utf8"));
  }
  for (const u of rows.elevated) {
    db.prepare("INSERT INTO users(id,handle,role) VALUES(?,?,?)").run(u.id, u.handle, u.role);
  }
  const puzzle = db.prepare("INSERT INTO puzzles(id,category,phrase,anchors,submitted_by,status,par) VALUES(?,?,?,?,?,?,?)");
  const session = db.prepare("INSERT INTO sessions(id,puzzle_id,state) VALUES(?,?,?)");
  for (const p of rows.puzzles) {
    puzzle.run(p.id, p.category, p.phrase, JSON.stringify(p.anchors), p.submittedBy, p.status, p.parIsDerived ? null : p.par);
    for (let n = 0; n < p.plays; n++) {
      session.run(p.id + "-" + n, p.id, JSON.stringify({ finished: n < p.wins ? "won" : "lost", score: p.avgWinScore }));
    }
  }
  const pending = db.prepare("INSERT INTO submissions(id,category,phrase,anchors,submitted_by,created_at) VALUES(?,?,?,?,?,?)");
  for (const row of rows.pending) pending.run(row.id, row.category, row.phrase, "[]", row.submittedBy, row.id);
  if (!editPuzzles) db.exec("PRAGMA query_only=ON");
  const violations = [];
  t.after(() => assert.deepEqual(violations, [], "no writes, failed SQL or unauthorised reads"));
  function prepare(sql, args = []) {
    const write = editPuzzles && /^\s*(INSERT INTO puzzles\s*\(|UPDATE puzzles SET )/i.test(sql);
    if (!allowed || (!write && !/^\s*SELECT\b/i.test(sql))) {
      violations.push("unexpected database access");
      throw new Error("Unexpected database access");
    }
    function execute(method) {
      try { return db.prepare(sql)[method](...args); }
      catch (error) { violations.push(error.message); throw error; }
    }
    return {
      bind: (...values) => prepare(sql, values), first: () => execute("get") ?? null,
      all: () => ({ results: execute("all") }), run: () => ({ meta: execute("run") }),
    };
  }
  return { prepare };
}

async function render(worker, ASSETS, t, site, route, options) {
  // Hub identities map only the primary owner to this game's admin. Lower
  // roles in the browser remain explicit client fixtures, never hub grants.
  const primary = !options.gate;
  const reader = options.role === "user";
  const signedIn = primary || Boolean(options.role);
  const cookie = "dl_owner_session=local-proof";
  const invalid = [];
  const editPuzzles = primary && route === "admin" && options.editPuzzles === true;
  const env = {
    ASSETS, DB: database(t, site.rows, primary, editPuzzles), ADMIN_HANDLES: "maple",
    OWNER: { async fetch(url, init) {
      if (!signedIn || url !== "https://hub.internal/internal/owner-session" ||
          new Headers(init.headers).get("cookie") !== cookie) invalid.push("unexpected owner request");
      return Response.json({ ok: true, email: "fixture@example.com", role: reader ? "reader" : "owner", primary });
    } },
  };
  const get = (path, method = "GET") => worker.fetch(new Request(origin + path, {
    method,
    headers: signedIn ? { cookie } : {},
  }), env, { waitUntil() {} });
  const page = await get("/" + route);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-t4bs-ssr"), "bn");
  // Current SSR policy requires private storage and revalidation. This
  // does not prove browser history is cleared when the operator signs out.
  assert.equal(page.headers.get("cache-control"), "private, no-cache, must-revalidate");
  const policy = page.headers.get("content-security-policy");
  assert.match(policy, /script-src 'self'/);
  assert.doesNotMatch(policy, /'unsafe-inline'|'unsafe-eval'/);
  assert.equal(policy, harden(new Response(""), { request: new Request(origin + "/" + route) })
    .headers.get("content-security-policy"));
  const body = await page.text();
  // The file inventory alone cannot prove a URL reaches static assets.
  // Exercise the actual middleware and reject HTML returned for JS or CSS.
  for (const [path, mime] of appearance) {
    assert.ok(body.includes('"' + path + '"'));
    const asset = await get(path);
    assert.equal(asset.status, 200, path);
    assert.equal(asset.headers.get("content-type"), mime, path);
    assert.equal(asset.headers.get("x-t4bs-ssr"), null, path);
    assert.equal(await asset.text(), await ASSETS.fetch(new Request(origin + path)).text(), path);
  }
  for (const [path, mime] of fonts) {
    const font = await get(path);
    assert.equal(font.status, 200, path);
    assert.equal(font.headers.get("content-type"), mime, path);
    const head = await get(path, "HEAD");
    assert.equal(head.status, 200, path);
    assert.equal(head.headers.get("content-type"), mime, path);
    assert.deepEqual(Buffer.from(await font.arrayBuffer()), Buffer.from(fontAssets[path.split("/").at(-1)], "base64"));
  }
  assert.equal((await get("/_bn/fonts/unknown.woff2")).status, 404);
  if (primary) assert.match(body, /data-bn="operations"/);
  else assert.doesNotMatch(body, /FRESH APPLE PIE|SWEET AND SOUR|Duplicate phrase|data-action="adm-edit"/);

  // Capture authorized reads from the compiled endpoint. Keep scripted
  // retries and decision simulations in the browser-local interaction fixture.
  const responseByPath = new Map();
  for (const path of ["/api/admin/catalogue", "/api/moderate/catalogue", "/api/moderate/pending"]) {
    const response = await get(path);
    assert.equal(response.headers.get("cache-control"), "no-store");
    if (primary) {
      assert.equal(response.status, 200, path);
      const data = await response.json();
      assert.equal(data.length, path.endsWith("pending") ? site.rows.pending.length :
        site.rows.puzzles.filter(p => path.includes("/admin/") || p.status === "approved").length);
      responseByPath.set(path, JSON.stringify(data));
    } else {
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: "auth-required" });
    }
  }
  assert.deepEqual(invalid, []);
  const synthetic = site.get;
  site.get = url => {
    if (url.pathname === "/" + route) return { status: page.status, headers: Object.fromEntries(page.headers), body };
    const response = synthetic(url);
    if (response && !options.decide && !options.state && responseByPath.has(url.pathname)) {
      response.body = responseByPath.get(url.pathname);
    }
    return response;
  };
  if (editPuzzles) {
    site.catalogue = async req => {
      const { pathname } = new URL(req.url());
      const method = req.method();
      assert.equal(new URL(req.url()).origin, origin);
      assert.match(method + " " + pathname, /^(GET \/(admin|api\/admin\/catalogue)|POST \/api\/admin\/puzzles|PATCH \/api\/admin\/puzzles\/\d+)$/);
      const headers = { cookie };
      if (method !== "GET") {
        const incoming = await req.allHeaders();
        assert.equal(incoming.origin, origin);
        headers.origin = incoming.origin;
        headers["content-type"] = incoming["content-type"];
      }
      const response = await worker.fetch(new Request(req.url(), {
        method, headers, body: req.postData(),
      }), env, { waitUntil() {} });
      assert.deepEqual(invalid, []);
      if (pathname === "/admin") assert.equal(response.headers.get("content-security-policy"), policy);
      else assert.equal(response.headers.get("cache-control"), "no-store");
      return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
    };
  }
  site.html = body;
}
