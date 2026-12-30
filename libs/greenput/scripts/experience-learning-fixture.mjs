import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { evaluateHiPowerLearning, HIPOWER_EXPERIMENT as plan, hiPowerRenderReference } from "../src/experience-learning.js";

export const syntheticScope = Object.freeze({ tenant: plan.tenant, mode: plan.mode });

export function buildHiPowerFixture() {
  const batch = {
    ...syntheticScope,
    experiment: plan.id, purpose: plan.purpose, service: plan.service,
    measuredAt: 500_000, review: { reviewedAt: 1_000, publishedAt: 2_000, rollbackAt: 490_000 },
    grants: [], events: [],
  };
  for (let index = 0; index < 96; index++) {
    const session = index + 1;
    const treatment = session % 2 === 0;
    const assignment = treatment ? "treatment" : "baseline";
    const revision = treatment ? plan.treatment : plan.baseline;
    const start = 3000 + index * 1000;
    const record = (at, kind, component, more) =>
      batch.events.push({ at, kind, component, session, revision, ...more });
    batch.grants.push({ session, assignment, purpose: plan.purpose, consentVersion: plan.consentVersion,
      gpc: false, grantedAt: start - 2, expiresAt: 600_000, revokedAt: null });
    const theme = index % 4 < 2 ? "light" : "dark";
    const heightClass = index % 8 < 4 ? "short" : "regular";
    const render = hiPowerRenderReference(revision, theme, heightClass);
    record(start - 1, "attachment", "section", { render, theme, heightClass });
    record(start, "exposure", "section", { render, foreground: true, settled: true, intersecting: true,
      source: ["campaign", "direct", "unknown"][index % 3] });
    const j = Math.floor(index / 2);
    if (j < (treatment ? 9 : 24)) record(start + 10, "validationError", "field", { slot: plan.field, code: "required" });
    if (j === 2) record(start + 20, "accessibilityIssue", "field", { slot: plan.field, code: "keyboard" });
    if (j >= (treatment ? 42 : 31)) continue;
    record(start + 30, "quote", "button", { quote: session });
    if (j >= (treatment ? 36 : 12)) continue;
    record(start + (treatment ? 100 : 140), "booking", "button", { quote: session, booking: session });
    if (j >= (treatment ? 26 : 9)) continue;
    // Verified zero, known payment, and an unknown outcome are different.
    const paymentState = j === 1 ? "unknown" : "verified";
    record(start + 180, "invoice", "section", { booking: session, invoice: session,
      paymentState, netPaidCents: paymentState === "unknown" ? null : j === 0 ? 0 : 124_900 });
  }
  return batch;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  const batch = buildHiPowerFixture();
  const receipt = evaluateHiPowerLearning(batch, syntheticScope);
  const iterations = 100;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) evaluateHiPowerLearning(batch, syntheticScope);
  const elapsed = performance.now() - start;
  console.log(JSON.stringify({
    receipt,
    localBenchmark: { iterations, rowsPerIteration: batch.events.length, elapsedMs: Number(elapsed.toFixed(2)),
      meanEvaluationMs: Number((elapsed / iterations).toFixed(3)), networkRequests: 0, modelCalls: 0 },
  }, null, 2));
}
