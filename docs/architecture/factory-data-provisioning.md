# Inert data-only provisioning (T971008 first slice)

The future authenticated factory UI can use `proposeFactoryTenant(fields, options)`
from `@duganlabs/greenput/factory-provision`. This is a pure preparation adapter,
not a new HTTP route. It reuses T364361's normalization, brand/manifest compiler,
in-memory GreenPut onboarding store and exact canonical factory registry.
The existing owner route now calls the same draft generator without changing
its stored manifest shape, reviewed revision lock or authorization.

Input: slug, domain, name, primary brand color, headline and summary; options:
a registered `basic`, `editorial` or `commercial` profile, independently
supplied previously prepared candidate definitions, and an optional prior
site revision reference. No provider URL, data source, tenant/workspace ID,
readiness claim, publication flag, role grant or activation option is accepted.
A returned proposal includes the BaseNative manifest, intent, canonical host
roles, default-off operations, unknown identity, unverified readiness and
deterministic SHA-256 content reference. A revision change requires a new
reference; a rollback packet only describes discarding the unactivated draft
or proposing a previously reviewed draft. A caller-supplied revision or digest
does not verify that prior content exists or was reviewed.

Two unknown synthetic product definitions (editorial and commercial, including
a non-.com domain) can use the same adapter; no new repository, folder, Worker,
bindings or environment is needed. The fixtures run without external APIs.

Remaining: authenticated UI integration for profile and revision receipt,
authoritative lookups and stale-write checks in the durable preparation store,
exact review/role proof, isolated staging and separate approved provider CI
apply/activation/rollback. The adapter neither publishes nor writes to the
durable store. Actual tenant registration, identity and lead/billing remain off.
