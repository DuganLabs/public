# Architecture decision records

Decisions that shape this monorepo are recorded here in [MADR](https://adr.github.io/madr/) style.

- Start a new record with `pnpm adr:new "Title"`. It takes the next number, copies `0000-template.md`, fills the date, and refreshes this index.
- A pull request that makes an architectural decision must add or update an ADR (or mark the PR-template checkbox N/A).
- Status values: Proposed, Accepted, Partly superseded, Superseded, Deprecated, Rejected.
- Do not put secrets, token values, or personal data in an ADR.

| Number | Title | Status | Date |
|---:|---|---|---|
| [0001](0001-basenative-is-source-of-truth.md) | BaseNative is the source of truth for shared code patterns | Accepted | 2026-04-26 |
| [0002](0002-dot-github-is-source-of-truth-for-org-infra.md) | `DuganLabs/.github` is the source of truth for org GitHub infrastructure | Partly superseded | 2026-04-26 |
| [0003](0003-licensing.md) | Licensing: Apache-2.0 for OSS, proprietary for the rest | Accepted | 2026-04-26 |
| [0004](0004-doppler-for-secrets.md) | Doppler is the org-wide secret store | Superseded | 2026-04-26 |
| [0005](0005-github-state-reflects-code-state.md) | GitHub state reflects code state automatically | Accepted | 2026-04-26 |
| [0006](0006-axioms-are-basenative-not-angular.md) | The four axioms describe BaseNative, not Angular | Accepted | 2026-04-26 |
| [0007](0007-public-monorepo-control-plane.md) | DuganLabs is one public monorepo and the control plane | Partly superseded | 2026-11-26 |
| [0008](0008-nx-monorepo-on-cloudflare-workers.md) | Nx monorepo on Cloudflare Workers | Accepted | 2026-11-26 |
| [0009](0009-public-repo-and-pr-only-main.md) | DuganLabs/public is public and main is PR-only | Accepted | 2026-11-28 |
| [0010](0010-podman-not-docker.md) | Podman, not Docker | Accepted | 2026-11-28 |
| [0011](0011-basenative-is-the-shared-base.md) | BaseNative is the shared base, in this monorepo | Accepted | 2026-11-28 |
| [0012](0012-private-domain-passkey-owner-hub.md) | private.<domain> owner hub with a passkey, rpId = apex | Accepted | 2026-12-05 |
| [0013](0013-single-doppler-project-and-secrets-push.md) | One Doppler project, with GitHub Actions secret pushes | Accepted | 2026-12-05 |
| [0014](0014-node-26-lts-and-pnpm-12-pins.md) | Node 26 LTS and pnpm 12 pins | Accepted | 2026-12-05 |
| [0015](0015-per-app-boards-tpm-sem-and-meshq.md) | Per-app boards and briefs, TPM/SEM lanes, meshq as the claim queue | Accepted | 2026-12-05 |
| [0016](0016-repo-index-read-first.md) | repo-index is read first | Accepted | 2026-12-05 |
| [0017](0017-cloudflare-email-sending.md) | Cloudflare Email Sending instead of SendGrid | Accepted | 2026-12-05 |
| [0018](0018-local-models-first-for-routine-work.md) | Local models (Ollama / Hermes) first for routine agent work | Accepted | 2026-12-05 |
| [0019](0019-pending-business-worker-legacy-name.md) | The pending-business Worker keeps its legacy name | Accepted | 2026-12-05 |
