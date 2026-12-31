# DuganLabs

Every Dugan Labs domain lives here as `apps/<domain>` and runs on Cloudflare Workers:
greenput, pendingbusiness, basenative, t4bs, warrendugan, duganlabs, boxsized,
hipowerinc, theduganhouse, visitnorthwood and warrenmd.
The repo also holds the shared site libraries (`libs/basenative`, `libs/greenput`), the lead store
(`services/leads`), and the standards and control plane for all of them.

- **Map:** [repo-index/INDEX.md](repo-index/INDEX.md) (read this first; regenerate with `pnpm repo-index`)
- **Rules:** [AGENTS.md](AGENTS.md) and [standards/](standards/README.md)
- [GreenPut market research](docs/greenput/research/README.md) — source notes and hypotheses for owner review
- **Local tenant testing** — [Run GreenPut in a Codex worktree](services/tenant-site/README.md#local-browser-testing)
- **CI/CD:** [.github/workflows/ci.yml](.github/workflows/ci.yml): Nx affected, build once,
  staging -> production
- **Infra:** [infra/cloudflare](infra/cloudflare) (Access, Turnstile, D1)

BaseNative's source lives here too, in [apps/basenative-framework](apps/basenative-framework);
its packages are published to npm under [`@basenative`](https://www.npmjs.com/org/basenative).
The website is `apps/basenative`.

Licensed under [Apache-2.0](LICENSE) (see [ADR 0003](docs/adr/0003-licensing.md)).

This repository is public. It contains no secrets and no personal data.
Found a security issue? Use GitHub's private vulnerability reporting on this repo.
