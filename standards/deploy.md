# Deploy

- **Build once:** `node tools/deploy/build-worker.mjs <app>` writes `dist/apps/<app>/index.js`
  (wrangler bundler, dry run, no credentials).
- **Deploy the same bytes:** `bash tools/deploy/deploy.sh <app> <staging|production> [--dry-run]`
  reads `apps/<app>/deploy.json` and runs `wrangler deploy --no-bundle`.
- `deploy.json`: `kind` (worker|pages), `config`, `artifact`, and `stages.{staging,production}`
  with `env`, `url` and optional `blocked` (a reason; the stage is skipped with a notice).
  `lighthouse` lists the paths for the post-deploy audit.
- **Skip unchanged:** CI deploys a stage only when the fingerprint of the built artifact and its
  config differs from the last successful deploy of that stage. Force with `force_deploy`,
  `[force-deploy]` or the `force-deploy` PR label. Details in `standards/ci.md`.
- **Order on first rollout:** `leads` (D1 migration first) -> each site's staging ->
  independent acceptance checks -> authorized production promotion -> independent
  production smoke. Record the candidate artifact, the observed version and bindings,
  the rollback version, the scope of synthetic role tests, and the desktop and mobile
  browser evidence for the affected pages. Owner feedback is optional. Record
  untested physical device or assistive technology compatibility separately.
  Obtain owner authorization for production and other actions required by [AGENTS.md](../AGENTS.md).
- **Cut-over for the six live sites** (greenput, pendingbusiness, basenative, t4bs,
  warrendugan, duganlabs):
  1. Put the existing site behind the coming-soon Worker's `UPSTREAM` binding so
     `private.<domain>` is served only through the shared owner passkey gate (no Cloudflare Access).
  2. Move the existing site's route to `private.<domain>` and verify it is protected.
  3. Remove `blocked` from the coming-soon app's production stage and deploy it to apex + www.
  4. Check DNS: the apex/www custom domains belong to the new Worker.
     Mail records (MX/SPF/DKIM) are never touched.
- **GreenPut:** only the marketing site moves. `app.`, `api.`, `demo.`, `brand.` and tenant
  subdomains stay public; reserve the tenant slug `private`.
- **PendingBusiness:** at `private.pendingbusiness.com`, keep `RP_ID = "pendingbusiness.com"`
  (existing passkeys stay valid) and set `RP_ORIGIN = "https://private.pendingbusiness.com"`.

## Naming (Cloudflare resources)

- Site Workers: `dl-<site>` (staging `dl-<site>-staging`); everything else `<app>-<purpose>`.
- **GreenPut-billed** resources live in the same DuganLabs account under a `gp-` prefix
  (`gp-<site>`, `gp-<site>-staging`) and carry the Nx tag `billing:greenput` in
  `project.json`. First one: `gp-hipowerinc` (was `dl-hipowerinc`).
- Renaming a Worker deploys a new script: CI moves its custom domains/routes to it, then the
  old script must be deleted by hand in Cloudflare once the new one serves its routes.
- `pending-business` keeps its legacy name until its secrets are re-wrapped into Doppler.
