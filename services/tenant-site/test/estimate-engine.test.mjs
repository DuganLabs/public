// Exercise the production compiler, qualification graph and scheduler offline.
// No Worker, customer identity, contact submission or booking is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileServiceDefinition } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/service-definition.ts';
import { step } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/session.ts';
import { validZone } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/store.ts';
import { generateSlots } from '../../../apps/greenput-platform/workspace/libs/shared/scheduling/src/slots.ts';

const definition = {
  slug: 'ev-charger-install', name: 'Sample service', description: 'Synthetic estimate for local review.',
  qualification: [
    { question: 'Is the site accessible?', why: 'Access is required for this example.', qualifiesWhen: 'yes' },
    { question: 'Is a separate inspection needed?', why: 'An inspection needs a review.', qualifiesWhen: 'no' },
  ],
  durationMinutes: 75, hourlyRateCents: 10000, spreadPercent: 10,
};

test('only the qualified path reaches the estimate boundary, and work is priced before rounding the visit', () => {
  assert.equal(compileServiceDefinition({ ...definition, slug: 'unmapped-service' }), null);
  const { machine, rateCard, preview } = compileServiceDefinition(definition);
  assert.deepEqual([preview.low, preview.high, preview.appointmentMinutes], [118.75, 131.25, 90]);
  const answer = (first, second) => step(machine, rateCard, { qualification_0: first, qualification_1: second });
  assert.equal(answer('yes', 'no').screen.stateId, 'contact');
  for (const result of [answer('no'), answer('unknown'), answer('yes', 'yes'), answer('yes', 'unknown')]) {
    assert.equal(result.status, 'complete');
    assert.deepEqual([result.result.kind, result.result.low, result.result.high], ['no_quote', null, null]);
  }
});

test('the shared scheduler fits the rounded visit plus travel on a half-hour start and honors dated closures', () => {
  const { preview } = compileServiceDefinition(definition);
  const input = {
    availability: [{ weekday: 1, isOpen: true, opensAt: '09:01', closesAt: '11:30' }],
    exceptions: [], jobs: [], timezone: 'UTC', now: new Date('2026-01-05T06:00:00Z'),
    durationMinutes: preview.appointmentMinutes, leadHours: 0, horizonDays: 1, travelBufferMinutes: 30, concurrency: 1,
  };
  assert.ok(validZone(input));
  assert.equal(validZone({ timezone: 'Unknown/Region' }), false);
  assert.deepEqual(generateSlots(input), [
    { startUtc: '2026-01-05T09:30:00.000Z', endUtc: '2026-01-05T11:00:00.000Z' },
  ]);
  assert.deepEqual(generateSlots({ ...input, travelBufferMinutes: 31 }), []);
  assert.deepEqual(generateSlots({ ...input, exceptions: [{ date: '2026-01-05', isOpen: false }] }), []);
});
