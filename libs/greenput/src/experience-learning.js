// Operational signals use a separate input contract. They never enter the
// consented experiment, count as exposures, or authorize publication.
export { evaluateExperienceHealth } from './experience-operations.js';

export const HIPOWER_EXPERIMENT = Object.freeze({
  id: "hipower-intake-01",
  tenant: "hipowerinc",
  mode: "synthetic",
  service: "ev-charger-install",
  surface: "intake",
  purpose: "experience-intelligence",
  consentVersion: "hipower-intake-01-v1",
  baseline: "baseline-01",
  treatment: "variant-01",
  field: "charger-details",
  primaryMetric: "qualifiedBookingRate",
  minimumSessionsPerArm: 40,
  minimumBookingLift: 0.05,
  retentionDays: 7,
});
const plan = HIPOWER_EXPERIMENT;
const DAY = 86_400_000;
const MAX_ROWS = 4096;
const MAX_SESSION = 99999;
const MAX_CENTS = 1_000_000_000;
const common = ["at", "kind", "session", "component", "revision"];
const layouts = Object.freeze({
  attachment: ["render", "theme", "heightClass"],
  exposure: ["source", "render", "foreground", "settled", "intersecting"],
  validationError: ["slot", "code"],
  accessibilityIssue: ["slot", "code"],
  quote: ["quote"],
  booking: ["quote", "booking"],
  invoice: ["booking", "invoice", "paymentState", "netPaidCents"],
});
const components = Object.freeze({
  attachment: "section",
  exposure: "section",
  validationError: "field",
  accessibilityIssue: "field",
  quote: "button",
  booking: "button",
  invoice: "section",
});
const choices = (x, ...allowed) => allowed.includes(x);
const range = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
function requireRule(ok, error) {
  if (!ok) throw new TypeError(error);
}
function exact(value, keys, error) {
  requireRule(value && Object.getPrototypeOf(value) === Object.prototype
    && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key)), error);
}
function rows(values) {
  requireRule(Array.isArray(values) && values.length <= MAX_ROWS, "bounded batch required");
  return values;
}
function at(value) {
  requireRule(range(value, 0, Number.MAX_SAFE_INTEGER), "invalid monotonic time");
  return value;
}
// Closed fixture references only. No visitor images, screen dimensions or DOM.
export function hiPowerRenderReference(revision, theme, heightClass) {
  requireRule(choices(revision, plan.baseline, plan.treatment) && choices(theme, "light", "dark")
    && choices(heightClass, "short", "regular"), "unsupported render variant");
  return [plan.id, revision, plan.surface, theme, heightClass].join(":");
}

// The experiment-specific grant, not a general analytics choice, controls every
// contribution until the earlier of withdrawal, GPC or the exclusive expiry.
export function isActiveHiPowerGrant(grant, now) {
  return grant?.purpose === plan.purpose && grant.consentVersion === plan.consentVersion
    && grant.gpc === false && grant.revokedAt === null
    && Number.isSafeInteger(grant.grantedAt) && grant.grantedAt >= 0 && grant.grantedAt <= now
    && Number.isSafeInteger(grant.expiresAt) && now < grant.expiresAt
    && grant.expiresAt - grant.grantedAt <= plan.retentionDays * DAY;
}
function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function wilson(k, n) {
  if (!n) return null;
  const z = 1.96;
  const p = k / n;
  const d = 1 + z ** 2 / n;
  const center = (p + z ** 2 / (2 * n)) / d;
  const width = (z / d) * Math.sqrt(p * (1 - p) / n + z ** 2 / (4 * n ** 2));
  return [Math.max(0, center - width), Math.min(1, center + width)];
}
function sourceOutcomes() {
  return { quotes: 0, qualifiedBookings: 0, knownInvoiceOutcomes: 0, unknownInvoiceOutcomes: 0, verifiedNetCents: 0 };
}
function emptyArm() {
  return { assignments: 0, attachments: 0, exposures: 0, quotes: 0, qualifiedBookings: 0, validationIssues: 0, accessibilityIssues: 0,
    knownInvoiceOutcomes: 0, unknownInvoiceOutcomes: 0, positiveNetInvoices: 0, zeroNetInvoices: 0,
    verifiedNetCents: 0, source: { direct: 0, campaign: 0, unknown: 0 }, outcomesBySource: { direct: sourceOutcomes(), campaign: sourceOutcomes(), unknown: sourceOutcomes() }, durations: [] };
}
function finishArm({ durations, ...arm }) {
  const outcomesBySource = Object.fromEntries(Object.entries(arm.outcomesBySource).map(([source, rollup]) =>
    [source, { ...rollup, verifiedNetCents: rollup.knownInvoiceOutcomes ? rollup.verifiedNetCents : null }]));
  return { ...arm, outcomesBySource, quoteCompletionRate: arm.exposures ? arm.quotes / arm.exposures : null,
    qualifiedBookingRate: arm.exposures ? arm.qualifiedBookings / arm.exposures : null,
    // A known zero is distinguishable from no verified financial outcomes.
    verifiedNetCents: arm.knownInvoiceOutcomes ? arm.verifiedNetCents : null,
    medianBookingMs: median(durations), bookingWilson95: wilson(arm.qualifiedBookings, arm.exposures) };
}

