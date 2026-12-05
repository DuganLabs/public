# ADR 0007: DuganLabs is one public monorepo and the control plane

- Status: **accepted** (partly superseded; Nov 26, 2026)
- Date: 2026-11-26
- Owner: Warren Dugan

## Decision
- Every Dugan Labs domain lives in this repo as `apps/<domain>`; shared code in `libs/`;
  rules in `AGENTS.md` and `standards/`; CI, deploy and Cloudflare infra live here too.
- The repo is **public** (free CI minutes). No secrets or personal data in code, tests, docs
  or commit metadata; commits use the GitHub noreply identity (`standards/public-repo.md`).
- **One Doppler project and config** (`duganlabs/repository`) synced to GitHub Actions, with one
  exception: Plaid key material lives in the unsynced `duganlabs/prd_pending_business` config and
  reaches its Worker as a runtime secret (`docs/PLAID-SECRETS.md`). Supersedes ADR 0004.
- Every site's root is the standard coming-soon page; previous content for live sites moves
  behind Cloudflare Access at `private.<domain>`.
- BaseNative's packages stay in the separate public BaseNative repo; only its site lives here.
- Nx Cloud is used only for the single owner commit identity, never for bots.

## Superseded parts

- BaseNative packages now live in this repo at `apps/basenative-framework`. See ADR 0011.
- The owner area on `private.<domain>` is gated by a passkey, not Cloudflare Access. See ADR 0012.
- Doppler is still one project (`duganlabs`) but is organized into `repository`, `dev`, `stg`, and `prd`, with GitHub Actions secret pushes. See ADR 0013.
