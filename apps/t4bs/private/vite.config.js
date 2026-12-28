import { gameIconSprite } from "./src/lib/icon-sprite.js";
import { defineConfig } from "vite";
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createMockApi } from "./server/mock.js";
import { GLASS_CSS, GLASS_FONTS, glassFonts } from "../../../libs/basenative/src/liquid-glass.js";
import { DANGER_CSS } from "../../../libs/basenative/src/danger.js";
import { NATIVE_CONTROL_CSS } from "../../../libs/basenative/src/native-controls.js";
import { bnPickerSource, PICKER_CSS } from "../../../libs/basenative/src/picker.js";
import { APPEARANCE_CSS, bnAppearanceSource } from "../../../libs/basenative/src/appearance.js";

const indexEntry     = fileURLToPath(new URL("./index.html",                 import.meta.url));
const bnHydrateEntry = fileURLToPath(new URL("./src/bn/client/hydrate.js",   import.meta.url));

// Pages permits same-origin files. Supply the same BaseNative controller
// as the nonce-based Worker shell, before paint, without relaxing CSP.
const fontAssets = JSON.parse(readFileSync(new URL("../../../services/tenant-site/src/font-assets.json", import.meta.url)));
const appearanceFiles = [
  ["bn-appearance.js", "text/javascript", bnAppearanceSource() + bnPickerSource()],
  ["bn-appearance.css", "text/css", APPEARANCE_CSS + NATIVE_CONTROL_CSS + PICKER_CSS + DANGER_CSS + GLASS_FONTS + GLASS_CSS],
  ...[...glassFonts.map(([, file]) => file), "OFL.txt"].map(file => [
    "_bn/fonts/" + file, file === "OFL.txt" ? "text/plain" : "font/woff2", Buffer.from(fontAssets[file], "base64"),
  ]),
];

export default defineConfig({
  optimizeDeps: {
    exclude: [
      "@basenative/runtime",
      "@basenative/router",
      "@basenative/persist",
      "@basenative/keyboard",
      "@basenative/combobox",
      "@basenative/share",
      "@basenative/admin/components",
    ],
  },
  plugins: [
    {
      name: "basenative-icons",
      transformIndexHtml(source) {
        return source.replace("</body>", () => gameIconSprite + "</body>");
      },
    },
    {
      name: "basenative-appearance",
      generateBundle() {
        for (const [fileName, , source] of appearanceFiles) this.emitFile({ type: "asset", fileName, source });
      },
      configureServer(server) {
        for (const [fileName, mime, source] of appearanceFiles) {
          server.middlewares.use("/" + fileName, (_req, res) => {
            res.setHeader("Content-Type", mime);
            res.end(source);
          });
        }
      },
      // The legacy entry is built from index.html, not the SSR layout.
      transformIndexHtml() {
        return [
          { tag: "script", attrs: { src: "/bn-appearance.js" }, injectTo: "head" },
          { tag: "link", attrs: { rel: "stylesheet", href: "/bn-appearance.css" }, injectTo: "head" },
        ];
      },
    },
    {
      name: "tabs-mock-api",
      configureServer(server) {
        server.middlewares.use("/api", createMockApi());
      },
    },
  ],
  build: {
    outDir: "dist",
    sourcemap: false,
    // SSR worker reads dist/asset-manifest.json (served as
    // /asset-manifest.json) to find the hashed bn-hydrate JS + CSS.
    // Avoid the default `.vite/` dotfile path: Cloudflare Pages may not
    // serve hidden directories.
    manifest: "asset-manifest.json",
    rollupOptions: {
      input: {
        index:        indexEntry,
        "bn-hydrate": bnHydrateEntry,
      },
    },
  },
});
