# Managing BaseNative sites from GreenPut

**Local source candidate. Hosted acceptance is pending.** The
[routing audit](greenput-site-routing.md) records the production evidence
for the [product factory plan](product-factory-plan.md). This change adds
one workspace-to-many-sites management path. See [administration and membership](../greenput/administration.md) for the role matrix and activation order. It creates no accounts,
permissions, DNS records, production bindings or deployments.

The [workspace site editor](greenput-sites-editor.md) adds a separate reviewed path for proposals, in-app revisions, visibility and rollback. A management grant alone still cannot launch anything. The private-domain controls below retain their original release requirements.

## Where a change belongs

| Owner action | Authority and result |
| --- | --- |
| Settings → Branding | A workspace owner or administrator saves colors, local font and email footer to `greenput.branding` by workspace ID. The API rechecks the role, writes an audit event with the update and returns the stored row. The form confirms the result or keeps unsaved edits with the error. |
| Visit a workspace microsite | `greenput-tenant` reads public color and font tokens for the resolved workspace on the wildcard or active custom hostname. HTML revalidates on reload. A named GreenPut redirect takes precedence over the wildcard, even if its label matches the workspace slug. |
| Settings → Sites | [GET /api/sites](../../apps/greenput-platform/workspace/apps/api/src/routes/sites.ts) lists only reviewed sites belonging to this verified workspace owner. [SiteDirectory](../../services/tenant-site/src/site-directory.js) checks the actual tenant, public apex and private host against the serving store. The picker separates catalog TLS, policy-only hosts, public visibility, draft approval and the marketing pointer. Missing or conflicting mappings are withheld. |
| Open site editor | The selected private site requires a passkey for its own domain. The app sends no workspace cookie, credential or bearer token to the editor. A safe return URL reselects an authorized site. PendingBusiness and T4BS use `/owner/publish`. Other domains use `/publish`. |
| Save brand or build a page | [The editor](../../services/tenant-site/src/publication.js) saves a new immutable revision in `dl-leads`. Edit the site's display name, primary color and home copy. Add or edit BaseNative information pages at `/pages/<slug>` with a heading, summary and up to three highlights. Article tools follow the existing editorial policy. Site identity, artwork, legal text, consent, host roles and app permissions remain protected. |
| Preview, approve, publish, restore | The private preview is bound to the current draft. Approval applies to one generation. An edit invalidates it. Publishing while coming soon selects the marketing revision and keeps signup visible. Restoring a previously published marketing revision changes the whole site revision. The workspace grant cannot launch, pause or change a live release. |
| Plan a subdomain | A separately allowed owner can save one versioned public redirect proposal per grant under the site's apex outside the GreenPut wildcard. Known policy and catalog hosts are reserved. No DNS, certificate or serving change occurs. Existing custom-hostname onboarding for a workspace remains staff-assisted. |

Previously the workspace form did not report failed saves reliably and
the wildcard renderer ignored saved branding. The separate named-site
renderer reads a BaseNative manifest. Editing a microsite cannot update
an apex, a proxied product application, a passkey policy or a brand asset.
The published framework Builder and the private Studio directory cannot
supply those permissions either. No new application folder is needed.

## Identity and configuration boundaries

The business portal uses its existing `gp_session` and the user's direct
workspace ID. The multi-workspace router is not mounted in the current
[API dispatcher](../../apps/greenput-platform/workspace/apps/api/src/index.ts).
Consumer memberships, platform administration, product roles and commercial
mappings each have separate purposes. None substitutes for a site grant.
Do not infer a link from a matching name, email, account, slug or host.

The [empty management schema](../../apps/greenput-platform/workspace/migrations/062-site-management.sql)
assigns a reviewed workspace and user to one exact tenant ID, site ID,
apex and domain-bound owner subject. Repeat for each approved site under
the same workspace. The service accepts one current mapping per owner
and site and one current mapping per tenant and subject. Revoke a prior
record before replacing it. Preserve the review and expiry times in epoch
milliseconds and keep all operator and credential details outside this repo.
There is no browser endpoint to issue a grant.

Only a successful owner assertion on the exact private HTTPS origin adds
the management claim to the signed owner session. Derive the reviewed
subject using [passkeySubject](../../libs/basenative/src/auth/webauthn.js)
with that origin, the apex RP ID and the enrolled credential ID within the
trusted enrollment boundary. An old session needs a fresh sign-in. For
each private operation the Worker checks the session, present enrollment,
current site mapping and active catalog TLS. The named grant service checks
the exact subject and origin, verification, current owner role, workspace,
expiry, revocation and billing eligibility. Unavailable checks deny access.
Changing a CRM role, removing a key or revoking a grant takes effect at
the next check. There is no fallback to broad owner rights on refusal.

## Reviewed connections for the first release

Use the [schema workflow](../../.github/workflows/production-schema.yml) on the reviewed main commit. Select `rehearse-sites-0028-062` for the existing isolated stores. Require its successful first attempt and the digest of the matching rehearsal receipt for `apply-sites-0028-062`. Pass the current shared Worker, API and portal version IDs in order as the comma-separated `site_versions`. This applies only 0028 and 062 and records each ledger entry. It requires the reviewed serving versions, the original revision triggers, both expected ledgers and recovery bookmarks. A partial state needs separate reconciliation. Never reset either store to repeat a rehearsal.

Use the [verified build workflow](../../.github/workflows/promote.yml) with the successful production schema run ID in `site_schema_run` and the [exact serving pins](../../tools/deploy/site-connections.mjs) and matching first-attempt build archives. This is a one-time configuration change for the two already serving modules including #860. First attach the directory to the API. Confirm protected access, then attach the grants service to the tenant Worker. Both operations require an empty management schema and absent legacy launch controls. Recheck each version and named service after promotion. Ordinary releases leave the input empty and inherit existing bindings. For recovery restore the pinned Worker versions in reverse order and retain the additive schema. Do not create grants, edit records, send mail or enable DNS during these operations.

