# Studio portfolio showcase (P1 candidate)

This is an opt-in, source-only design candidate. It does **not** change the
current D1 release, seed, live route, public prelaunch link policy, or sign-in
and consent behavior. The ten fixed public sibling apexes are cataloged in
portfolio-showcase.json; the studio itself is the eleventh identity. A project
description is not a statement of availability.

The generic BaseNative showcase hook renders the grouped cards from bounded
data and uses the existing decorative identity illustration and brand marks.
Neither a manifest nor a custom hostname can request the hook implicitly.
The hook refuses unregistered marks, duplicate identities, arbitrary origins,
private and app paths. No remote artwork, scripts, or screenshots are used.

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
