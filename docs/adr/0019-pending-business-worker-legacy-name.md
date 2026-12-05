# ADR 0019 — The pending-business Worker keeps its legacy name

- Status: Accepted
- Date: 2026-12-05

## Context

Cloudflare resource names follow `standards/deploy.md`: site Workers are `dl-<site>` (or `gp-<site>` when GreenPut-billed); everything else is `<app>-<purpose>`. The live PendingBusiness app Worker is still named `pending-business`. Renaming a Worker creates a new Worker, and Cloudflare will not return the values of secrets that were set by hand on the existing script (the Plaid key-encryption keys, `AUTH_PASSWORD`, and `OWNER_EMAIL`; names only). A rename would strand the encrypted Plaid data.

## Decision

Keep the Cloudflare Worker name `pending-business` as a documented exception to the `<app>-<purpose>` naming standard, until those keys are re-wrapped into the Doppler `duganlabs` project.

## Consequences

- Do not rename this Worker as part of ordinary naming cleanup.
- Revisit the exception once the keys are in Doppler (a TPM backlog item). A pointer belongs in the Naming section of `standards/deploy.md` (CTO is adding it).

## Links

- [standards/deploy.md](../../standards/deploy.md) (Naming)
- Chief, 2026-12-05, relaying the CTO
