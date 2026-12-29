# Studio portfolio showcase (P1 candidate)

This is an opt-in, source-only design candidate. It does **not** change the
current D1 release, seed, live route, public prelaunch link policy, or sign-in
and consent behavior. All eleven public identities, including the studio, are represented in
portfolio-showcase.json. A project
description is not a statement of availability.

The generic BaseNative showcase hook renders the grouped cards from bounded
data and uses the existing decorative identity illustration and brand marks.
Neither a manifest nor a custom hostname can request the hook implicitly.
The host must inject a reviewed, per-identity public-origin allowlist independently
of editable portfolio data; without it, the grid is hidden. The hook rejects
unregistered marks, duplicate identities, non-HTTPS or unapproved origins,
and paths or query strings; it does not rely on a .com naming convention. No remote artwork, scripts, or screenshots are used.

Review the local specimen alongside the existing studio content. Next
integrate a validated portfolio section into the normal GreenPut owner
draft/preview/publish path (including explicit public origin policy and
preview filtering). Then the owner can review the exact copy and open only
the named public destinations in a distinct approved revision. This is not a
request to bypass that workflow or mutate the retained published revision.
Other product surfaces can reuse the same renderer and existing art rather
than fork the shell.

Focused verification:
node --test libs/basenative/test/portfolio-showcase.test.mjs libs/basenative/test/identity-art.test.mjs
