import test from "node:test";
import assert from "node:assert/strict";
import { MemoryExperimentStore, SyntheticExperimentLedger } from "../src/experience-experiment-ledger.js";
import { HIPOWER_EXPERIMENT as plan, hiPowerRenderReference } from "../src/experience-learning.js";

const scope = { tenant: plan.tenant, mode: plan.mode };
const grant = { session: 1, assignment: "treatment", purpose: plan.purpose,
  consentVersion: plan.consentVersion, gpc: false, expiresAt: 100 };
const render = hiPowerRenderReference(plan.treatment, "light", "short");
const attachment = { render, theme: "light", heightClass: "short" };
const visible = { render, source: "direct", foreground: true, settled: true, intersecting: true };
function setup() {
  const store = new MemoryExperimentStore();
  const ledger = new SyntheticExperimentLedger(store, scope);
  let n = 0;
  const go = (kind, at, fields = {}) => ledger.apply({ kind, at, operation: ++n, expectedVersion: store.load().version, ...fields });
  return { store, ledger, go };
}
function journey() {
  const x = setup();
  x.go("review", 1, { revision: plan.treatment });
  x.go("grant", 2, grant);
  x.go("publish", 3, { revision: plan.treatment });
  const evt = (kind, at, component, fields) => x.go("observe", at, {
    event: { kind, at, component, revision: plan.treatment, session: 1, ...fields },
  });
  evt("attachment", 3, "section", attachment);
  evt("exposure", 4, "section", visible);
  evt("quote", 5, "button", { quote: 1 });
  evt("booking", 6, "button", { quote: 1, booking: 1 });
  evt("invoice", 7, "section", { booking: 1, invoice: 1, paymentState: "verified", netPaidCents: 0 });
  return x;
}
test("synthetic consent, reviewed revision, exposure, outcome and retained decision", () => {
  const { go, ledger } = journey();
  const receipt = ledger.read(7).receipt;
  assert.equal(receipt.treatment.qualifiedBookings, 1);
  assert.equal(receipt.treatment.verifiedNetCents, 0);
  go("rollback", 8, { revision: plan.treatment });
  go("retain", 9);
  assert.equal(ledger.read(9).decision.choice, "retain-baseline");
  assert.equal(ledger.read(9).decision.revision, plan.baseline);
  assert.throws(() => go("publish", 10, { revision: plan.treatment }), /finalized/);
});
test("idempotent versioned command, conflict and stale writer rejection", () => {
  const { ledger } = setup();
  const cmd = { kind: "review", revision: plan.treatment, at: 1, expectedVersion: 0, operation: 1 };
  assert.deepEqual(ledger.apply(cmd), { version: 1, replayed: false });
  assert.deepEqual(ledger.apply(cmd), { version: 1, replayed: true });
  assert.throws(() => ledger.apply({ ...cmd, at: 2 }), /conflicting operation/);
  assert.throws(() => ledger.apply({ ...cmd, operation: 2 }), /stale version/);
});
test("revoke purges linked observations and fingerprints, with no resurrection", () => {
  const { ledger, go, store } = journey();
  go("revoke", 8, { session: 1 });
  assert.equal(store.load().events.length, 0);
  assert.equal(store.load().operations.length, 1);
  assert.equal(store.load().grants[0].assignment, null);
  assert.equal(ledger.read(8).receipt.treatment.verifiedNetCents, null);
  assert.throws(() => go("grant", 9, { ...grant, assignment: "baseline" }), /invalid assignment/);
});
test("expiry purges payloads while retained minimal decision survives", () => {
  const { ledger, go, store } = journey();
  go("rollback", 8, { revision: plan.treatment });
  go("retain", 9);
  const now = 10 + 7 * 86_400_000;
  go("purge", now);
  assert.equal(store.load().events.length, 0);
  assert.equal(ledger.read(now).assignmentCount, 0);
  assert.equal(ledger.read(now).receipt.treatment.verifiedNetCents, null);
  assert.deepEqual(Object.keys(ledger.read(now).decision), ["revision", "choice", "reason", "at", "version"]);
});
test("scope, prior review, consent and strict event schema fail without mutation", () => {
  const { go, store } = setup();
  assert.throws(() => new SyntheticExperimentLedger(store,{ tenant:"other",mode:"synthetic" }), /denied/);
  assert.throws(() => go("publish", 1, { revision: plan.treatment }), /review must precede/);
  assert.equal(store.load().version, 0);
  go("review", 1,{revision:plan.treatment});
  go("publish",2,{revision:plan.treatment});
  const event = { kind:"exposure", at:4, session:1, component:"section", revision:plan.treatment, source:"direct" };
  assert.throws(() => go("observe", 4, {event}), /consent required/);
  go("grant",3,grant);
  assert.throws(() => go("observe",4,{event:{...event,raw:"not allowed"}}), /unexpected event fields/);
  assert.equal(store.load().events.length,0);
});

