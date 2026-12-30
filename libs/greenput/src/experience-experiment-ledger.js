import { evaluateHiPowerLearning, HIPOWER_EXPERIMENT as plan, isActiveHiPowerGrant } from "./experience-learning.js";
import { createHash } from "node:crypto";

const limit = 4096;
const empty = () => ({
  version: 0, at: 0, review: null, grants: [], events: [], decision: null, operations: [],
});
const assert = (condition, message) => { if (!condition) throw new TypeError(message); };
const scopeCheck = (scope) => assert(scope && scope.tenant === plan.tenant && scope.mode === plan.mode, "synthetic tenant denied");
const int = (value) => Number.isSafeInteger(value) && value >= 0;
const key = (value) => Number.isSafeInteger(value) && value >= 1 && value <= 99999;
const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
  }
  return value;
};
const fingerprint = (value) => createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
function exact(value, keys) {
  assert(value && Object.getPrototypeOf(value) === Object.prototype
    && Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k)), "unexpected command fields");
}
const schemas = Object.freeze({
  grant: ["session", "assignment", "purpose", "consentVersion", "gpc", "expiresAt"],
  review: ["revision"],
  publish: ["revision"],
  observe: ["event"],
  rollback: ["revision"],
  retain: [],
  revoke: ["session"],
  gpc: ["session"],
  purge: [],
});
function batch(state, measuredAt) {
  const grants = state.grants.filter((g) => isActiveHiPowerGrant(g, measuredAt));
  const active = new Set(grants.map((g) => g.session));
  return {
    tenant: plan.tenant, mode: plan.mode, experiment: plan.id, service: plan.service, purpose: plan.purpose,
    measuredAt, review: state.review, grants, events: state.events.filter((e) => active.has(e.session)),
  };
}
function evidence(state, scope, at) {
  return state.review?.publishedAt === null || !state.review ? null
    : evaluateHiPowerLearning(batch(state, at), scope);
}

/**
 * Synthetic adapter only. A real persistence adapter must implement a transactional
 * compare-and-swap over a tenant-scoped experiment and retention enforcement.
 */
