# F13 — Cookie consent on GreenPut: shared consent platform, Consent Mode v2, GPC and Do Not Sell or Share

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E8
- cards: T15
- priority: P0
- size: M
- after: F7, duganlabs F17, duganlabs F18
- regulation: GDPR Art. 6-7, ePrivacy Art. 5(3), CJEU Planet49 (no pre-ticked boxes); CCPA 1798.120, 1798.135, 11 CCR 7025-7026 (GPC)
- lawyer_review: yes (banner copy, which tags count as sale or share, whether lead routing is a sale)
- source: Chief, 2026-12-05 (the owner's scope update: cookie consent management is the core)
- prs: 

## Problem

Cookie consent management is the core of the compliance plan. GreenPut sites must not set non-essential cookies before consent where it is required, must send Google Consent Mode v2 signals, must honor Global Privacy Control, and must give California visitors a Do Not Sell or Share choice. GTM is optional: a GreenPut site turns it on through config, and the consent platform must work fully without it. Today none of this exists.

## Users

Consumers in the EU/UK, California and elsewhere; GreenPut owner; contractors whose ads and analytics depend on lawful signals.

## Outcome

greenput.com and GreenPut tenant sites load the shared consent platform (duganlabs F17) and the shared loader (duganlabs F21). The loader works fully without GTM. A site loads a GTM container only if it has opted in. Every choice is stored in the consent ledger (F7), and lead sharing respects sale/share opt-outs.

## Scope

In: adopting the shared package on greenput.com and GreenPut tenant-site templates, GreenPut-specific categories and copy, a footer "Do Not Sell or Share My Personal Information" link, a sale/share flag on leads in dl-leads, ledger writes.
Out: building the shared package (duganlabs F17, duganlabs F18), the optional GTM container (duganlabs F19).

## Acceptance criteria

- [ ] Categories: necessary (always on), analytics, advertising, personalization, each mapped to Consent Mode v2 signals by duganlabs F18 (analytics_storage; ad_storage, ad_user_data, ad_personalization).
- [ ] Region-aware defaults: denied by default for EU/EEA/UK/CH visitors until they opt in; opt-out regions (e.g., California) follow the lawyer-reviewed defaults table; GPC forces ad_storage, ad_user_data and ad_personalization to denied.
- [ ] No pre-ticked boxes; Accept all, Reject all and Customize appear on the first layer with equal prominence.
- [ ] No non-essential cookie or tag fires before consent where consent is required; verified by an automated test. If the site has opted into GTM, the test also uses GTM preview; if it has not, the test confirms no GTM snippet is loaded.
- [ ] A GPC signal (`Sec-GPC: 1` or `navigator.globalPrivacyControl`) is honored as an opt-out of sale/share, and the page shows "Opt-out preference signal honored".
- [ ] Every choice and change writes a ledger record (F7) with the banner version, region, GPC flag and timestamp; the consumer can reopen choices from the footer at any time (F14).
- [ ] Leads from opted-out consumers carry a no-sale/share flag in dl-leads, and routing honors it per the lawyer's ruling.
- [ ] Standard Design ACs apply; CDO design ACs attached before Ready.

## Metrics

Consent rate by region, GPC signals seen vs honored (target equal), tags fired before consent (target 0).

## Links

- Epic: pm/EPICS.md
- Implementation home: `libs/greenput` (E12, duganlabs F30).
- Depends on: greenput F7, duganlabs F17, duganlabs F18, duganlabs F19, duganlabs F21; `libs/coming-soon` (render, security headers); dl-leads; Turnstile forms unaffected.
