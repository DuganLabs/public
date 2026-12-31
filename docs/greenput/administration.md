# GreenPut administration and membership

The Business portal is the starting point. Preserve the existing private console and deep links until the replacement has hosted acceptance for each operation. No role, trial, account or provider setting is provisioned by deploying this code.

## Choose the scope

| Settings | Authority and records |
| --- | --- |
| Workspace, Branding and Team | One business, its users, services, scheduling, customer records and wildcard microsite. `users.workspace_id` is the direct team. `user_workspaces` separately controls the switcher. Check both before considering consolidation. Team supports tech, office, admin and owner. Tech is the default. Only owners may invite owners or change roles. Reissue must match the saved role. |
| Sites | A verified direct workspace owner plus a current, reviewed per-domain management grant. The editor checks the private origin, registered domain passkey subject, exact tenant and write entitlement. Each site owns its own hosts, content, theme and revision history. |
| Platform | A separate administrator identity in `admin_users`. The new summary checks both sessions, the live administrator, portal origin and a 15-minute confirmation bound to the business session. Step up on the existing private origin. No new passkey origin. An existing admin cookie alone cannot open this view. The directory includes demo rows. Totals exclude the reserved reference workspace by seed identifier and slug. Remaining activity includes unclassified records. Job value, successful customer payments, pending fees and paid fees are separate. Unknown values stay unknown. |
| Product membership | A verified consumer identity and a live membership for the exact site, scoped to the relevant host. A customer record, lead, sign-up, workspace membership, site publication grant or platform session alone confers no product role. |

[Site management](../architecture/greenput-site-management.md) covers the serving directory. The private hub lists navigation targets from configuration, independently of access. The platform directory lists business records. Neither is an authorization check for editing a site.

## Product decisions

Derived from [the registry](../../libs/greenput/src/experiences.js), [assignment policy](../../libs/greenput/src/delegation.js) and [registration handlers](../../services/tenant-site/src/registration-routes.js). All private owner hubs retain their existing login. A role in a schema or a reserved hostname alone never enables enrollment.

| Domain | Central registration | Other boundaries |
| --- | --- | --- |
| basenative.com | Invite-only developer | Administrator assignment has its own owner review. The administrator handoff does not enroll a developer or publish. Verify the developer journey separately. |
| boxsized.com | Owner only | Editorial and subscriber features do not make admin or consumer invitable. |
| duganlabs.com | Owner only | Portfolio and operations access stay separate from the workspace of the same name. |
| greenput.com | Owner only | The provider app, platform administrator and consumer portal each authenticate separately. |
| hipowerinc.com | Owner only | Business project support does not expose employee or contributor invitations. |
| pendingbusiness.com | Owner only | The private application separately checks an active invited member and that member's own user row. |
| t4bs.com | Invite-only player | Assigned product admin can review players. Native game user, moderator and admin roles are separate. A player has no staff role. |
| theduganhouse.com | Owner only | Private household records and projects stay behind the owner check. |
| visitnorthwood.com | Owner only | Editorial, directory and events are capabilities. |
| warrendugan.com | Owner only | Inquiries confer no account access. |
| warrenmd.com | Owner only | Archive access remains restricted. |

## Owner email verification

The authenticated `POST /api/auth/email/send-verification` uses the signed-in provider's address. During private rollout only development creates a local preview. Production returns `sent: false` even with a sender configured. A passkey sign-in alone cannot verify that address. The portal's `/verify-email` page submits an existing token to `GET /api/auth/email/verify`. Check migration 047 and the current account address before enabling issuance.

### One owner, one request

The [isolated journey](../../services/tenant-site/test/site-management.spec.mjs) exercises a separate, disabled-by-default path. In Settings → Sites, an eligible owner sees the account address and chooses **Send verification code**. Opening the page or checking status cannot send mail. The owner enters the 12-character code in the same account. A checked address can still have zero sites. Verification never establishes product membership, publishing rights or billing eligibility.