/**
 * @typedef {{at:number, kind:'attachment', session:number, component:'section', revision:string, render:string, theme:'light'|'dark', heightClass:'short'|'regular'}} Attachment
 * @typedef {{at:number, kind:'exposure', session:number, component:'section', revision:string, render:string, foreground:true, settled:true, intersecting:true, source:'direct'|'campaign'|'unknown'}} Exposure
 * @typedef {{at:number,kind:'validationError'|'accessibilityIssue'|'quote'|'booking'|'invoice',session:number,component:'field'|'button'|'section',revision:string,slot?:'charger-details',code?:'required'|'invalid'|'keyboard'|'label',quote?:number,booking?:number,invoice?:number,paymentState?:'verified'|'unknown',netPaidCents?:number|null}} SemanticEvent
 * @typedef {{session:number, assignment:'baseline'|'treatment', purpose:string, consentVersion:string, gpc:boolean, grantedAt:number, expiresAt:number, revokedAt:number|null}} ConsentGrant
 * @typedef {{mode:'synthetic',tenant:'hipowerinc',experiment:'hipower-intake-01',purpose:'experience-intelligence',service:'ev-charger-install',measuredAt:number,review:{reviewedAt:number,publishedAt:number,rollbackAt:number|null},grants:ConsentGrant[],events:(Attachment|Exposure|SemanticEvent)[]}} PilotBatch
 */

/**
 * The offline, consented synthetic evidence boundary. Inputs below are event
 * shapes, not captured forms, DOM or replay, in the same spirit as the MCP
 * first-party telemetry. "section", "field", "button" are BaseNative data-bn
 * semantic kinds; names, click IDs, free text and payment credentials never enter.
 * @param {PilotBatch} input
 * @param {{tenant:'hipowerinc',mode:'synthetic'}} scope trusted caller scope, not event metadata
 */
