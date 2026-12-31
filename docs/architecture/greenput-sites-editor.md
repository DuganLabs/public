# Create and manage a website in GreenPut

## Owner journey

1. Sign in as an invited workspace owner. During private rollout `/onboarding` only resumes pending credential setup. The API rejects public self-registration. A new business needs an approved workspace and separate owner email verification. Production verification delivery is disabled pending [review](../greenput/administration.md#owner-email-verification). A verified trial owner can prepare a site without a card, scheduling or service setup.
2. In [Settings → Sites](https://app.greenput.com/settings?tab=sites), open **Create a website**. Choose purpose, domain and brand, then save a proposal. The proposed address remains unserved. A booking purpose describes intent only. Use Settings → Services to select a shared offering and set provider pricing and availability.
3. An operator must independently verify the business, domain and aliases, DNS, TLS, routing, consent and requested capabilities. The offline `provisionReviewedSite` operation matches the exact workspace, slug, purpose, digest and revision and creates a private site. It cannot issue an owner grant. There is no self-service verification or production provisioning writer here.
4. Select a linked site. Review the domain inventory, app paths, policy-only entries, catalog TLS and historical deployment evidence. A recent deployment receipt alone cannot establish live host or content parity. A separate, current domain review must allow workspace editing. Specialized owner apps retain their existing mounts and authentication.
5. Edit the homepage, brand, navigation, information pages or a blog post. Review the exact saved version in **Readiness and publication** at phone and full width. Links and submissions are disabled in the sandbox. Each edit invalidates the previous approval.
6. Confirm the exact domain for each step. Approve a draft, then publish it. This selects the marketing revision. On an already public marketing site publication changes what visitors see immediately. While private or coming soon the marketing revision stays hidden. **Go live** exposes the selected publication. **Show coming soon** selects the existing signup. **Make private** withholds public requests. A restore selects an earlier published revision and resets the editing baseline, preserving visibility and immutable history.

## External template authoring

A person, editor, CLI or model can produce this document. Use **Import a template → View JSON schema** to obtain the version 1 schema from [BaseNative](../../libs/basenative/src/site-document.js). Upload JSON or paste it into the form. A valid import saves only a draft. This example assumes reviewed email intake with double opt-in.

```json
{
  "schemaVersion": 1,
  "template": "LandingPage",
  "lang": "fr",
  "title": "Atelier",
  "description": "Bienvenue",
  "sections": [
    {"type": "hero", "props": {"headline": "Atelier électrique", "subheadline": "Sur rendez-vous"}},
    {"type": "lead-capture-form", "props": {"module": "intake", "submitLabel": "Prévenez-moi"}}
  ]
}
```

The first section must be a hero. Each section may occur once. Optional points-grid items have title and body. Unknown fields such as `locale` and `sections[1].props.ctaLabel` receive field errors. The language and CTA come from the document. Approved legal and consent copy stays under server control and needs a separate language review. The server preserves the signup policy and resolves the logical intake reference within this site. There are no author-supplied service URLs, executable hooks, tenant identifiers, credentials, custom CSS or raw HTML slots. Never include secrets or personal data in copy.

This is a narrow external profile of the existing trusted SiteManifest. Tokens, primitives, composites, layouts, template registry and compiler belong to BaseNative. GreenPut owns approved artwork, business data, module eligibility, content and releases. New asset uploads, arbitrary layout selection, general MCP publishing and private application design are outside this profile. Keep the existing visual Builder and Playground until a separately approved transition.

## Runtime and recovery

The [workspace API](../../apps/greenput-platform/workspace/apps/api/src/routes/sites.ts) uses the session and workspace to select grants. GET and POST `/api/sites/prepare` read pending proposals and save preparations. GET and POST `/api/sites/:site/editor` read and change the selected site through the [named Worker binding](../../services/tenant-site/src/workspace-sites.js). Only a verified owner with a live grant, matching enrolled key, exact host mapping and an unexpired editor review can edit. Publication additionally needs release authority and readiness. Never infer them from a redirect plan, email address, hostname or observed deployment.

Follow the [activation checklist](greenput-site-management.md#activation-and-rollback-checklist) first. Apply reviewed dl-leads migration 0029 after 0028 and the separate GreenPut management migration 062. Existing sites default to unchanged behavior. No migration writes a grant, release approval, or site review. Confirm the reciprocal bindings, migration ledger, owner verification and scope independently. Keep the legacy single custom hostname until host and route parity is confirmed. Do not transfer ownership or change DNS during activation.

The existing tenant_site_configs store holds immutable drafts and publications. The generation guard rejects stale commands. Each reviewed change records generation, review reference, time and resulting pointers in tenant_site_receipts. Verify only the intended host changed. On drift stop edits, revoke the affected authority through the approved process and preserve history. Before reverting to an older Worker that cannot enforce managed privacy, ensure the host is withheld at routing. Never restore a legacy build over a newly private site without that check.

## Acceptance

Build the platform in its workspace with `pnpm exec nx run platform:build`. At root run `pnpm exec nx run tenant-site-worker:commercial-journey --skip-nx-cache` with EDITOR_BROWSER, SITE_BROWSER and VERTICAL_BROWSER set to 1 and VISUAL_QA_BROWSER_CHANNEL set to chrome. [Two synthetic sites](../../services/tenant-site/test/_sites-journey.mjs) exercise the compiled app and real dispatchers against isolated stores. Test delivery and challenge adapters cannot contact users. The trade owner sees qualification, price and available times. A separate in-memory contract check takes the same version pair, answers, price and time through the booking engine with synthetic form consent. It verifies refusal without billing readiness, one three-hour reservation, rejection of a duplicate, one pending fee and no payment. This does not establish a consumer grant or a connected website booking journey. A guest cannot commit a booking.

Production acceptance requires the verified owner to see the expected inventory in the hosted app, followed by a separately authorized nonpublic rehearsal on a named host. Record deployment, approved content revision and actual response separately. Do not use a fixture identity, send mail or launch a customer site for this check.
