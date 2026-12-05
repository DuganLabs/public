# F4 — Email verification and Twilio Verify recovery

- status: done
- owner: tpm
- tier: 0
- worker: CAO +1
- roadmap: R5
- cards: T6
- prs: https://github.com/DuganLabs/public/pull/62
- decision: Chief, 2026-12-05

## Problem

GreenPut accounts needed email verification and a Twilio Verify recovery path. Only the GreenPut parts of #62 are this item.

## Users

GreenPut account holders verifying an email or recovering access. Coming-soon owner passkeys are a different surface.

## Outcome

GreenPut records email verification and can recover access with Twilio Verify.

## Scope

In: GreenPut email validation, `/verify-email`, OTP and Twilio Verify recovery, and migration `047-email-verification`.
Out: BaseNative `packages/realtime`, `libs/coming-soon` and `apps/leads` owner passkeys, the t4bs-game origin move, and the deploy-pipeline edits that also landed in #62.

## Acceptance criteria

- [x] Migration `047-email-verification` adds email verification tokens (`apps/greenput-platform/workspace/migrations/047-email-verification.sql`)
- [x] Platform route `/verify-email` confirms a verification token (`apps/greenput-platform/workspace/apps/platform/src/routes/verify-email/verify-email.ts`)
- [x] Twilio Verify client is scoped to one-time verification (`apps/greenput-platform/workspace/apps/api/src/lib/twilio-verify.ts`)

## Metrics

none

## Links

- https://github.com/DuganLabs/public/pull/62
- `apps/greenput-platform/workspace/apps/api/src/routes/otp.ts`
