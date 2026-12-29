/* Build-output assertions for the lazy-load split shipped in #64.

   The play-boot shared chunk used to carry submit / moderate / admin
   plus their heavy deps (@basenative/admin, @basenative/combobox) for
   every visitor. Switching the three views to dynamic import() should
   produce three separate on-demand chunks AND cleave their unique
   strings out of the eager bundle.

   Nx provides the exact Pages output via the test target's build
   dependency. Standalone tests still build the client locally. */

import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const pagesBuild = process.env.T4BS_TEST_PAGES_BUILD === "1";
const DIST = pagesBuild ? join(ROOT, "../../../dist/apps/t4bs-game") : join(ROOT, "dist");

describe("vite build chunk split (PR #64)", () => {
  let manifest;
  let chunkSources = {};
  /* The eager shared chunks: every non-entry, non-dynamic chunk that
     both client entries import statically. Rollup/Rolldown may emit
     one merged chunk or several split chunks (Vite 8.3 emitted `bind`
     + `preload-helper`; Vite 8.4 merges them into one), so check the
     full set together rather than just the single largest chunk. */
  let eagerSharedChunks = [];

  before(() => {
    // Never launch a second Vite writer or fall back to stale local
    // output when the Pages artifact is missing from an Nx run.
    if (!pagesBuild) execSync("npm run build --silent", { cwd: ROOT, stdio: "pipe" });

    if (!existsSync(join(DIST, "asset-manifest.json"))) {
      throw new Error("asset-manifest.json missing — vite build did not produce manifest");
    }
    manifest = JSON.parse(readFileSync(join(DIST, "asset-manifest.json"), "utf-8"));

    /* Pre-load every chunk's contents so individual tests can grep
       without re-reading from disk. */
    for (const entry of Object.values(manifest)) {
      if (entry.file && entry.file.endsWith(".js")) {
        chunkSources[entry.name || entry.file] = readFileSync(join(DIST, entry.file), "utf-8");
      }
    }

    const entries = ["index.html", "src/bn/client/hydrate.js"].map(k => manifest[k]).filter(Boolean);
    const sharedKeys = entries
      .map(e => new Set(e.imports || []))
      .reduce((acc, set) => acc === null ? set : new Set([...acc].filter(k => set.has(k))), null) || new Set();
    for (const key of sharedKeys) {
      const entry = manifest[key];
      if (!entry?.file?.endsWith(".js") || entry.isEntry || entry.isDynamicEntry) continue;
      const source = readFileSync(join(DIST, entry.file), "utf-8");
      eagerSharedChunks.push({ name: entry.name || key, source });
    }
  });

  describe("manifest shape", () => {
    it("exposes the two client entries (index for legacy SPA, bn-hydrate for SSR)", () => {
      const indexEntry = manifest["index.html"];
      const hydrateEntry = manifest["src/bn/client/hydrate.js"];
      assert.ok(indexEntry, "index.html entry missing from manifest");
      assert.ok(hydrateEntry, "src/bn/client/hydrate.js entry missing from manifest");
      assert.equal(indexEntry.isEntry, true);
      assert.equal(hydrateEntry.isEntry, true);
    });

    it("emits a separate chunk for each lazy view (submit, moderate, admin)", () => {
      const names = Object.values(manifest)
        .map(e => e.name)
        .filter(Boolean);
      assert.ok(names.includes("submit"), `expected a 'submit' chunk; got: ${names.join(", ")}`);
      assert.ok(names.includes("moderate"), `expected a 'moderate' chunk; got: ${names.join(", ")}`);
      assert.ok(names.includes("admin"), `expected a 'admin' chunk; got: ${names.join(", ")}`);
    });

    it("marks the lazy view chunks as dynamic entries (not static)", () => {
      const lazy = ["submit", "moderate", "admin"];
      for (const name of lazy) {
        const entry = Object.values(manifest).find(e => e.name === name);
        assert.ok(entry, `${name} chunk missing`);
        assert.equal(
          entry.isDynamicEntry,
          true,
          `${name} should be a dynamic entry — if Rollup has bundled it back into the eager graph the import() call has been re-statified`,
        );
      }
    });
  });

  describe("eager chunk hygiene", () => {
    it("no eager shared chunk carries @basenative/combobox internals", () => {
      assert.ok(eagerSharedChunks.length > 0, "no chunk is imported statically by both client entries — the chunk graph has changed shape");
      /* "Combobox" is the public factory name from @basenative/combobox.
         If it's in any eager chunk, submit's dynamic import() didn't
         work and the dep is back in the always-loaded path. */
      for (const chunk of eagerSharedChunks) {
        assert.equal(
          chunk.source.includes("Combobox"),
          false,
          `Combobox factory leaked back into the eager shared chunk (${chunk.name})`,
        );
      }
    });

    it("no eager shared chunk carries @basenative/admin's bn-admin- markup strings", () => {
      assert.ok(eagerSharedChunks.length > 0, "no chunk is imported statically by both client entries");
      /* renderAdminQueueList + renderAdminUserList emit a flock of
         bn-admin-* class names. If those land in any eager chunk it
         means moderate/admin views (or their deps) leaked into the
         eager graph. */
      for (const chunk of eagerSharedChunks) {
        assert.equal(
          chunk.source.includes("bn-admin-"),
          false,
          `bn-admin-* strings leaked into the eager shared chunk (${chunk.name})`,
        );
      }
    });
  });

  describe("lazy chunk content", () => {
    it("the submit chunk carries the combobox factory", () => {
      const submit = chunkSources["submit"];
      assert.ok(submit, "submit chunk missing");
      assert.ok(
        submit.includes("Combobox"),
        "submit chunk should contain the Combobox factory — if it doesn't, combobox got hoisted into a shared chunk and the lazy boundary moved",
      );
    });

    it("the admin chunk carries the bn-admin-* CSS classes used by @basenative/admin/components", () => {
      const admin = chunkSources["admin"];
      assert.ok(admin, "admin chunk missing");
      assert.ok(
        admin.includes("bn-admin-"),
        "admin chunk should contain bn-admin-* strings",
      );
    });
  });

  describe("eager chunk size budget", () => {
    /* Soft budget across ALL static shared chunks imported by both client
       entries — guards against the eager graph ballooning if a lazy view
       (submit/moderate/admin + components, ~30 KB combined) gets hoisted
       back into static imports.

       Previously checked only the single largest chunk (<58 KB), which
       passed on Vite 8.3.7 because Rolldown split the eager shared code
       into two chunks (`bind` 41.7 KB + `preload-helper` 50.2 KB =
       91.9 KB total). Vite 8.4.4 merges them into one 91.2 KB chunk
       (0.7 KB smaller total eager JS, one fewer HTTP request), so measuring
       the sum across every eager shared chunk tracks actual bytes shipped
       without depending on chunk-merging heuristics. */
    it("total eager shared chunks stay under 98 KB raw", () => {
      const totalRawKb = eagerSharedChunks.reduce((sum, c) => sum + c.source.length, 0) / 1024;
      const summary = eagerSharedChunks.map(c => `${c.name}=${(c.source.length / 1024).toFixed(1)}KB`).join(", ");
      assert.ok(
        totalRawKb < 98,
        `eager shared chunks total ${totalRawKb.toFixed(1)} KB raw (${summary}) — over the 98 KB budget. Did a lazy view sneak back into the eager graph?`,
      );
    });
  });
});
