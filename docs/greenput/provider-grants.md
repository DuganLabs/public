# Scoped provider grant reads

T276446's first-party workflow is implemented behind the existing private HiPowerInc administration gate, opt-in provider flag and exact primary-owner/business operator mapping. The currently verified business owner or administrator must remain linked to the authorized workspace and approved terms. Each read is limited to selected fields of one current ordinary grant and its exact purpose; Grant & Keep snapshots, revoked grants, expired grants, export and transfer are unavailable. Membership and relationship changes, revocation and rate limits fail closed and the read decision is audited without profile values.

PR #630 merged the route and source; exact main CI for ec2b32b103baa2566a6dc0ad0bd21ed9966d4cb7 passed. The synthetic verification exercises the actual Worker with separate in-process business and site fixtures, no real identities, and the existing LEADS service, including stale operator and withdrawal during terms lookup, malformed field lists and no disclosure after revocation. The browser suite uses JavaScript disabled, offline, keyboard-operated native forms at 320, 768 and 1440 CSS pixels in both themes.

    node --test services/tenant-site/test/provider-grants.test.mjs
    node --test services/tenant-site/test/provider-grants-browser.mjs

No live mapping, new provider, role grant, data, deployment, notification or policy approval is established by this implementation evidence. The feature's release and real identity authorization remain separately gated.
