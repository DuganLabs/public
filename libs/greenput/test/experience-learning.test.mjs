import assert from "node:assert/strict";
import test from "node:test";
import { evaluateHiPowerLearning as evaluate, HIPOWER_EXPERIMENT as plan } from "../src/experience-learning.js";
import { buildHiPowerFixture as fixture, syntheticScope } from "../scripts/experience-learning-fixture.mjs";

test("paired semantic proof receipt closes the synthetic opportunity without promoting it", () => {
  const result = evaluate(fixture(), syntheticScope);
  assert.equal(result.baseline.exposures, 48);
  assert.equal(result.treatment.exposures, 48);
  assert.equal(result.baseline.quotes, 31);
  assert.equal(result.treatment.quotes, 42);
  assert.equal(result.baseline.qualifiedBookings, 12);
  assert.equal(result.treatment.qualifiedBookings, 36);
  assert.deepEqual(result.baseline.source, { direct: 16, campaign: 16, unknown: 16 });
  assert.equal(result.baseline.medianBookingMs, 140);
  assert.equal(result.treatment.medianBookingMs, 100);
  assert.equal(result.evidence.lift, 0.5);
  assert.equal(result.evidence.signal, "synthetic-signal");
  assert.equal(result.evidence.realImpact, "unmeasured");
  assert.equal(result.learning.publication.rollbackAt, 490_000);
  assert.equal(result.learning.decision, "retain-baseline");
});

test("verified zero is never imputed for unknown or unverified payments", () => {
  let batch = fixture();
  const result = evaluate(batch, syntheticScope);
  assert.equal(result.baseline.knownInvoiceOutcomes, 8);
  assert.equal(result.baseline.unknownInvoiceOutcomes, 4);
  assert.equal(result.baseline.zeroNetInvoices, 1);
  assert.equal(result.baseline.outcomesBySource.campaign.qualifiedBookings, 4);
  assert.equal(result.baseline.outcomesBySource.campaign.verifiedNetCents, 2 * 124_900);
  assert.equal(result.baseline.outcomesBySource.direct.verifiedNetCents, 3 * 124_900);
  assert.equal(result.baseline.outcomesBySource.unknown.unknownInvoiceOutcomes, 2);
  assert.equal(result.baseline.verifiedNetCents, 7 * 124_900);
  for (const e of batch.events.filter((x) => x.kind === "invoice")) {
    e.paymentState = "unknown";
    e.netPaidCents = null;
  }
  assert.equal(evaluate(batch, syntheticScope).baseline.verifiedNetCents, null);
  batch.events.find((x) => x.kind === "invoice").netPaidCents = 0;
  assert.throws(() => evaluate(batch, syntheticScope), /invalid settled outcome/);
});

test("revocation purges attribution, expired events and missing consent are discarded", () => {
  const batch = fixture();
  batch.grants[0].revokedAt = 400_000;
  batch.grants = batch.grants.filter((g) => g.session !== 2);
  const result = evaluate(batch, syntheticScope);
  assert.equal(result.baseline.exposures, 47);
  assert.equal(result.treatment.exposures, 47);
  assert.equal(result.baseline.zeroNetInvoices, 0);
  assert.equal(result.rejectedRows, batch.events.filter((e) => e.session <= 2).length);
  batch.measuredAt += plan.retentionDays * 86_400_000;
  assert.equal(evaluate(batch, syntheticScope).baseline.exposures, 0);
});

test("forbids unscope, other tenants, production, extra fields and raw identifiers", () => {
  const batch = fixture();
  assert.throws(() => evaluate(batch, undefined), /explicit synthetic tenant scope/);
  assert.throws(() => evaluate(batch, { ...syntheticScope, tenant: "greenput" }), /denied tenant/);
  assert.throws(() => evaluate({ ...batch, mode: "production" }, syntheticScope), /denied batch scope/);
  assert.throws(() => evaluate({ ...batch, purpose: "marketing" }, syntheticScope), /denied batch scope/);
  batch.events[0].email = "synthetic data that must not be stored";
  assert.throws(() => evaluate(batch, syntheticScope), /unexpected event fields/);
  delete batch.events[0].email;
  batch.events[0].source = "a raw click identifier";
  assert.throws(() => evaluate(batch, syntheticScope), /unsupported source/);
});

test("event ordering, exact replay and property order do not change the evidence", () => {
  const batch = fixture();
  const first = evaluate(batch, syntheticScope);
  batch.events.reverse();
  batch.grants.reverse();
  const replay = Object.fromEntries(Object.entries(batch.events[0]).reverse());
  batch.events.unshift(replay);
  assert.deepEqual(evaluate(batch, syntheticScope), first);
  batch.events[0].at--;
  assert.throws(() => evaluate(batch, syntheticScope), /conflicting duplicate/);
});

test("rejects cross-branch attribution, reused outcomes and publication without review", () => {
  const batch = fixture();
  batch.events.find((e) => e.kind === "invoice").booking += 1;
  assert.throws(() => evaluate(batch, syntheticScope), /unlinked invoice/);
  const reused = fixture();
  const collision = reused.events.filter((e) => e.kind === "invoice");
  collision[1].invoice = collision[0].invoice;
  assert.throws(() => evaluate(reused, syntheticScope), /outcome already attributed/);
  const wrongRevision = fixture();
  wrongRevision.events[0].revision = plan.treatment;
  assert.throws(() => evaluate(wrongRevision, syntheticScope), /revision does not match assignment/);
  const invalidReview = fixture();
  invalidReview.review.reviewedAt = invalidReview.review.publishedAt;
  assert.throws(() => evaluate(invalidReview, syntheticScope), /reviewed before publication/);
  const rolledBack = fixture();
  rolledBack.review.rollbackAt = 3_500;
  assert.throws(() => evaluate(rolledBack, syntheticScope), /outside measurement window/);
});

test("orphan outcomes never add commercial evidence and small samples remain inconclusive", () => {
  const batch = fixture();
  batch.events = batch.events.filter((e) => e.session <= 2 && !(e.session === 2 && e.kind === "exposure"));
  const result = evaluate(batch, syntheticScope);
  assert.equal(result.treatment.verifiedNetCents, null);
  assert.equal(result.evidence.signal, "inconclusive");
});
