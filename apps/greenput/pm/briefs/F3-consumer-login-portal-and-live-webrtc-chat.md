# F3 — Consumer login, portal, and live WebRTC chat

- status: done
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R4
- cards: T5
- prs: https://github.com/DuganLabs/public/pull/61
- decision: Chief, 2026-12-05

## Problem

GreenPut needed a consumer login and portal, and chat that runs over live WebRTC. #61 shipped both.

## Users

Consumers of a GreenPut workspace, on the platform portal. product.md does not name that person among the landing personas.

## Outcome

The platform serves `/portal` login and home, and the portal home runs chat over live WebRTC.

## Scope

In: the GreenPut API customer-portal routes, platform `/portal`, and the shared comms RTC transport merged in #61.
Out: email verification and Twilio Verify recovery (#62), unified consumer identity (#63), and the coming-soon owner passkey gate.

## Acceptance criteria

- [x] Platform route `/portal` serves portal login and home (`apps/greenput-platform/workspace/apps/platform/src/routes/portal/`)
- [x] API customer-portal routes live in `apps/greenput-platform/workspace/apps/api/src/routes/customer-portal.ts`
- [x] Portal home describes live WebRTC chat (`apps/greenput-platform/workspace/apps/platform/src/routes/portal/portal-home.ts`)

## Metrics

none

## Links

- https://github.com/DuganLabs/public/pull/61
- `apps/greenput-platform/workspace/libs/shared/comms/src/rtc-transport.ts`