export class MemoryExperimentStore {
  #state = empty();
  load() { return structuredClone(this.#state); }
  compareAndSwap(expectedVersion, state) {
    if (this.#state.version !== expectedVersion) return false;
    assert(state.version === expectedVersion + 1, "invalid next version");
    this.#state = structuredClone(state);
    return true;
  }
}

/** First-party rehearsal ledger. Does not publish features, authorize identities,
 * store raw payloads externally, or accept customer/production events. */
export class SyntheticExperimentLedger {
  constructor(store, scope) {
    scopeCheck(scope);
    this.store = store;
    this.scope = { tenant: plan.tenant, mode: plan.mode };
  }
  read(at) {
    const state = this.store.load();
    assert(int(at) && at >= state.at, "invalid observation time");
    const receipt = evidence(state, this.scope, at);
    return {
      version: state.version, at, experiment: plan.id, mode: plan.mode,
      review: state.review, decision: state.decision,
      assignmentCount: state.grants.filter((g) => isActiveHiPowerGrant(g, at)).length,
      receipt,
    };
  }
  apply(command) {
    const kind = command?.kind;
    assert(typeof kind === "string" && Object.hasOwn(schemas, kind), "unsupported command");
    exact(command, ["kind", "operation", "expectedVersion", "at", ...schemas[kind]]);
    assert(key(command.operation) && int(command.expectedVersion) && int(command.at), "invalid command identity");
    const state = this.store.load();
    const hash = fingerprint(command);
    const replay = state.operations.find((op) => op.id === command.operation);
    if (replay) {
      assert(replay.hash === hash, "conflicting operation replay");
      return { version: replay.version, replayed: true };
    }
    assert(state.version === command.expectedVersion && command.at >= state.at, "stale version or time");
    assert(!state.decision || kind === "revoke" || kind === "gpc" || kind === "purge", "decision finalized");
    const { at } = command;
    const grant = state.grants.find((g) => g.session === command.session);
    if (kind === "grant") {
      const { session, assignment, purpose, consentVersion, gpc, expiresAt } = command;
      const candidate = { session, assignment, purpose, consentVersion, gpc, expiresAt, grantedAt: at, revokedAt: null };
      assert(key(command.session) && !grant && ["baseline", "treatment"].includes(command.assignment)
        && state.review?.rollbackAt == null && state.grants.length < limit && isActiveHiPowerGrant(candidate, at),
        "invalid assignment or consent");
      state.grants.push(candidate);
    } else if (kind === "review") {
      assert(!state.review && command.revision === plan.treatment, "invalid review");
      state.review = { reviewedAt: at, publishedAt: null, rollbackAt: null };
    } else if (kind === "publish") {
      assert(state.review && state.review.publishedAt === null && at > state.review.reviewedAt
        && command.revision === plan.treatment, "review must precede publication");
      state.review.publishedAt = at;
    } else if (kind === "observe") {
      assert(state.review?.publishedAt != null && state.events.length < limit, "observation unavailable");
      const event = command.event;
      assert(event && key(event.session) && int(event.at) && event.at <= at, "invalid observation time");
      const consent = state.grants.find((g) => g.session === event.session);
      assert(isActiveHiPowerGrant(consent, at) && consent.grantedAt <= event.at, "consent required");
      const previous = state.events.find((e) => e.session === event.session && e.kind === event.kind);
      if (previous) assert(fingerprint(previous) === fingerprint(event), "conflicting observation");
      if (!previous) {
        assert(event.kind === "attachment" || event.kind === "exposure"
          || state.events.some((e) => e.session === event.session && e.kind === "exposure"),
          "exposure required");
        state.events.push(structuredClone(event));
      }
      // Reuse the canonical evaluator's closed schema, links and revision checks.
      evidence(state, this.scope, at);
    } else if (kind === "rollback") {
      assert(state.review?.publishedAt != null && state.review.rollbackAt === null
        && at > state.review.publishedAt && command.revision === plan.treatment, "invalid rollback");
      state.review.rollbackAt = at;
      evidence(state, this.scope, at);
    } else if (kind === "retain") {
      assert(state.review?.rollbackAt != null, "rollback required");
      evidence(state, this.scope, at);
      state.decision = { revision: plan.baseline, choice: "retain-baseline",
        reason: "synthetic-only", at, version: state.version + 1 };
      // The decision retains no event metrics, identifiers or financial value.
    } else if (kind === "revoke" || kind === "gpc") {
      // An incoming opt-out invalidates earlier evidence, including after a decision.
      assert(grant && grant.revokedAt === null, "invalid revocation");
      if (kind === "gpc") grant.gpc = true;
      grant.revokedAt = at;
      grant.assignment = null;
      state.events = state.events.filter((e) => e.session !== command.session);
      state.operations = []; // Drop prior fingerprints that could link a revoked session.
    } else if (kind === "purge") {
      const expired = new Set(state.grants.filter((g) => !isActiveHiPowerGrant(g, at)).map((g) => g.session));
      // Tombstones for revoked sessions persist until experiment teardown;
      // no renewed assignment can resurrect an already revoked session.
      for (const g of state.grants) if (expired.has(g.session)) {
        g.assignment = null;
        g.revokedAt ??= at;
      }
      state.events = state.events.filter((e) => !expired.has(e.session));
      state.operations = [];
    }
    state.at = at;
    state.version++;
    assert(state.operations.length < limit * 4, "operation log full");
    // Revocation/purge IDs and version are synthetic command receipts, not session identifiers.
    state.operations.push({ id: command.operation, hash, version: state.version });
    assert(this.store.compareAndSwap(command.expectedVersion, state), "concurrent writer");
    return { version: state.version, replayed: false };
  }
}
