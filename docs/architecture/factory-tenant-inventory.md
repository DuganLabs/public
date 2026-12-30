# Factory tenant inventory (T971006 / T971008 first slice)

The read-only inventory projects canonical hostname, role, registration and
capability intent directly from GreenPut's existing experience registry. It is
not a second hostname table, deploy manifest or entitlement database. CI or
an owner tool can render the same JSON without sourcing credentials:

    node tools/deploy/factory-inventory.mjs
    node tools/deploy/factory-inventory.mjs --snapshot /private/normalized-observations.json

Without an observation every edge status is unknown. A snapshot is an
operator-supplied array, one record per environment (production, staging,
preview, local or qa); an omitted environment stays unknown. Record only
allowlisted metadata. Example with entirely synthetic values:

    [
      {
        "environment": "preview",
        "observedOn": "2026-12-28",
        "routesComplete": false,
        "coveredZones": [],
        "bindingsComplete": false,
        "routes": [
          {"pattern": "example-game.pages.dev", "kind": "provider-host", "target": "example-game"}
        ],
        "bindings": [
          {"kind": "d1", "target": "example-game", "binding": "GAME_DB", "resourceRef": "synthetic-resource-1"}
        ]
      }
    ]

Use the environment verified by the inventory producer (not inferred from
a name or URL). Route kinds distinguish worker-route, worker-custom-domain,
pages-domain and provider-host. The producer must check the full requested
scope before setting either completeness flag. Negative route findings apply
only to explicitly covered zones; an absent row outside that scope, or in a
partial or unavailable inventory, is unknown, never a confirmed absence. Patterns
are normalized to hostname, hostname/*, hostname/path, or *.suffix/*;
strip a protocol only as part of a controlled normalization step. No
credential, DNS value, customer identity, contact data or opaque provider
resource ID is emitted by the inventory. Keep nonpublic inventory inputs
outside the repository. Resource references are account-scoped canonical
comparison identifiers; reuse the identical reference for the same
resource across environments. Comparing different kinds never establishes
an overlap.

## Interpret the evidence

- An exact mapping observed in control-plane metadata is not a DNS, TLS,
  reachability, effective dispatch or route-authorization proof. Path-only
  mappings (such as the old game owner path) and wildcard coverage cannot
  satisfy canonical role hosts. Overlapping mappings remain visible instead
  of choosing a winner.
- A missing explicit mapping in a complete supplied snapshot is a
  reconciliation finding, not a command to add DNS or activate a host.
- Comparing non-production bindings to the production reference catches
  shared test/production resources, even in partial input. No observed
  overlap is **not** a proof of isolation or permission for authenticated
  tests. The exact deployment and its data-flow/policy gates still apply.
- The pure builder accepts explicit, environment-scoped identity mapping
  evidence from a **trusted** caller. Root D1 tenant, optional GreenPut
  workspace UUID and optional contractor identifiers map to existing
  governance semantics without guessing from a slug or domain. Proposed,
  reviewed, revoked and unmapped do not authorize runtime access. The
  output omits all actual identifiers and record references. Durable
  revisions, rejection of stale approvals, independently authorized
  activation/rollback and actual deployed verification remain follow-ups.
- New tenant additions are inert checked data. They start owner-only and
  coming soon; no provider action or release is generated. The existing
  preparation service remains the only supported durable preview path.

This slice changes no runtime routes, DNS, credentials, binding assignments,
launch flags, CI dispatch or role access. It can be consumed by a later,
separately reviewed CI plan/apply workflow or the owner-only route matrix UI.