1. Before activation, obtain an explicit decision for one transactional message from the existing GreenPut sender to the exact current workspace owner's address. Verify the signed-in owner, current direct role, API and portal origins, approved builds, rollback versions, migration 047 and the user activity table. Confirm the existing [Cloudflare Email binding](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/) allows the sender, the sending domain is ready, quota and cost permit the request, and suppression and bounce handling are healthy. Preserve the existing sender controls. A signup receipt or a waitlist code proves nothing about a workspace account.
2. No live configuration ships here. A separately reviewed release must restrict API `OWNER_VERIFICATION` to `gp-tenant-site.OwnerVerification` only. Keep the directory and grants services unchanged. In approved private configuration, pin `OWNER_EMAIL_SCOPE` on the sending Worker to a JSON string containing a unique `approvalId` (8–64 letters, digits, hyphens or underscores), `emailSha256` (lowercase SHA-256 hex of the exact UTF-8 address) and short `expiresAt` (epoch milliseconds). API `OWNER_EMAIL_PILOT` needs that same scope plus exact `userId` and `workspaceId`. Keep all values out of source and logs. Allow more than 15 minutes for redemption. Remove both settings and disconnect the dedicated binding to stop the pilot.
3. The authenticated `POST /api/auth/email/owner-verification` reserves the request before transport. One attempt spends the approval, including on an uncertain result. The owner has a 15-minute cooldown across approvals. The sender uses only the fixed [verification message](../../libs/greenput/src/email-template.js), the existing transactional mailer and a required explicit clearance from global suppression. No waitlist mutation, promotional content, recovery link, SMS, provider switch or fallback. A provider message ID indicates acceptance only.
4. Check the request receipt and activity outcomes. The code expires in 15 minutes and cannot be used at the public verification URL. Allow five attempts in that window. The API verifies the current owner and address in the single-use transaction. Never set a verification date manually. Confirm the result in Sites and review the exact domain association separately. Retain the receipt and stop on uncertainty. Require fresh review for any repeat.

## Activation order

1. Confirm the intended workspace, current verified owner, administrator and independent product owner. Preserve passkeys. Verify production host routing, TLS, the exact approved artifact and rollback version before changing anything. Keep the existing entry points until the new private step-up and denial paths pass hosted checks.
2. For a single-site directory pilot, apply GreenPut 062 under data approval and bind API `SITE_DIRECTORY` to `gp-tenant-site.SiteDirectory`. Review the exact workspace ID, direct user ID, tenant ID, site ID, apex, owner subject and expiry. Keep DNS planning off. Verify the owner's listing and an unrelated account's denial. An entry here needs separate review before enabling the reciprocal publishing binding.
3. For editing, verify revision triggers and dl-leads 0028, check write eligibility, bind `SITE_GRANTS` to `greenput-api.PublicationGrants`, then sign in at the specific private domain. Check revocation. Content publication, public launch and DNS are separate decisions.
4. Verify the consumer schema (048, 050, 053), account issuer, registration and product routes, verified identity, DB/session bindings, invitation and handoff material, eligibility checks and product flags. Require a reviewed invitation authority independent of publishing. Production has no rehearsal endpoint. The [isolated adapter](../../services/tenant-site/test/member-rehearsal.mjs) exercises a single verified recipient and a local inbox. Hosted work still needs a durable scoped review, atomic replacement with replay protection, delivery controls and a current owner decision. Retain audit history. Never treat provider acceptance as enrollment.
5. **Alias checkpoint** — Once the preceding membership checks pass, ask the owner for exactly one newly verified T4BS player alias and separate authorization for one invitation. Use one unique address and distinct subject per site and role. Never normalize away dots or tags or infer authority from a forwarding address. Use separate browser profiles. Test expiry, replacement, refusal on the old code, acceptance at the account issuer, access at the play host, denial at administration and another product, then end membership and confirm denial with the receipt retained. Only then evaluate BaseNative developer and separately scoped workspace tech, office and admin personas. Never bulk-provision owners. Record no live aliases here.

Team invitations have a different contract. Link claim and current credential observation are separate from durable enrollment. Track durable revoke, activation and notification work in [T971002](../../apps/greenput/pm/cards/T971002.md). SMS remains blocked.

## Internal branding QA

An approved, expiring Worker configuration `INTERNAL_QA_BRANDING` contains the exact internal workspace ID, slug, verified owner ID, approval ID and expiry (epoch milliseconds). Keep the values outside source. Require a reviewed release through the existing pipeline. Do not change the subscription, grant ownership or mark an account verified. No configuration is shipped. The Platform view performs a read-only eligibility check for the current business session. Verify it before an authorized save.

Only the canonical Branding PATCH for an expired trial can use this scope. The API rechecks the owner, verification, expiry, absence of subscriptions and provider links, and excludes the demo in the audited transaction. It accepts colors, local font and email footer only. These fields can affect the workspace microsite. Remove configuration or allow it to expire to revoke. This changes no general billing decision. Use isolated synthetic stores and provider doubles for booking and messaging. Never route the pilot to live SMS, calls, email, credits, top-ups or charges.

## Reproduce offline

Build the nested platform and run its API and platform tests with Nx. From the root run `pnpm exec nx run tenant-site-worker:commercial-journey` with `SITE_BROWSER=1` and `VISUAL_QA_BROWSER_CHANNEL=chrome`. The compiled portal, isolated SQLite databases, virtual credentials and intercepted requests exercise both themes at desktop and phone widths. This proves local behavior only.
