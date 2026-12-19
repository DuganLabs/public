# libs/basenative

`@duganlabs/basenative` (Nx project `basenative-kit`, tag `scope:basenative`): the BaseNative UI and runtime that every DuganLabs site builds on (ADR 0008).

- `src/escape.js`: `esc`, `raw`, `html` (every interpolation is escaped unless wrapped in `raw()`).
- `src/tokens.js`: the leftover `--bn-*` tier (light and dark) with WCAG-checked accent overrides. `--bn-*` is retired (rule: `apps/basenative-framework/workspace/DESIGN.md`, Tokens section; map in `TOKEN-MAP.md`): nothing renders this tier, and it is renamed or dropped by T8.
- `src/shell.js`: `pageShell()` document with skip link, main and footer slot; `creditLine()`.
- `src/render.js`, `src/styles.js`: the shared page layouts and stylesheet (landing, login, owner hub, legal pages).
- `src/brand.js`, `src/logo.js`, `src/marks/*`, `src/icons.js`: brand validation and themes, logo marks, icons.
- `src/headers.js`: security headers and the CSP for every HTML response.
- `src/auth/` (protected path: changes need Warren's approval): owner passkey login (`webauthn.js`, `cose.js`), owner checks (`access.js`) and the private-host gate (`gate.js`).
- `src/auth-store.js`: the PasskeyStore contract the login uses. Hosts supply an adapter; the DuganLabs sites use the LEADS-backed one in `libs/greenput/src/leads-store.js`.

Sites, `libs/pm` and the tools import `@duganlabs/basenative` and `@duganlabs/greenput` directly (ADR 0008 P6: the old `coming-soon` kit is retired).

One-way rule: GreenPut may import this library; this library never imports GreenPut and never reaches dl-leads internals. `nx run basenative-kit:check` (run by PR CI through `nx affected`) fails on any GreenPut import, require, package dependency, Nx implicit dependency, or LEADS-binding reference. Missing UI pieces land here first.