export function evaluateHiPowerLearning(input, scope) {
  exact(scope, ["tenant", "mode"], "explicit synthetic tenant scope required");
  requireRule(scope.tenant === plan.tenant && scope.mode === plan.mode, "denied tenant/environment");
  exact(input, ["mode", "tenant", "experiment", "purpose", "service", "measuredAt", "review", "grants", "events"], "unexpected batch fields");
  requireRule(input.tenant === scope.tenant && input.mode === scope.mode && input.experiment === plan.id
    && input.purpose === plan.purpose && input.service === plan.service, "denied batch scope");
  const measuredAt = at(input.measuredAt);
  const review = input.review;
  exact(review, ["reviewedAt", "publishedAt", "rollbackAt"], "review and publication receipt required");
  requireRule(at(review.reviewedAt) < at(review.publishedAt) && review.publishedAt <= measuredAt,
    "variant must be reviewed before publication");
  if (review.rollbackAt !== null) {
    requireRule(at(review.rollbackAt) > review.publishedAt && review.rollbackAt <= measuredAt, "invalid rollback receipt");
  }

  const grants = new Map();
  const arms = { baseline: emptyArm(), treatment: emptyArm() };
  for (const g of rows(input.grants)) {
    exact(g, ["session", "assignment", "purpose", "consentVersion", "gpc", "grantedAt", "expiresAt", "revokedAt"], "unexpected consent fields");
    requireRule(range(g.session, 1, MAX_SESSION) && !grants.has(g.session)
      && choices(g.assignment, "baseline", "treatment") && at(g.grantedAt) <= measuredAt
      && at(g.expiresAt) > g.grantedAt && g.expiresAt - g.grantedAt <= plan.retentionDays * DAY
      && typeof g.gpc === "boolean"
      && (g.revokedAt === null || (at(g.revokedAt) >= g.grantedAt && g.revokedAt <= measuredAt)), "invalid grant");
    grants.set(g.session, g);
    if (isActiveHiPowerGrant(g, measuredAt)) arms[g.assignment].assignments++;
  }
  const accepted = new Map();
  let rejectedRows = 0;
  for (const event of rows(input.events)) {
    const kind = event?.kind;
    requireRule(typeof kind === "string" && Object.hasOwn(layouts, kind), "unsupported event");
    exact(event, [...common, ...layouts[kind]], "unexpected event fields");
    const time = at(event.at);
    requireRule(range(event.session, 1, MAX_SESSION) && time <= measuredAt && event.component === components[kind]
      && choices(event.revision, plan.baseline, plan.treatment), "invalid component event");
    if (kind === "exposure") requireRule(choices(event.source, "direct", "campaign", "unknown"), "unsupported source");
    if (kind === "validationError") requireRule(event.slot === plan.field && choices(event.code, "required", "invalid"), "unsupported validation code");
    if (kind === "accessibilityIssue") requireRule(event.slot === plan.field && choices(event.code, "keyboard", "label"), "unsupported accessibility code");
    for (const k of ["quote", "booking", "invoice"]) {
      if (Object.hasOwn(event, k)) requireRule(range(event[k], 1, MAX_SESSION), "invalid synthetic outcome reference");
    }
    if (kind === "invoice") {
      requireRule(event.paymentState === "verified" ? range(event.netPaidCents, 0, MAX_CENTS)
        : event.paymentState === "unknown" && event.netPaidCents === null, "invalid settled outcome");
    }
    const grant = grants.get(event.session);
    if (!isActiveHiPowerGrant(grant, measuredAt) || grant.grantedAt > time) {
      rejectedRows++;
      continue;
    }
    const revision = grant.assignment === "baseline" ? plan.baseline : plan.treatment;
    requireRule(event.revision === revision, "revision does not match assignment");
    if (kind === "attachment") {
      requireRule(event.render === hiPowerRenderReference(revision, event.theme, event.heightClass), "incorrect render reference");
      requireRule(time >= review.publishedAt && (review.rollbackAt === null || time < review.rollbackAt),
        "attachment outside measurement window");
    }
    let session = accepted.get(event.session);
    if (!session) accepted.set(event.session, session = new Map());
    const stored = session.get(kind);
    if (stored) {
      requireRule([...common, ...layouts[kind]].every((key) => stored[key] === event[key]), "conflicting duplicate event");
    } else {
      session.set(kind, event);
    }
  }

  const outcomeOwners = { quote: new Set(), booking: new Set(), invoice: new Set() };
  for (const [sessionId, events] of accepted) {
    const arm = arms[grants.get(sessionId).assignment];
    const attachment = events.get("attachment");
    if (attachment) arm.attachments++;
    const exposure = events.get("exposure");
    if (!exposure) continue; // Never attribute orphan downstream rows.
    requireRule(attachment && exposure.at > attachment.at && exposure.render === attachment.render,
      "matching prior render attachment required");
    requireRule(exposure.foreground === true && exposure.settled === true && exposure.intersecting === true,
      "visible settled exposure required");
    requireRule(exposure.at >= review.publishedAt && (review.rollbackAt === null || exposure.at < review.rollbackAt),
      "exposure outside measurement window");
    const q = events.get("quote");
    const b = events.get("booking");
    const i = events.get("invoice");
    requireRule(!q || q.at > exposure.at, "quote before exposure");
    requireRule(!b || (q && b.quote === q.quote && b.at > q.at), "unlinked booking");
    requireRule(!i || (b && i.booking === b.booking && i.at > b.at), "unlinked invoice");
    for (const [kind, event] of [["quote", q], ["booking", b], ["invoice", i]]) {
      if (!event) continue;
      requireRule(!outcomeOwners[kind].has(event[kind]), "outcome already attributed");
      outcomeOwners[kind].add(event[kind]);
    }
    const val = events.get("validationError");
    const a11y = events.get("accessibilityIssue");
    requireRule((!val || val.at > exposure.at) && (!a11y || a11y.at > exposure.at), "issue before exposure");
    const source = arm.outcomesBySource[exposure.source];
    arm.exposures++;
    arm.source[exposure.source]++;
    arm.quotes += Number(Boolean(q));
    source.quotes += Number(Boolean(q));
    arm.validationIssues += Number(Boolean(val));
    arm.accessibilityIssues += Number(Boolean(a11y));
    if (!b) continue;
    arm.qualifiedBookings++;
    source.qualifiedBookings++;
    arm.durations.push(b.at - exposure.at);
    if (!i || i.paymentState === "unknown") {
      arm.unknownInvoiceOutcomes++;
      source.unknownInvoiceOutcomes++;
      continue;
    }
    arm.knownInvoiceOutcomes++;
    source.knownInvoiceOutcomes++;
    source.verifiedNetCents += i.netPaidCents;
    arm.verifiedNetCents += i.netPaidCents;
    if (i.netPaidCents > 0) arm.positiveNetInvoices++;
    else arm.zeroNetInvoices++;
  }
  const baseline = finishArm(arms.baseline);
  const treatment = finishArm(arms.treatment);
  const underpowered = Math.min(baseline.exposures, treatment.exposures) < plan.minimumSessionsPerArm;
  const lift = treatment.qualifiedBookingRate === null || baseline.qualifiedBookingRate === null
    ? null : treatment.qualifiedBookingRate - baseline.qualifiedBookingRate;
  const conservativeLower = !treatment.bookingWilson95 || !baseline.bookingWilson95
    ? null : treatment.bookingWilson95[0] - baseline.bookingWilson95[1];
  const signal = !underpowered && conservativeLower >= plan.minimumBookingLift
    ? "synthetic-signal" : "inconclusive";
  const accessibilityRegression = treatment.exposures > 0 && baseline.exposures > 0
    && treatment.accessibilityIssues / treatment.exposures > baseline.accessibilityIssues / baseline.exposures;
  return {
    experiment: plan.id, tenant: plan.tenant, mode: plan.mode, service: plan.service, surface: plan.surface,
    measuredAt, baseline, treatment, rejectedRows,
    evidence: { lift, conservativeLower, signal, accessibilityRegression, realImpact: "unmeasured" },
    // The reference's opportunity → reviewed experiment → knowledge record.
    learning: {
      opportunity: "hipower-charger-details-friction",
      observation: "synthetic validation and accessibility issue counts by variant",
      hypothesis: "clearer charger details reduce intake friction",
      variant: plan.treatment,
      publication: { reviewedAt: review.reviewedAt, publishedAt: review.publishedAt, rollbackAt: review.rollbackAt, scope: "synthetic" },
      decision: "retain-baseline", // This evaluator cannot promote even a statistically favorable simulation.
      reason: accessibilityRegression ? "accessibility-guardrail" : "synthetic-only",
    },
  };
}
