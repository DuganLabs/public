# ADR 0008 — BaseNative / GreenPut boundary and the 11-site migration

- Status: **accepted**
- Date: 2026-12-13
- Owner: CAO (approved by Warren Dugan, 2026-12-13)
- Related: ADR 0001 (BaseNative is the source of truth), ADR 0007 (public monorepo control plane), ADR 0009 (monorepo layout and naming; accepted 2026-12-14: D2 keeps the dl-* to gp-* Worker renames deferred post-customers, and new Workers use no prefix), duganlabs briefs F26 (layout ADR), F29 (Worker renames), F30 (create libs/greenput)

## Context

All 11 DuganLabs sites (basenative, boxsized, duganlabs, greenput, hipowerinc, pendingbusiness, t4bs, theduganhouse, visitnorthwood, warrendugan, warrenmd) run on one kit, `libs/coming-soon` (`@duganlabs/coming-soon`, ~2.5k lines), mostly through `mountPmBoard()` in `libs/pm`. That kit mixes three concerns:

- **Generic UI and runtime:** `render.js`, `styles.js`, `escape.js`, `icons.js`, `logo.js`, `marks/*`, `brand.js`, security headers.
- **Owner auth:** `webauthn.js`, `cose.js`, `access.js`, `gate.js` (private host, `PRIVATE_FORM_PATH`). These files sit outside any `auth/` directory, so the protected-paths gate does not cover them.
- **GreenPut concerns in `site.js`:** the `/api/lead` flow, consent and SMS-consent versioning, booking, the `/api/stripe/webhook` proxy, the leads view, `privateForm`, and passkey and challenge storage, all reached through the `LEADS` service binding to `dl-leads` (`services/leads`).

`libs/greenput` is an empty scaffold, `libs/basenative` does not exist, and there is no root ESLint, so `@nx/enforce-module-boundaries` cannot run without CI changes. `apps/basenative-framework` (45 `@basenative/*` npm packages) and `apps/greenput-platform` (API, platform, `tenant-site` on `*.greenput.com`, `libs/shared/consent`) are nested workspaces that none of the 11 site Workers import.

