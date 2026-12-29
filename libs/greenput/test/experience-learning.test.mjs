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
  batch.events.find((e) => e.kind === "exposure").source = "a raw click identifier";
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

test("each grant must still cover research at evaluation, including the exact expiry boundary", () => {
  const batch = fixture();
  batch.grants[0].purpose = "analytics";
  batch.grants[1].consentVersion = "prior-version";
  batch.grants[2].expiresAt = batch.measuredAt;
  batch.grants[3].gpc = true;
  const result = evaluate(batch, syntheticScope);
  for (const arm of [result.baseline, result.treatment]) {
    assert.deepEqual([arm.assignments, arm.attachments, arm.exposures], [46, 46, 46]);
    assert.equal(arm.zeroNetInvoices, 0);
  }
  assert.equal(result.rejectedRows, batch.events.filter((e) => e.session <= 4).length);
  delete batch.grants[3].gpc;
  assert.throws(() => evaluate(batch, syntheticScope), /unexpected consent fields/);
});

test("a reviewed assignment, an attached render and a visible exposure are different observations", () => {
  const batch = fixture();
  const refs = batch.events.filter((e) => e.kind === "attachment").map((e) => e.render);
  assert.equal(new Set(refs).size, 8); // Two revisions, two themes and two height classes.
  batch.events = batch.events.filter((e) => e.session !== 1 && (e.session !== 3 || e.kind === "attachment"));
  const { baseline } = evaluate(batch, syntheticScope);
  assert.deepEqual([baseline.assignments, baseline.attachments, baseline.exposures], [48, 47, 46]);
  assert.equal(baseline.qualifiedBookings, 10);
});

test("exposure requires an earlier matching render with visibility evidence", () => {
  for (const patch of [
    { foreground: false }, { settled: false }, { intersecting: null },
    { at: 2_999 }, { render: "unregistered" },
  ]) {
    const batch = fixture();
    Object.assign(batch.events.find((e) => e.kind === "exposure"), patch);
    assert.throws(() => evaluate(batch, syntheticScope), /visible settled|prior render attachment/);
  }
  const batch = fixture();
  const first = batch.events.find((e) => e.kind === "attachment");
  first.heightClass = "unknown";
  assert.throws(() => evaluate(batch, syntheticScope), /unsupported render variant/);
  first.heightClass = "regular";
  assert.throws(() => evaluate(batch, syntheticScope), /incorrect render reference/);
  batch.events = batch.events.filter((e) => e !== first);
  assert.throws(() => evaluate(batch, syntheticScope), /prior render attachment/);
});
