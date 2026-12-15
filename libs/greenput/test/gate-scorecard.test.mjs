import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GATE, evaluateGate } from '../src/gate.js';
import { buildScorecard, percentile } from '../src/scorecard.js';

const NOW = Date.parse('2026-12-14T00:00:00Z');
const row = (o = {}) => ({ domain: 'a.com', firstSendAt: '2026-11-01T00:00:00Z', sent: 1000, hardBounces: 10, complaints: 0, unsubscribeFailures: 0, sev1Incidents: 0, ...o });

test('gate: passes with 3 domains at 30+ days under 2% bounce and 0.1% complaint, no unsub failures, no Sev-1', () => {
  const v = evaluateGate([row(), row({ domain: 'b.com' }), row({ domain: 'c.com' })], NOW);
  assert.equal(v.pass, true);
  assert.deepEqual(v.qualifying, ['a.com', 'b.com', 'c.com']);
  assert.deepEqual(GATE, { minDays: 30, minDomains: 3, maxBounceRate: 0.02, maxComplaintRate: 0.001 });
});

test('gate: each failing condition keeps a domain out, with a reason', () => {
  const cases = [
    [{ firstSendAt: '2026-12-01T00:00:00Z' }, /of 30 days/],
    [{ hardBounces: 20 }, /bounce rate/],
    [{ complaints: 1 }, /complaint rate/],
    [{ unsubscribeFailures: 1 }, /unsubscribe failures/],
    [{ sev1Incidents: 1 }, /Sev-1/],
    [{ sent: 0, hardBounces: 0 }, /no sends/],
    [{ firstSendAt: 'nope' }, /no sends/],
  ];
  for (const [o, re] of cases) {
    const v = evaluateGate([row(o)], NOW);
    assert.equal(v.domains[0].ok, false, JSON.stringify(o));
    assert.match(v.domains[0].reasons.join(';'), re);
  }
  assert.equal(evaluateGate([row(), row({ domain: 'b.com' }), row({ domain: 'c.com', complaints: 5 })], NOW).pass, false);
  assert.equal(evaluateGate([row({ hardBounces: 19 })], NOW).domains[0].ok, true, '1.9% is under 2%');
});

test('gate: rejects malformed input', () => {
  assert.throws(() => evaluateGate('x'), /array/);
  assert.throws(() => evaluateGate([{ ...row(), domain: '' }]), /domain/);
  assert.throws(() => evaluateGate([row({ sent: -1 })]), /sent/);
  assert.throws(() => evaluateGate([row({ complaints: NaN })]), /complaints/);
});

test('scorecard: rates per domain and totals, null when there is nothing to divide', () => {
  const s = buildScorecard([
    { domain: 'a.com', migrated: true, sent: 200, confirmed: 30, pending: 10, hardBounces: 2, complaints: 1, flowErrors: 3, intakeMs: [100, 200, 300, 400, 900], unsubscribeMs: [50] },
    { domain: 'b.com' },
  ]);
  const a = s.domains[0], b = s.domains[1];
  assert.equal(a.confirmationRate, 0.75);
  assert.equal(a.bounceRate, 0.01);
  assert.equal(a.complaintRate, 0.005);
  assert.equal(a.p95IntakeMs, 900);
  assert.equal(a.p95UnsubscribeMs, 50);
  assert.equal(b.confirmationRate, null);
  assert.equal(b.bounceRate, null);
  assert.equal(b.p95IntakeMs, null);
  assert.equal(s.migratedDomains, 1);
  assert.equal(s.totals.sent, 200);
  assert.equal(s.totals.flowErrors, 3);
  assert.equal(s.totals.bounceRate, 0.01);
});

test('scorecard: personal data cannot get in; bad counters are rejected', () => {
  assert.throws(() => buildScorecard([{ domain: 'a.com', email: 'x@example.com' }]), /unexpected field email/);
  assert.throws(() => buildScorecard([{ domain: 'a.com', name: 'x' }]), /unexpected field name/);
  assert.throws(() => buildScorecard([{ domain: 'a.com', sent: 1.5 }]), /integer/);
  assert.throws(() => buildScorecard([{ domain: 'a.com', intakeMs: [-1] }]), /numbers/);
  assert.throws(() => buildScorecard([{}]), /domain/);
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([5, 1, 3], 50), 3);
});
