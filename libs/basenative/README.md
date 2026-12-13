# libs/basenative

`@duganlabs/basenative` (Nx project `basenative-kit`, tag `scope:basenative`): the BaseNative UI and runtime that every DuganLabs site builds on (ADR 0008).

- `src/escape.js`: `esc`, `raw`, `html` (every interpolation is escaped unless wrapped in `raw()`).
- `src/tokens.js`: semantic `--bn-*` tokens (light and dark) with WCAG-checked accent overrides.
- `src/shell.js`: `pageShell()` document with skip link, main and footer slot; `creditLine()`.
- `src/auth-store.js`: the owner passkey store contract. The login itself moves to `src/auth/` in P2 (protected path).

One-way rule: GreenPut may import this library; this library never imports GreenPut. `nx run basenative-kit:check` (run by PR CI through `nx affected`) fails on any GreenPut import, require, package dependency or Nx implicit dependency. Missing UI pieces land here first.