hipowerinc (Worker `gp-hipowerinc`, tags `billing:greenput`) is fully config-driven: a 6-line `src/index.js`, a public coming-soon apex with the standard email signup (restored Dec 14, 2026; #161 had set `form:false`), and a `privateForm` pilot lead form at `private.hipowerinc.com/lead-form` with SMS consent `sms-v1`. It is the reference tenant.

## Decision

1. **Two framework roots, one-way dependency.**
   - `libs/basenative` (`@duganlabs/basenative`, tag `scope:basenative`): UI and runtime. That covers tokens aligned to `@basenative/theme`, escape and render primitives, the page shell with a footer slot, a credit-line primitive, icons, marks, brand validation, security headers, the private-host gate, the owner passkey login behind a storage interface, and the pm board.
   - `libs/greenput` (`@duganlabs/greenput`, tag `scope:greenput`): tenant hosting. That covers the tenant contract and validator, `createTenant()`, lead flows, consent, email subscribe, billing and the Stripe proxy, the `LEADS`-backed passkey store adapter, and the footer credit.
   - GreenPut may import BaseNative. BaseNative never imports GreenPut. Missing UI pieces go into BaseNative first.
2. **Enforcement without CI edits.** `libs/basenative` has a `check` target that statically scans the library and fails on any import, require or package dependency on `@duganlabs/greenput`, `@greenput/*`, or a path into `libs/greenput`. PR CI already runs `nx affected -t check test build`, and a violation can only come from a change inside `libs/basenative`, so `affected` always runs the check. No `.github/**` change is needed.
3. **Footer credit on all 11 sites:** "Built on BaseNative, Grown on GreenPut", linking BaseNative to https://basenative.com and GreenPut to https://greenput.com. It replaces "Built on BaseNative, hosted on GreenPut" and applies to every DuganLabs site, not only client sites. `libs/greenput` owns the exact string and renders it with the BaseNative credit-line primitive. *Amended 2026-12-14 (duganlabs T25, brief F23): the credit line is shown as a footer badge, a mono mark plus this exact text, and its links carry a UTM tag naming the source site. The wording is unchanged. The badge is not shown on the greenput.com apex and cannot be turned off per app without a new ADR.*
4. **Owner passkey login moves to `libs/basenative/src/auth/` in P2,** not P1, so every later auth edit is gated by `**/auth/**`. P1 only adds the storage interface (`auth-store.js`, outside `auth/`).
5. **Worker renames `dl-*` → `gp-*` are deferred** out of P5 to F29, so P5 touches no `wrangler.*` or `deploy.json` files.
6. **Hosts do not change.** The apex stays the public coming-soon page (`/app` redirects to private). `private.<domain>` stays behind the owner passkey login. hipowerinc's pilot lead form stays at `private.hipowerinc.com/lead-form` during the private alpha. `dl-leads` keeps no public route and is reached only through the `LEADS` binding.

### Consent records and retention (Dec 14, 2026)

Consent for the email signup lives only in the signup checkbox, before any email is sent (`libs/greenput/src/consent.js`, `CONSENT_VERSION` v2). The verification email is a plain 6-digit code email with no consent or marketing copy; the signed link is kept as a fallback.

Proof of consent lives in `dl-leads` (migration 0008):

- Every checkbox submit appends a `consent_events` row: salted email hash, AES-256-GCM encrypted address and IP (key `CONSENT_ENC_KEY`, only in Doppler `duganlabs`), tenant and domain, page URL, `CONSENT_VERSION`, the SHA-256 of the exact rendered consent text, checkbox state, server UTC timestamp, user agent and the Turnstile outcome. The text itself is stored once in `consent_texts`, keyed by that hash.
- Code or link confirmation, unsubscribe and suppression each append their own row, linked to the submit row (`ref_event_id`).
- Both tables are append-only. Triggers reject every `UPDATE` and `DELETE`. A correction is a new row.

Retention: consent records are kept after unsubscribe and after the lead row is erased. Proving consent, or proving that we honoured a withdrawal, is a legal obligation and a defence of legal claims, so a deletion request (F15) erases the lead row and leaves the consent ledger. The ledger keeps only the hash and the encrypted address. The exception is where the law requires the record itself to go. That is done by a reviewed migration, never by the application, and it is noted in the decision log.

## Diagram

```mermaid
flowchart TB
  subgraph LIBS["Shared libraries (one-way dependency)"]
    BN["libs/basenative (@duganlabs/basenative)<br/>tokens, render, shell, credit line, gate,<br/>passkey login in src/auth (P2), pm board"]
    GP["libs/greenput (@duganlabs/greenput)<br/>tenant contract, createTenant, lead flow,<br/>consent, subscribe, billing proxy, footer credit"]
    CS["libs/coming-soon<br/>today: mixed kit; P2-P5 shim; P6 retired"]
    GP -- "imports (allowed)" --> BN
    BN -- "blocked by nx check" --x GP
    CS -. "P2 moves UI/runtime" .-> BN
    CS -. "P3 moves tenant code" .-> GP
  end

  subgraph SITE["Each site Worker (dl-* / gp-*)"]
    APEX["apex (domain)<br/>public coming-soon<br/>/app redirects to private"]
    PRIV["private.(domain)<br/>owner passkey login<br/>hub, leads view"]
    LF["private.hipowerinc.com/lead-form<br/>pilot form, private alpha"]
    PRIV --> LF
  end

  LEADS[("dl-leads Worker + D1<br/>services/leads<br/>no public route")]
  GP -- "LEADS binding: leads, consent, booking, passkeys" --> LEADS
  LF -- "POST /api/lead + Turnstile" --> LEADS
  APEX -. "privateForm tenant: /api/lead 404" .-x LEADS

  subgraph MIG["Migration order"]
    HP["P4 reference tenant: hipowerinc (gp-hipowerinc)"]
    W1["P5a: boxsized, theduganhouse, visitnorthwood, warrenmd"]
    W2["P5b: basenative, greenput, warrendugan, pendingbusiness, t4bs"]
    W3["P5c: duganlabs"]
    HP --> W1 --> W2 --> W3
  end

  CREDIT["Footer on all 11 sites:<br/>Built on BaseNative, Grown on GreenPut"]
  GP --> CREDIT
  GP --> HP
  HP --> SITE
```

## Phased migration plan

Each phase is one PR. Sites keep rendering the same pages until they are switched. Every phase is verified by `nx affected -t check test build`, `pnpm repo-index --check`, `tools/ci/guard.sh`, the post-deploy apex and private curl checks, and the signup synthetic.

| Phase | Change | Done when |
|---|---|---|
| P0 | This ADR. | Merged. |
| P1 | Foundation: `libs/basenative` package and Nx project; `libs/greenput` package (depends on `@duganlabs/basenative`); boundary check and tests; footer credit helper; tenant contract validator. | Boundary check passes on the library and fails on forbidden fixtures; all 11 `content.json` files pass the tenant contract; no site changes. |
| P2 | Move generic UI and runtime from coming-soon into basenative, and the owner passkey login into `libs/basenative/src/auth/` behind the storage interface. coming-soon re-exports, so the 11 sites need no edits. | Every site renders the same HTML (snapshots); passkey login works on staging. |
| P3 | Move lead, consent, booking, Stripe proxy and subscribe code from `site.js` into greenput; add the `LEADS` passkey store and `createTenant()`; switch the kit footer to the greenput credit on all 11 sites. | Lead, consent-version and `privateForm` tests carry over; apex `/api/lead` is 404 for `privateForm` tenants; credit shows on all 11 sites at 320–430px. |
| P4 | hipowerinc becomes the reference tenant: `src/index.js` uses `createTenant`; `package.json` dependencies change. | Apex and private curl checks pass; synthetic green; one real passkey submit at `private.hipowerinc.com/lead-form` lands in prod `dl-leads` with Turnstile. |
| P5a | Plain sites: boxsized, theduganhouse, visitnorthwood, warrenmd. | Same checks for each site. |
| P5b | Upstream and `ownerMount` sites: basenative, greenput, warrendugan, pendingbusiness, t4bs. | Same checks; `/site`, `/docs`, `/owner` proxies work. |
| P5c | duganlabs (calls `createPrivateGate` directly). | Same checks; private legacy site works. |
| P6 | Retire `libs/coming-soon`; repoint the Nx site plugin, `new-app.mjs`, `libs/pm`, `tools/synthetic` and the repo index. **Done** (duganlabs T57 repointed the importers, T62 deleted the kit and moved the parity, brand, gate and site guard tests to `libs/greenput/test`). | Nothing imports coming-soon. |
| P7 | Converge `apps/greenput-platform` (`tenant-site`, `libs/shared/consent`, its duplicate `libs/basenative`) and `@basenative/*` upstream with the libs; contractor settings in D1 (W2 brief). Worker renames run separately under F29. | Separate ADR. |

## Protected paths by phase

Protected (needs Warren's approval on the head SHA): `services/leads/**`, `**/auth/**`, `**/wrangler.*`, `**/deploy.json`, `.github/**`.

| Phase | Protected paths touched |
|---|---|
| P0, P1 | None. |
| P2 | `libs/basenative/src/auth/**` (by decision 4). |
| P3 | None, if the `dl-leads` HTTP contract is unchanged. Any contract change: `services/leads/**`. |
| P4 | None, unless bindings or vars change (`apps/hipowerinc/www/wrangler.toml`), deploy config changes (`apps/hipowerinc/www/deploy.json`), or a tenant row is added (`services/leads/migrations/**`). |
| P5 | None (renames deferred by decision 5). Registering sites as tenants in D1 would touch `services/leads/**`. |
| P6 | `.github/workflows/signup-synthetic.yml` if the synthetic matrix changes there; `.github/workflows/ci.yml` only if a dedicated boundary step is wanted. |
| P7 / F29 | `apps/greenput-platform/workspace/apps/*/wrangler*.toml`, `services/leads/**`, `apps/basenative-framework/workspace/packages/auth/**`, `apps/*/wrangler.toml`, `apps/*/deploy.json` (renames). |

Approval batches for Chief to put in front of Warren:

- **A:** P2 `libs/basenative/src/auth/**`, plus P4 hipowerinc config if it turns out to be needed.
- **B:** any P5 tenant registration in `services/leads/**`, together with the F29 renames.
- **C:** P6 and P7 changes to CI, leads and platform.

## Consequences

- One place for UI (BaseNative) and one for hosting (GreenPut). The direction is machine-checked on every PR that touches BaseNative.
- coming-soon stays a working shim until P6, so each phase can be reverted with `git revert`.
- Auth code becomes approval-gated from P2 onward.
