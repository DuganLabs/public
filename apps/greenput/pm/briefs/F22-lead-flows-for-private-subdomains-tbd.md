# F22 — Lead flows for private subdomains (TBD)

- status: idea
- owner: tpm
- tier: 0
- worker: CAO +1
- epic: E14
- cards: T24
- priority: P3
- size: M
- after: F19, F21
- regulation: TBD per flow (TCPA if phone, CAN-SPAM if email)
- lawyer_review: TBD
- source: Chief, 2026-12-05 (the owner's direction: email subscribe as the basic GreenPut flow)
- prs: 

## Problem

Which private apps need intake beyond the public email signup? An invitation request and a subscription serve different purposes. Joining a waitlist grants no account or product access.

## Users

Owners of the private apps; invited users.

## Outcome

Chief decides whether any private app needs a new flow. The current recommendation is to retain the existing paths. No app specifies a separate invitation request, intended recipient or follow-up yet.

## Scope

In: an inventory of private-subdomain intake points and a flow type proposed for each.
Out: building anything until Chief prioritizes it.

## Acceptance criteria

- [x] Inventory the private hosts and propose a flow type or no additional intake for each.
- [ ] Chief selects any flow to plan and identifies who submits it, who receives it and what happens next.

## Private intake inventory

Source review at `25dcf2b0` covers the [11 private host handlers](../../../../services/tenant-site/src/private-hosts.js) and [owner mounts](../../../../docs/architecture/ecosystem.md). All 11 hubs link to existing leads. Viewing leads, publishing, sign-in and invitation acceptance are separate from collecting a lead.

| Private host | Intake in source | Recommendation |
| --- | --- | --- |
| `private.hipowerinc.com` | The [pilot](../../../../services/tenant-site/tenants/hipowerinc/content.json) exposes `/lead-form` to the owner. [POST `/api/lead`](../../../../libs/greenput/src/site.js) sends a service inquiry through the LEADS binding with separate optional SMS consent. | Keep the owner-entered service inquiry distinct from apex email signup. |
| `private.greenput.com` | The owner gate forwards `/contact` to the marketing Worker. Its [contact handler](../../../greenput-platform/workspace/apps/marketing/src/worker/contact.ts) records a website lead in the GreenPut workspace. | Keep this as a contact inquiry. Do not subscribe the sender or create another lead. |
| `private.pendingbusiness.com` | The product checks invited membership. [T9 / #313](../../../pendingbusiness/pm/cards/T9.md) retired the separate `/api/waitlist` path that #133 had routed through dl-leads. | Use the apex email waitlist. Keep membership approval separate. |
| `private.t4bs.com` | [Phrase submissions](../../../t4bs/private/functions/api/submit.js) go to moderation. [Waitlist review](../../../../services/tenant-site/src/t4bs-waitlist.js) and [invitation acceptance](../../../../services/tenant-site/src/t4bs-enrollment.js) run on separate hosts. | Use the apex email waitlist. Keep player invitations separate. |
| `private.duganlabs.com`, `private.warrendugan.com` | Portfolio, reporting and legacy sites. The [legacy contact page](../../../warrendugan/private/pages/contact.html) links to the apex. | No additional private intake. |
| `private.basenative.com`, `private.boxsized.com`, `private.theduganhouse.com`, `private.visitnorthwood.com`, `private.warrenmd.com` | Owner hubs and BaseNative documentation. No private lead form specified. | No additional private intake. |

PendingBusiness and T4BS mount the hub at `/owner`. [Mount handling](../../../../libs/basenative/src/site.js) maps `/owner/api/lead` to the shared signup handler. Neither hub advertises a separate waitlist form.

[Synthetic Worker tests](../../../../services/tenant-site/test/wave2-private.test.mjs) check the hub links and the gate in front of the marketing binding. [Lead-flow tests](../../../../libs/greenput/test/lead-flow.test.mjs) exercise the pilot with a fake lead store. These checks make no claim about live delivery.

## Metrics

TBD.

## Links

- Epic: pm/EPICS.md
- Depends on F19, F21 and E3 (owner area on private subdomains).
