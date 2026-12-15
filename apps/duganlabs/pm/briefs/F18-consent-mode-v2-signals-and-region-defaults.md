# F18 — Google Consent Mode v2 signals and region-aware defaults

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E8
- cards: T20
- priority: P0
- size: M
- after: F17
- regulation: GDPR Art. 6-7; ePrivacy Art. 5(3); EU Digital Markets Act (Google's EU user consent policy requires Consent Mode v2 signals for EEA ads and measurement); CCPA 11 CCR 7025 (GPC)
- lawyer_review: yes (region table)
- source: Chief, 2026-12-05 (the owner's scope update)
- prs: 

## Problem

Google tags, when an app uses them, need Consent Mode v2 defaults set before any Google tag or GTM snippet loads, then updated when the visitor chooses. Wrong ordering or missing signals means either unlawful tracking or lost measurement. Consent Mode is part of the consent platform and does not require GTM.

## Users

Owner (measurement and ads), visitors, and any Google tags an opted-in app loads.

## Outcome

The CMP sets `gtag('consent', 'default', …)` per region before any Google tag or optional GTM snippet, then sends `consent update` on every choice, with a mapping from CMP categories to the four Consent Mode v2 signals. If the app has not opted into GTM, the defaults and updates still run.

## Scope

In: category-to-signal mapping (analytics → analytics_storage; advertising → ad_storage, ad_user_data; personalization → ad_personalization), per-region defaults with `region` parameters, `wait_for_update`, GPC overrides, `ads_data_redaction` and `url_passthrough` settings, tests.
Out: GTM tag configuration (F19), which applies only to apps that opt in.

## Acceptance criteria

- [ ] Default consent is pushed to the dataLayer before any Google tag or GTM container script. If the app has not opted into GTM, the defaults still run and no GTM script is loaded (test checks order and the no-GTM case).
- [ ] EEA/UK/CH defaults are all four signals denied; other regions follow the reviewed table.
- [ ] A choice sends one `consent update` with all four signals, and the result matches the ledger record.
- [ ] GPC sets ad_storage, ad_user_data and ad_personalization to denied, whatever the region default is.
- [ ] For apps that opt into GTM, Google Tag Assistant shows correct defaults and updates on each environment (dev, stg, prd); screenshots attached to the PR.

## Design ACs (UI briefs)

CDO design ACs, 2026-12-14.

- [ ] Standard ACs 1–10 apply wherever anything visible changes.
- [ ] There's no new UI. Any consent state shown uses the F17 component.
- [ ] The visible toggle state always matches the Consent Mode signals and the ledger, so a category shown as off is denied.
- [ ] With GPC set, the advertising and personalization toggles show off and the "Opt-out preference signal honored" text is visible.
- [ ] Setting defaults causes no layout shift and no banner flash in the wrong color scheme.
- [ ] With JS off or blocked, the visible state is necessary-only, matching the denied defaults.

## Metrics

Pages with consent defaults before any Google tag or GTM, including apps that have not opted into GTM (target 100%).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: F17, F21 (loader order).
