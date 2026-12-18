---
'@basenative/components': patch
---

Guard top-level `new URL(..., import.meta.url)` exports (`template` and `styles`) across all 52 components so importing `@basenative/components` in esbuild-bundled Cloudflare Workers and Pages Functions (where `import.meta.url` is `undefined`) evaluates cleanly without throwing `TypeError: Invalid URL`.