test("grant requires explicit research permission, no GPC and a bounded exclusive expiry", () => {
  const { go, store } = setup();
  for (const change of [
    { purpose: "analytics" }, { consentVersion: "expired" }, { gpc: true }, { gpc: null },
    { expiresAt: 2 }, { expiresAt: 3 + plan.retentionDays * 86_400_000 },
  ]) {
    assert.throws(() => go("grant", 2, { ...grant, ...change }), /invalid assignment or consent/);
  }
  assert.throws(() => go("grant", 2, { session: 1, assignment: "baseline" }), /unexpected command fields/);
  assert.equal(store.load().version, 0);
  assert.equal(store.load().grants.length, 0);
});

test("a missing, stale or invisible render cannot mutate evidence or enable outcome collection", () => {
  const { go, store, ledger } = setup();
  go("review", 1, { revision: plan.treatment });
  go("grant", 2, grant);
  go("publish", 3, { revision: plan.treatment });
  const section = { session: 1, component: "section", revision: plan.treatment };
  const observe = (event) => go("observe", event.at, { event: { ...section, ...event } });
  const exposure = { kind: "exposure", at: 5, ...visible };
  assert.throws(() => observe(exposure), /prior render attachment/);
  assert.throws(() => observe({ kind: "attachment", at: 4, ...attachment, theme: "dark" }), /incorrect render/);
  observe({ kind: "attachment", at: 4, ...attachment });
  const before = store.load();
  for (const field of ["foreground", "intersecting", "settled"]) {
    assert.throws(() => observe({ ...exposure, [field]: false }), /visible settled/);
  }
  assert.throws(() => observe({ ...exposure, render: "stale" }), /prior render attachment/);
  assert.throws(() => observe({ kind: "quote", at: 6, component: "button", quote: 1 }), /exposure required/);
  assert.deepEqual(store.load(), before);
  const pending = ledger.read(4).receipt.treatment;
  assert.deepEqual([pending.assignments, pending.attachments, pending.exposures], [1, 1, 0]);
  observe(exposure);
  assert.equal(ledger.read(5).receipt.treatment.exposures, 1);
});

test("GPC removes one session and its linked financial evidence after a retained decision", () => {
  const { go, store, ledger } = journey();
  go("grant", 8, { ...grant, session: 2 });
  const section = { session: 2, component: "section", revision: plan.treatment };
  go("observe", 9, { event: { ...section, kind: "attachment", at: 9, ...attachment } });
  go("observe", 10, { event: { ...section, kind: "exposure", at: 10, ...visible } });
  go("rollback", 11, { revision: plan.treatment });
  go("retain", 12);
  assert.equal(ledger.read(12).receipt.treatment.qualifiedBookingRate, 0.5);
  go("gpc", 13, { session: 1 });
  const current = new SyntheticExperimentLedger(store, scope).read(13);
  assert.equal(current.assignmentCount, 1);
  assert.equal(current.receipt.treatment.exposures, 1);
  assert.equal(current.receipt.treatment.qualifiedBookingRate, 0);
  assert.equal(current.receipt.treatment.verifiedNetCents, null);
  assert.equal(current.decision.choice, "retain-baseline");
  assert.ok(store.load().events.every((e) => e.session === 2));
  assert.equal(store.load().operations.length, 1);
});

test("expiry excludes the entire session on read and rejects delayed observations before purge", () => {
  const { go, store, ledger } = journey();
  assert.equal(ledger.read(99).receipt.treatment.exposures, 1);
  assert.equal(ledger.read(100).assignmentCount, 0);
  assert.equal(ledger.read(100).receipt.treatment.exposures, 0);
  assert.equal(ledger.read(100).receipt.treatment.verifiedNetCents, null);
  const event = store.load().events[0];
  assert.throws(() => go("observe", 100, { event }), /consent required/);
  go("purge", 100);
  assert.equal(store.load().events.length, 0);
  assert.throws(() => go("grant", 101, { ...grant, expiresAt: 102 }), /invalid assignment/);
});
