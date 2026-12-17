# F5 — Unify app login with the shared /owner passkey

- status: proposed
- owner: tpm
- tier: 3
- worker: CAO +1
- roadmap: R2
- epic: E3
- cards: T7
- priority: medium
- source: Chief, 2026-12-05

## Problem

PR #100 mounted the shared owner hub at `/owner` on PendingBusiness and T4BS and left each app's own sign-in in place. PendingBusiness (`apps/pendingbusiness-app/workspace/worker/src/index.ts`) has its own D1 database `pendingbusiness`, a `pb_auth` cookie, and a public `/login` page. T4BS (`apps/t4bs-game`) has its own D1 database `tabs-db` and an in-app auth modal (`src/components/auth-modal.js`). Its route table is `/`, `/play`, `/submit`, `/moderate`, and `/admin`, so `/login` 404s. `RP_ID` on the game is already `t4bs.com`. Both app entry comments say unifying that login with the shared BaseNative session is the next step. The shared login from PR #100 is `/owner/login`.

## Users

Owner. Invited member. The T4BS player uses the same sign-in on that domain; the card is the t4bs cross-link.

## Outcome

Each domain has one passkey sign-in, the shared `/owner` login, with rpId equal to the apex domain. Existing passkeys still work. User and app data stay put, with a documented migration and a rollback.

## Scope

In: the PendingBusiness app login and the T4BS in-app modal, brought onto the shared passkey session. Cross-link: t4bs/T7.
Out: the signup copy already accepted on pendingbusiness/F3 (card T5) and t4bs/F3 (card T5). This brief is sequenced after those cards. The private brand shell (colors, favicon, OG) is pendingbusiness/F4.

## Acceptance criteria

- [ ] One passkey sign-in per domain, with rpId equal to the apex domain.
- [ ] Existing passkeys keep working (3 untagged on PendingBusiness, 2 on T4BS): proven without Warren by a migration test that runs the stored credential records (exported shape, no secrets or PII) through the tagging migration and the shared verifier, plus a live sign-in with the svc-test-owner test account. No AC needs Warren to sign in or click (Chief, 2026-12-16).
- [ ] No lost user or app data. A migration is documented with a rollback.
- [ ] The `pb_auth` cookie, the PendingBusiness `/login` page, and the T4BS in-app modal are retired or redirect to the shared login.
- [ ] The "Owner access" label (eyebrow) on the shared `/owner/login` is player-neutral, so a T4BS player who reaches it is not told this is owner access. Source: CDO design QA of t4bs/T6, call (b) and follow-up 5 (/workspace/design-audit/t4bs-t6-review.md, Dec 14, 2026).
- [x] CDO design ACs attached before Ready

decision: CDO, 2026-12-05

The standard design ACs in `libs/pm/templates/brief.md` (`## Design ACs (UI briefs)`) also apply.

- [ ] Use the shared `/owner` login component unchanged; no per-app login markup or styles. Delete (not hide) the PendingBusiness `/login` page and the T4BS in-app modal UI. `/login` on both domains returns a 301 to the shared route, keeping the return path.
- [ ] One sign-in per domain: once signed in, the user is never asked again on that domain, and there is never a second sign-in button in the same view.
- [ ] Brand comes from the domain's `content.json` brand block (mark, wordmark, accent, light and dark); the mono favicon matches the apex.
- [ ] Design and screenshot each passkey flow state: idle, waiting for the browser prompt, success redirect, cancelled or failed (plain-language retry), and unsupported browser (explain it and point to the fallback, if one exists).
- [ ] WCAG AA: the username/passkey field has a visible label or aria-label (basenative/F8); errors are announced via aria-live; the submit button gets focus on load; the whole flow works by keyboard only.
- [ ] No layout shift between states; works at 375 px with no overflow (the 11 px horizontal overflow on private.t4bs.com at 375 px from the Dec 5 audit).

## Metrics

none

## Links

- https://github.com/DuganLabs/public/pull/100
- Sequenced after pendingbusiness/T5 (F3) and t4bs/T5 (F3)
- Cross-link: t4bs/T7
- `apps/pendingbusiness/src/index.js`
- `apps/pendingbusiness-app/workspace/worker/src/index.ts`
- `apps/t4bs/src/index.js`
- `apps/t4bs-game/src/components/auth-modal.js`
- `apps/t4bs-game/src/bn/route-table.js`
