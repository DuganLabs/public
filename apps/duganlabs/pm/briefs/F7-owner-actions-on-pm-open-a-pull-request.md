# F7 — Owner actions on /pm open a pull request

- status: accepted
- owner: tpm
- tier: 3
- worker: CAO +1
- roadmap: R3
- epic: E5
- cards: T9
- prs: 
- source: SEM request, 2026-12-05

## Problem

pmUpstream allows GET and HEAD only. Any other method returns 405 with `allow: GET, HEAD` (libs/pm/src/handler.js). The owner cannot accept, drop, or prioritize from the page. docs/agentic/pm.md says phase 1 is read-only and that owner writes will open a pull request so the repo stays the source of truth.

## Users

The owner, signed in with the passkey, on /pm or on /owner/pm where that is the board.

## Outcome

Accept, drop, and prioritize from the page become a pull request that edits the app's PM markdown. A move the FSM refuses is shown and does not open a pull request.

## Scope

In: write actions on the board pages from F4 and F5, applied with role owner through libs/pm/src/fsm.js.
Out: a D1 event log. Out: an agent marking an item done with no merged pull request. Out: merging the pull request from the browser. CI stays the merge gate.

## Acceptance criteria

- [x] CDO design ACs attached before Ready
- [ ] With no owner session, a write does not change any file under apps/<app>/pm and does not open a pull request. The response is the gate's 302 to /login, or to /owner/login on the t4bs and pendingbusiness mount, or 403 when the gate is not configured. The legacy or next upstream is not asked to perform the write.
- [ ] Accept calls refusal() and transition() with role owner. A proposed card or brief moves to accepted only when refusal() returns null. The pull request updates that app's markdown, and the card is in the Ready column.
- [ ] Drop moves the item to dropped only when refusal(item, 'dropped', { role: 'owner' }) returns null. The board serializer then places the card in Done with `state: dropped`. When the move is illegal, including from in_progress or review, the response includes the refusal() string and no pull request is opened.
- [ ] Prioritize makes that card the first card in its Backlog or Ready column, in a pull request, without changing its status. A card in In Progress, Review, or Done is not reordered by this action.
- [ ] A done move from the page uses role owner. refusal(item, 'done', { role: 'owner' }) returns null even when pr and prs are empty. The same move with role tpm, sem, worker, or ci returns "done needs proof: a merged PR (pr: <url>) or the owner" and is not written.
- [ ] The credential that opens the pull request is read from Doppler at runtime. It is not committed, and it is not printed on the page, in the pull request body, or in logs.
- [ ] Verified without Warren: the owner write paths (accept, drop, prioritize, done) are proven in CI with a fixture owner session and a stubbed GitHub client in dry-run mode that records the pull request it would open; the live check uses the read-only svc-test-owner account only for the refusal and no-write paths. No AC needs Warren to sign in or click (Chief, 2026-12-16).

decision: CDO, 2026-12-05

The standard design acceptance criteria also apply: brand block and committed brand build, mono favicon, meta and theme-color, WCAG 2.2 AA, contrast from the token hex in light and dark, no horizontal scroll at 375, 768 and 1280, desktop and mobile screenshots in light and dark, BaseNative components and tokens before hand-rolled UI, the same brand shell on private.<domain> as the apex, and no secrets or personal data in copy or screenshots.

- [ ] Real buttons with verb labels (Accept, Drop, Set priority) and accessible names that include the card title.
- [ ] Drop is styled as destructive and requires confirmation in a dialog (focus trap, Esc cancels, focus returns to the trigger); Accept and Set priority need no confirmation.
- [ ] After an action the card shows a pending state with a link to the opened pull request until it merges; double-submit is blocked while pending.
- [ ] Errors (pull request creation failed, no permission) appear inline on the card and are announced via aria-live; nothing changes optimistically until the pull request exists.
- [ ] Actions are visible only to signed-in owners; signed-out users never see disabled ghost buttons.

## Metrics

none

## Links

- libs/pm/src/handler.js
- libs/pm/src/fsm.js
- libs/pm/src/model.js
- docs/agentic/pm.md
