# F29 — Worker and Pages naming convention: live renames, each with rollback

- status: proposed
- owner: tpm
- tier: 3
- worker: CTO +1
- epic: E12
- cards: T48, T49, T50, T51, T52, T53, T605044
- priority: P2
- size: L
- after: F27, F28
- live_state: yes
- source: Chief, 2026-12-05 (the owner's direction: one directory per product)
- prs: 

## Problem

Live names mix `dl-`, `gp-` and no prefix. Renaming a Worker in Cloudflare is not a rename: it creates a new Worker, and the routes, service bindings (every site's `LEADS` binds `dl-leads`), D1 bindings, Doppler configs, secrets-push targets, deploy.json targets, Access apps and Terraform all have to follow it.

## Users

CTO (Cloudflare), CAO, SEM; site visitors (no downtime).

## Outcome

Every live Worker and Pages project matches the F26 rule. Each rename is its own card, done blue/green: the new name is deployed next to the old one, traffic is moved, the old one is kept for a rollback window, and it is deleted only with the owner's yes.

## Scope

In, as separate cards, each with a rollback plan:
- T48: inventory of live names (Workers, Pages, routes, service and D1 bindings, Doppler configs, secrets-push targets, deploy.json, Access, Terraform), with owner sign-off.
- T49: dl-leads and every LEADS service binding, plus staging.
- T50: site Workers (`dl-*`, `gp-hipowerinc`) and their routes.
- T51: product Workers (`t4bs`, `greenput-api`, `basenative-worker`, `duganlabs-private`), with `pending-business` excluded under its ADR exception.
- T52: Doppler config names, `tools/deploy/push-runtime-secrets.sh` targets, `.github/workflows/secrets-push.yml` and `tools/secrets` manifest.
- T53: Terraform and Access app names and the old-Worker cleanup.
Out: path moves (F27).

Decision: ADR 0009 D2 and D3 (Chief sign-off relayed by SEM, 2026-12-14): live Worker renames stay deferred, including T48-T53 and dl-* to gp-* under ADR 0008. Each existing Worker keeps its name; new Workers use no prefix. dl-leads stays as a documented exception (T605044), revisited alongside T48-T53. All of these cards are post-customers Backlog.

## Acceptance criteria

- [ ] No live rename starts before F27 and F28 are done and the inventory (T48) is signed off.
- [ ] Each card deploys the new Worker beside the old one, moves routes and bindings, verifies with a smoke test (lead submit, passkey login, /pm), and keeps the old Worker deployable for a rollback window of 7 days or more.
- [ ] Rollback for each card is written down before it starts: move routes and bindings back, then redeploy the old name from the last tag.
- [ ] Secrets move only through Doppler and `push-runtime-secrets.sh`, and the drift check stays green throughout.
- [ ] DNS, Access, Doppler, `terraform apply` and deleting an old Worker each need the owner's explicit yes (AGENTS.md rule 4).
- [ ] No D1 database is renamed or recreated. Only binding names may change, and data never moves.

## Metrics

Live names that match the rule; downtime minutes during renames (target 0); rollbacks used.

## Links

- Epic: pm/EPICS.md
- Depends on: F26, F27, F28; infra/cloudflare (Terraform), tools/deploy, tools/secrets, .github/workflows/secrets-push.yml, every wrangler.toml and deploy.json.
