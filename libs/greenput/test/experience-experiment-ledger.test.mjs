import test from "node:test";
import assert from "node:assert/strict";
import { MemoryExperimentStore, SyntheticExperimentLedger } from "../src/experience-experiment-ledger.js";
import { HIPOWER_EXPERIMENT as plan } from "../src/experience-learning.js";

const scope = { tenant: plan.tenant, mode: plan.mode };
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
  x.go("grant", 2, { session: 1, assignment: "treatment" });
  x.go("publish", 3, { revision: plan.treatment });
  const evt = (kind, at, component, fields) => x.go("observe", at, {
    event: { kind, at, component, revision: plan.treatment, session: 1, ...fields },
  });
  evt("exposure", 4, "section", { source: "direct" });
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
  assert.throws(() => go("grant", 9, { session: 1, assignment: "baseline" }), /invalid assignment/);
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
  go("grant",3,{session:1,assignment:"treatment"});
  assert.throws(() => go("observe",4,{event:{...event,raw:"not allowed"}}), /unexpected event fields/);
  assert.equal(store.load().events.length,0);
});
