# F8 — Hidden WebAuthn field accessible name

- status: proposed
- owner: tpm
- tier: 0
- worker: CAO +0
- epic: E6
- cards: T12
- priority: P2
- size: XS
- lane: sem
- source: CDO design audit, 2026-12-05

## Problem

The Dec 5 audit found `<input id="passkey-user" class="webauthn-fill" name="username" autocomplete="username webauthn" tabindex="-1">` visually hidden, with no accessible name, on every `private.<d>/login` page. The field is the WebAuthn conditional-UI input in `libs/coming-soon/src/webauthn.js` and `render.js`. Re-found by the CDO QA relayed by SEM on 2026-12-14: the input is now `libs/basenative/src/render.js` line 295, it has no aria-label, and it affects 7 /login pages. Carded again on the existing card basenative/T12 rather than a duplicate.

## Users

Owner, signing in with a passkey, including with a screen reader.

## Outcome

The hidden username field has an accessible name, passkey autofill still works, and the page looks the same.

## Scope

In: the shared login field in `libs/coming-soon`.
Out: a visible label, and any change to the PendingBusiness or T4BS app logins (pendingbusiness/F5).

## Acceptance criteria

- [ ] Add `aria-label="Username (passkey autofill)"` to the hidden input in `libs/basenative/src/render.js` without breaking passkey autofill. Checked with VoiceOver and a browser conditional-UI run.
- [ ] No visual change. Screenshots at 375 and 1280 are unchanged.

## Metrics

none

## Links

- `libs/coming-soon/src/webauthn.js`
- `libs/coming-soon/src/render.js`
