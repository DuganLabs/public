# DuganLabs epics

Cross-app work, hand-written. App cards and briefs join an epic with `epic: E#`. `node tools/pm/sync.mjs` rolls them into the root BOARD.md. Same lifecycle states as everything else in libs/pm.

For E21, E22 and E23, Review carries forward local work awaiting independent checks. A reference marked `planned_doc` names its intended source and can be absent from this revision. Recheck the selected artifact, roles and rollout evidence for each affected release. Keep T940205 identity approval, T940102 portfolio acceptance and T940103 release authorization separate.

## Epics

- [accepted] E14 — GreenPut foundation: all 11 sites on one platform, email signup on every apex, repeatable micro-site onboarding
  - apps: all
  - priority: P0
  - why: The owner's top goal (via Chief, 2026-12-14). In order: (1) all 11 sites on one platform, the ADR 0008 createTenant migration (docs/adr/0008-basenative-greenput-boundary.md; P0-P5a merged, P5b and P5c still open); (2) email signup working on every apex as the first vertical (existing briefs greenput F19-F21 and duganlabs F23, F24 on epic E11); (3) repeatable micro-site onboarding (new-app scaffolding). TPM filed duganlabs F31 (P5b, P5c: T55, T56), F32 (P6 retire coming-soon: T57) and F33 (new-app tenant scaffold: T58) on 2026-12-14; email signup is part of E14 (E11 was merged into E14), with consent (E8) beside it. Ranks above E13.
  - source: Chief, 2026-12-14 (the owner's direction)

- [done] E1 — Product board and feature briefs on every app (libs/pm)
  - apps: all
  - why: Every app gets a TPM and a SEM, in code and as agents, on BaseNative.
  - doc: docs/agentic/pm.md
- [done] E2 — Dec 5 brand sheet on all 11 sites
  - apps: all
  - prs: https://github.com/DuganLabs/public/pull/84, https://github.com/DuganLabs/public/pull/85, https://github.com/DuganLabs/public/pull/89
- [done] E3 — Owner area only on private.<domain>, behind the shared passkey login
  - apps: all
  - why: private.<domain> is the only owner area; nothing private lives on the apex. PendingBusiness and T4BS still keep the apex hub.
  - prs: https://github.com/DuganLabs/public/pull/78, https://github.com/DuganLabs/public/pull/86
- [proposed] E4 — Per-page Open Graph cards on the branded template
  - apps: all
  - why: The brand sheet asks for per-page, auto-generated OG titles; today only the home and privacy pages have cards (ogPath in libs/coming-soon/src/render.js).
- [done] E5 — PM platform phase 2
  - apps: all
  - why: Serve /pm on every domain app that does not have it, roll every board up at private.duganlabs.com/pm, run the TPM and SEM on local Ollama, let the owner write through pull requests, stamp pr: on merge, and seed PM files from new-app.
  - doc: docs/agentic/pm.md
- [proposed] E6 — Design baseline (initial audit completed; ongoing unification folded into E16)
  - apps: all
  - why: Dec 5 CDO design audit baseline (standard design ACs, initial brand shells, initial shared-UI BaseNative adoption #276/#293/#437, light-mode fill contrast, favicon ICO fallback, visual QA gate, hidden WebAuthn name, docs and component-count drift, and per-page OG cards). Superseded for all ongoing UI work by E16 (ADR 0011): BaseNative unification applies to 100% of every live page and subdomain across all 11 DuganLabs domains with zero custom UI/CSS (no coming-soon-only scope).
  - superseded_by: E16 (for all ongoing 100% BaseNative unification across all 11 domains and subdomains)
  - source: CDO design audit, 2026-12-05

- [done] E7 — Org usage, local models, and cost plan
  - apps: duganlabs
  - why: Put a verified cost breakdown on the duganlabs board: subscription and plan limits, local model memory, OpenRouter suggestions (declined for now), monthly cost scenarios, and the usage-tracking gaps.
  - source: Owner request, 2026-12-05
- [done] E8 — Consent management platform: cookie consent, Google Consent Mode v2, GPC, region defaults
  - apps: all
  - why: The owner's top compliance priority (via Chief, 2026-12-05). One shared CMP (duganlabs F17, F18) on every site sends Consent Mode v2 signals (ad_storage, analytics_storage, ad_user_data, ad_personalization), honors Global Privacy Control, applies region-aware defaults and stores every choice in the GreenPut consent ledger (greenput F7). The consent platform does not depend on Google Tag Manager and works fully without it. Implementation home is libs/greenput (duganlabs F30). GreenPut adopts it first (greenput F13). Briefs are planning, not legal advice; lawyer-review items need counsel before Ready.
  - source: Chief, 2026-12-05
- [done] E9 — GreenPut TCPA, CCPA/CPRA and GDPR compliance
  - apps: greenput
  - why: GreenPut's revenue is leads that contractors call and text, so TCPA risk (statutory damages per call or text, private right of action) comes right after consent management: written-consent capture, STOP and revocation, quiet hours and DNC, then the audit log, preferences, DSARs, retention and processor terms. Notices (greenput F12, F18) are deferred until DuganLabs tracks more. Briefs greenput F8-F18; not legal advice.
  - source: Chief, 2026-12-05
- [done] E10 — Google Tag Manager container as code (optional, opt-in per app)
  - apps: all
  - why: GTM is optional. An app turns it on through config. The consent platform and the shared loader work fully without GTM. For apps that opt in, keep the container in the repo with a shared base and per-app overrides, consent-gated tags, CI that validates, diffs and publishes through the GTM API with Doppler credentials, dev/stg/prd environments, and drift detection (duganlabs F19-F22). Container-as-code, CI publish and drift checks apply only to opted-in apps.
  - source: Chief, 2026-12-05
- [dropped] E11 — Built on GreenPut with BaseNative: email subscribe everywhere
  - apps: all
  - why: Email subscribe with double opt-in becomes GreenPut's most basic lead flow type: one-click unsubscribe (RFC 8058), CAN-SPAM, suppression, bounces and complaints, all in the consent ledger, sent through Cloudflare Email Sending from notify.greenput.com (greenput F19-F21). Every DuganLabs domain uses GreenPut for lead intake and BaseNative for the UI, with a footer badge, and every coming-soon page moves to the flow (duganlabs F23, F24; overlaps #133). Private-subdomain flows are TBD (greenput F22). Implementation home for the shared subscribe and unsubscribe mechanics is libs/greenput (duganlabs F30). Framed as validating GreenPut and BaseNative operations: metrics, a runbook and a dogfooding gate (duganlabs F25).
  - merged_into: E14 (Chief, 2026-12-14: superseded by E14; greenput F19-F22, duganlabs F23-F25 and their cards now carry epic E14)
  - source: Chief, 2026-12-05 (the owner's direction)
- [accepted] E12 — Standard naming and one directory per product
  - apps: all
  - why: Product pairs are split across siblings, and paths do not mirror URLs. Target apps/<domain-stem>/<subdomain> with no TLD in the folder name, www for the apex, and the board at apps/<domain-stem>/pm (duganlabs F26). Examples: apps/greenput/www, apps/greenput/private, apps/t4bs/www, apps/t4bs/private. Library code has two framework roots, matching "Built on GreenPut with BaseNative": libs/basenative (UI, design system, runtime) and libs/greenput (lead flows, consent ledger and CMP, email subscribe, billing and hosting IaC; duganlabs F30). All other shared library code is BaseNative; GreenPut is the exception. libs/greenput builds on libs/basenative wherever it can (UI, theme, forms, runtime, auth helpers); dependencies run only greenput → basenative, never the reverse, enforced by an Nx module-boundary lint with tags scope:basenative and scope:greenput (F30). Reusable parts of greenput-platform/workspace move into libs/greenput; GreenPut's deployable apps (API, platform, marketing, tenant sites) live under apps/greenput/<subdomain>. libs/coming-soon is not kept as a third long-term root: landing chrome folds into libs/basenative, and lead/subscribe/consent wiring folds into libs/greenput, after a thin compatibility window. libs/pm stays: it is monorepo TPM/SEM board tooling, not a product framework. The leads Worker (no public route) goes to services/leads. Nx names are <domain-stem>-<subdomain> (greenput-www, greenput-private). Path-only moves come first (F27, F30) with tooling (F28, including new-app scaffolding apps/<domain-stem>/www). Live Worker renames come later, one card each with rollback (F29). Execution belongs to CAO and SEM after the Dec 9 reset.
  - source: Chief, 2026-12-05 (the owner's direction)
  - decision: ADR 0009 D2 and D3 (Chief sign-off relayed by SEM, 2026-12-14): live Worker renames stay deferred, including T48-T53 and dl-* to gp-* under ADR 0008. Each existing Worker keeps its name, and each gets one post-customers Backlog card (T48-T53, grouped by rename stage). New Workers use no prefix. dl-leads stays as a documented exception (T605044), revisited alongside the D2 cards.
- [in_progress] E13 — First paid invoice
  - priority: P1
  - apps: greenput, hipowerinc
  - why: The owner's revenue-first plan (via Chief, 2026-12-05). One real lead from hipowerinc.com goes through live Turnstile, routing to the pilot operator with email and Twilio SMS, bilateral confirmation, and a $1 pilot booking fee to a paid Stripe invoice (webhook to D1), behind the protected-paths gate, the gemma4 default, a usage ledger, and dedup and spam flags (greenput F23-F27). Reuses the existing greenput-platform API Twilio and Stripe integrations. CAO executes; SEM tracks. Per Warren (via Chief, 2026-12-14) the invoice-first plan is dropped: E13 now ranks below the GreenPut foundation (E14), email signup on every apex (E11) and micro-site onboarding (duganlabs F33). Nothing else is deferred behind it.
  - source: Chief, 2026-12-05 (the owner's direction)
- [done] E15 — Local models fine-tuned on BaseNative
  - priority: P2
  - apps: basenative
  - why: LoRA or QLoRA fine-tuning of an open model (Gemma 4 or Qwen3) on BaseNative runtime code and docs, on the Windows Tower, so local models write better BaseNative code. Deliverables: a dataset plan, a feasibility run and an eval against the base model (basenative F10, T14). Full pretraining is out of scope. Ranks below the GreenPut foundation (E14); no work before the usage pool resets on 2026-12-16.
  - source: Warren, via Chief, 2026-12-14

- [in_progress] E16 — 100% BaseNative design system across every domain and subdomain (zero UI code outside BaseNative)
  - priority: P1
  - apps: all
  - why: Mandate from Warren (via Chief, 2026-12-19): every page of all 11 DuganLabs domains and every subdomain (www, private.*, owner hubs, portals, boards, apps, docs, legal/preferences) must render 100% from BaseNative (tokens, elements, components, composites) with zero custom UI code, one-off CSS, or rogue themes. One domain brand config drives www, private.*, and all subdomains automatically so drift is structurally impossible. Unifies the 4 known mismatches (t4bs, duganlabs, warrendugan, basenative), audits and migrates remaining apps (pendingbusiness, greenput, etc.), extracts missing patterns into BaseNative, and enforces with a CI guard. Slotted immediately behind in-flight duganlabs/T14-T15.
  - source: Warren, via Chief, 2026-12-19
  - doc: docs/adr/0011-basenative-unification-zero-custom-ui.md, docs/architecture/basenative-unification.md
  - design_spec: /workspace/design-audit/basenative-unification-brand-token-spec.md (CDO, 2026-12-19)
  - design_system: docs/design-system/ (reusable iOS-foundation design-system knowledge base distilled from @basenative/platform & @basenative/ios + modern web guidance — visual/token baseline for all BaseNative work)

- [done] E17 — Zero new monorepo app directories to onboard GreenPut businesses (GreenPut + BaseNative builder)
  - priority: P1
  - apps: basenative, greenput, hipowerinc
  - why: Mandate from Warren (via Chief, 2026-12-19): onboarding a new GreenPut customer must never require creating a new apps/<business> directory or bespoke deploy in DuganLabs/public. Respecting ADR 0008 (BaseNative never imports GreenPut), BaseNative provides a declarative schema-driven site/page builder composing purely from BaseNative tokens, elements, components, and composites; GreenPut owns tenant config as data (routing, brand, copy, pages, lead forms, compliance/consent, flags) and feeds it into the builder; proven end-to-end by migrating hipowerinc.com and documenting the retirement path for bespoke apps/<business> folders. Slotted immediately behind in-flight duganlabs/T14-T15.
  - source: Warren, via Chief, 2026-12-19
  - doc: docs/adr/0012-basenative-builder-greenput-multitenant.md, docs/architecture/basenative-builder-greenput-generator.md
  - design_spec: /workspace/design-audit/basenative-unification-brand-token-spec.md (CDO, 2026-12-19)
  - design_system: docs/design-system/ (reusable iOS-foundation design-system knowledge base distilled from @basenative/platform & @basenative/ios + modern web guidance — visual/token baseline for all BaseNative work)

- [done] E18 — True 100% BaseNative Component Reuse & iOS-Foundation Visual Redesign across ALL 11 Domains & Subdomains (Public + Private)
  - priority: P0
  - apps: all
  - why: Mandate from Warren (2026-12-19): eliminate all hand-rolled HTML/CSS/UI chrome outside BaseNative across every public www site, every private.* app/portal/hub, and GreenPut platform apps; rebuild all surfaces with genuine reusable BaseNative components following docs/design-system/ (iOS-foundation Liquid Glass navbars, grouped/inset surface hierarchy, 11 Dynamic Type styles, 0.5px hairlines, capsule buttons, sheets/dialogs, 44px touch targets, spring motion, domain brand tint); burn tools/ci/brand-ui-baseline.json down to 0.
  - source: Warren, 2026-12-19
  - doc: docs/adr/0011-basenative-unification-zero-custom-ui.md, docs/architecture/basenative-unification.md
  - design_system: docs/design-system/

- [done] E19 — Full Live Migration of ALL 11 Domains into GreenPut Multi-Tenant Hosting & Retirement of Bespoke apps/<domain> Site Folders
  - priority: P0
  - apps: all
  - why: Mandate from Warren (2026-12-19): wire the live GreenPut multi-tenant Worker (apps/greenput-platform/workspace/apps/tenant-site/src/index.ts) to D1 tenant_site_configs + libs/basenative/src/builder.js, seed ALL 11 domains (basenative, boxsized, duganlabs, greenput, hipowerinc, pendingbusiness, t4bs, theduganhouse, visitnorthwood, warrendugan, warrenmd), cut over live Cloudflare routes/Custom Hostnames in two owner-approved waves, and delete ALL retired apps/<domain>/www + apps/duganlabs-private bespoke folders and standalone Workers.
  - source: Warren, 2026-12-19
  - doc: docs/adr/0012-basenative-builder-greenput-multitenant.md, docs/architecture/basenative-builder-greenput-generator.md

- [done] E20 — CI Pipelines, Docs, Testing & Workspace Consolidation (Monorepo & BaseNative Grade-A Hardening)
  - priority: P0
  - apps: all
  - why: Mandate from Warren (2026-12-19) following Grok's B- audits: harden CI pipelines (add 11-domain manifest guard, wire tenant-site checks, eliminate flaky/Windows-broken tests), reconcile docs and architecture runbooks with E18/E19 and Nx MCP, wire real SVG brand marks into the builder and align design-system control statuses, and consolidate nested lockfiles, Nx versions, GreenPut prod advisories, and the libs/basenative vs @basenative/* split-brain.
  - source: Warren, 2026-12-19
  - doc: docs/design-system/README.md, standards/ci.md

- [in_progress] E21 — Operate every domain through GreenPut and BaseNative
  - priority: P0
  - apps: all
  - why: Reconcile the retired Workers, app boundaries and review gates. Use the matrix to verify each launch.
  - doc: docs/architecture/ecosystem.md

- [in_progress] E22 — Separate publication, registration and access
  - priority: P0
  - apps: all
  - why: Use one domain policy and the existing BaseNative manifest plus D1. Keep preview data private and implicit signup privileges empty.
  - doc: docs/architecture/ecosystem.md

- [in_progress] E23 — Deliver the eleven tenant experiences
  - priority: P0
  - apps: all
  - why: Use the shared configuration, editorial and access contracts. Preserve legacy workflows until the replacement passes the same journeys.
  - doc: docs/architecture/ecosystem.md
- [proposed] E24 - Dogfood one configurable GreenPut product factory with BaseNative
  - priority: P1
  - apps: all
  - why: Reconcile the existing shared rendering and tenant preparation implementations into a usable owner factory with trusted cross-store identity, per-tenant CMS, zero bespoke source, measured cost and Experience Intelligence. P2 real merchant and bank-data validation are explicitly gated, not prerequisites to synthetic P1 engineering.
  - doc: docs/architecture/product-factory-plan.md
