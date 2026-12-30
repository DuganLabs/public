# Experience Intelligence: synthetic HiPower proof

The [operational log review](experience-operations.md) is the separate source of production diagnostic evidence. It cannot enroll people in this experiment or establish causal lift.

T971013's first runnable slice is intentionally offline. It follows the Experience Intelligence/BaseNative reference's opportunity, observed evidence, inferred hypothesis, reviewed experiment and retained knowledge record. It is not the prototype UI and does not add an instrumentation endpoint, replay, release operation, AI call, or provider traffic.

Run:
```sh
node libs/greenput/scripts/experience-learning-fixture.mjs
node --test libs/greenput/test/experience-learning.test.mjs
```

## Data and guardrails

The fixed registered experiment is specific to synthetic HiPower EV-charge intake. A trusted caller scope is required in addition to matching batch tenant, environment, purpose, service and registered experiment. The caller supplying per-session assignment and consent in this rehearsal is a fixture, not an identity or authority mechanism for production.

The closed event shape accepts a BaseNative `section`, `field` or `button` kind, a reviewed component revision, a bounded synthetic session key and monotonic fixture time, one categorized source (campaign/direct/unknown), and closed validation/accessibility codes. Quote, booking and invoice keys are bounded synthetic counters, not production IDs. It rejects unrecognized fields such as names, raw click identifiers, form values, IPs, DOM, URLs and general free text. Only enrolled, unrevoked and unexpired rows measure an outcome. Replay is idempotent for exact duplicate stages; conflicting or cross-linked stages fail. An orphan outcome is not evidence. No session keys appear in the aggregate receipt.

## Measure and disposition

- Pre-registered primary metric: qualified bookings per exposed session, baseline vs reviewed variant; require 40 exposures in each arm and a conservative 95%-interval comparison lower bound of at least 5 percentage points for a synthetic signal. Wilson arm intervals and subtraction of their opposite bounds are descriptive, not a formal clinical or commercial significance claim.
- Secondary metrics: quote completion counts, booking elapsed-time median, categorized validation/accessibility issues, known and unknown invoice outcomes, verified net cents and confirmed zero-net counts. Unknown settlement is never converted to zero. Aggregate known net cents is explicitly a partial observed sum when unknown outcomes remain.
- The variant's fixture review must precede publication; an exposure must be after publication and before rollback. Assignment and exposure remain distinct from result. The proof emits a synthetic rollback receipt and retains the original baseline regardless of favorable outcomes. No real financial impact is inferred. An actual deployment cannot be triggered by this evaluator.
- The fixture reports local evaluation time and zero model calls/network requests. Timing is separate from the deterministic receipt and is not a service SLA.

## T940406 offline signup recovery rehearsal

Run `node --test libs/greenput/test/signup-withdrawal.test.mjs` for the separate T4BS regression. HiPower remains the first commercial study. The test seals a fixed window of generated outcomes admitted by the signup contract. Disposable SQLite files store numbered fixture slots, eligibility deadlines and derived evidence. No requests, consent tokens, form contents or event batches are persisted.

The test restores only the evidence file. Withdrawal, deletion and expiry decisions commit separately in the current permission file. Before returning a saved result, the reader removes ineligible contributions and retires all linked summaries, cache entries, managed exports, drafts, recommendations and search entries. A 21-visit window drops to 20 internally. Even when both cells still contain ten visits, the old release stays unavailable to prevent inference by subtraction. Tests also cover a fresh process, a failed purge, clock reversal and repeated restores.

This proof assumes a trusted current permission file outside the restore operation. Rolling back both files can lose a withdrawal. The test does not establish erasure of hosted backups, logs, downloaded copies or third-party caches. An authenticated permission source, verified hosted recovery and retention controls, protocol review and separate approval before any recruitment, messaging or collection remain outstanding.

## Remaining acceptance

Before a real audience: bind the authoritative tenant and permission lifecycle to isolated persistence; derive assignment, release review and a reversible publisher receipt from authenticated review and immutable revisions; add an explicit approved commerce experiment; integrate allowlisted first-party events with permission checks and auditable retention/revocation in persisted storage. Join the exact source, versioned quote/service and confirmed booking to actual contractor invoice/payment receipts with T971010 and T971014. Real validated net paid invoices, approved publication and causal estimates require real consented traffic and cannot be inferred from the fixture. The owner-facing UI, production access and provider operations are not changed here.