After a shared Worker postcheck rollback, confirm the previous serving ID, the failed candidate ID and the prior deployment. A reviewed retry uses the same source and exact named binding, verifies the full inherited resources and starts a new preflight and postcheck. Reuse the first recorded production schema application only if its migration and schema controls remain identical on the descendant release commit and both live schemas still pass every check. Never replay DDL or reuse an earlier public check receipt.

## Activation and rollback checklist

Each production data or infrastructure change requires its own approved
scope. The following is a release sequence, with no production commands.

1. **Confirm deployment and isolate rehearsal.** Recheck the audit against
   the target routes and active versions. Record previous artifacts and
   recovery points in the private release record. Use isolated stores and
   synthetic accounts. The public staging preview cannot test passkeys.
   Keep the production origin checks and empty staging bindings intact.
   A hosted rehearsal needs a reviewed isolated app/API origin pair,
   CSP, CORS and exact private RP routes before enabling this path there.
2. **Check schemas before connecting services.** Verify the 0024 revision
   columns and triggers and the [0028 approval column](../../services/leads/migrations/0028_tenant_publication_approval.sql)
   on the site database. Check migration history before applying a missing
   migration once. Verify workspace branding, the activity log and 062
   on the matching GreenPut store. Inspect schema and aggregate counts
   only. Confirm the new grant table starts empty. Keep grants separate
   from migration and seed scripts.
3. **Publish inactive code first.** Build the shared BaseNative and GreenPut
   libraries, tenant Worker, platform API, wildcard Worker and app Pages
   through their existing lanes. Rebuild the API when the root experience
   registry changes so new workspace labels respect all reserved aliases.
   Confirm both named entry points exist before wiring either service.
   Neither is a public route.
4. **Bind the two services in the same environment.** The commented
   production examples are in [API Wrangler](../../apps/greenput-platform/workspace/apps/api/wrangler.toml)
   and [site Wrangler](../../services/tenant-site/wrangler.toml).
   `greenput-api.SITE_DIRECTORY` targets `gp-tenant-site.SiteDirectory`.
   `gp-tenant-site.SITE_GRANTS` targets `greenput-api.PublicationGrants`.
   Connect the directory first. Confirm an unlinked owner sees no sites
   and a disconnected service gives an explicit error. The grant binding
   selects scoped authorization across the Worker. Do not replace an
   active legacy launch workflow without a separately reviewed release path.
5. **Verify identity and entitlements independently.** Confirm the intended
   owner and workspace through the established verification process.
   Reconcile the billing write gate separately. Never mark verification or
   payment complete from a slug match. Review one grant per selected site
   against the enrolled domain key and the serving catalog. Keep DNS
   planning off unless specifically approved.
6. **Pilot two different mounts.** Start at `app.greenput.com/settings?tab=sites`.
   Check healthy and denied users, two independent drafts, new pages,
   reloads, preview, approval, publication and a single-site restore.
   Confirm signup is still visible on both apexes and redirects still
   resolve. Revoke one grant and confirm its next request fails while
   the second site continues working. Expand only after recording proof
   for each site and host. Keep private applications, Access, billing and
   messaging outside this workflow.
7. **Review public release separately.** The existing singleton
   `TENANT_PUBLICATION_SITE` and `TENANT_LAUNCH_SITE` gates still protect
   launch-related behavior. A public information page also requires
   `TENANT_PAGES_SITE` for that exact registered site, an intact active
   marketing revision on the apex and a completed launch. The household
   public gate stays closed to this feature. Concurrent live marketing
   updates need a separately reviewed per-site release policy before
   replacing these controls.
8. **Review each DNS proposal outside the editor.** Check zone ownership,
   exact and wildcard records, existing Pages and Worker bindings, redirects,
   certificate coverage and private-path isolation. Record the prior state
   and approved target. Provision through the existing provider process
   only with explicit authorization. Verify DNS, TLS and unsigned routing
   independently before treating the hostname as active.

For recovery, revoke the affected grant and check denial on the next
request. Restore a known approved revision using an authorized operator
if needed. For a broader rollback, disable directory access, restore the
prior app and Worker artifacts and detach both bindings before retiring
their named exports. Confirm any legacy release controls stay disabled
unless explicitly approved. Retain revisions, grants and audit history.
DNS recovery follows the separately approved provider plan.

## Reproducible local proof

Run `pnpm exec nx run tenant-site-worker:commercial-journey` from the root.
The [site management suite](../../services/tenant-site/test/site-management.spec.mjs)
uses the actual dispatchers, two independent SQLite fixtures and synthetic
sessions. It checks all eleven owner mounts, isolated revisions, stale
forms, wrong origins, revoked grants, invalid mappings and inert DNS plans.

For the offline browser variant first run `pnpm exec nx run platform:build`
in `apps/greenput-platform/workspace`. Repeat the root journey target with
`SITE_BROWSER=1` and `VISUAL_QA_BROWSER_CHANNEL=chrome`. The compiled app
uses intercepted requests, a synthetic business session and a virtual
domain passkey. Review mobile and desktop screenshots in both themes.
A hosted owner login and production publication remain separate acceptance
steps.

Further work includes reviewed logo and asset management, more BaseNative
sections and navigation controls, supported private application theming,
domain provisioning with provider receipts, and a hosted onboarding and
revocation workflow. A proposed redirect is never proof of a live hostname.
