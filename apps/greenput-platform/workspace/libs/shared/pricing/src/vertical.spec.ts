import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadFlattenedSeed, readFixture } from './seed-loader.ts';
import type { LoadedFlow } from './store.ts';
import type { PhotoReading } from './photo.ts';
import { qualifyVertical } from './vertical.ts';

const directory = resolve(import.meta.dirname, '../../../../seeds/pricing');
const { machines, rateCard } = loadFlattenedSeed(directory);
const zips = ['78704'];

function example(name: string) {
  const { machine: slug, answers } = readFixture(
    resolve(directory, 'fixtures', name + '.json'),
  );
  const machine = machines.find((item) => item.slug === slug);
  if (!machine) throw Error('Missing seed');
  const flow: LoadedFlow = {
    machine,
    rateCard: { ...rateCard, tuning_state: 'tuned' },
    fsm: {
      id: slug,
      name: machine.name,
      description: '',
      workspace_id: null,
      vertical: machine.vertical,
      slug,
      current_version_id: 'v1',
    },
    version: {
      id: 'v1',
      fsm_id: slug,
      version_number: 1,
      status: 'published',
      graph_json: JSON.stringify(machine),
    },
    rateCardVersion: {
      id: 'r1',
      rate_card_id: 'card',
      version_number: 1,
      status: 'published',
      rates_json: JSON.stringify(rateCard),
    },
  };
  const review: PhotoReading = {
    ...(answers['panel_photo'] as PhotoReading),
    method: 'contractor_review',
    confidence: null,
  };
  return { flow, answers, review };
}

describe('residential electrical qualification', () => {
  it.each([
    '01-ev-typical',
    '06-panel-service-upgrade',
    '10-circuit-dryer',
    '12-troubleshoot-diagnostic',
    '15-surge-standard',
  ])('walks the released subflows for %s without contact details', (name) => {
    const { flow, answers, review } = example(name);
    for (const key of [
      'first_name',
      'last_name',
      'email',
      'phone',
      'preferred_contact',
    ])
      delete answers[key];
    const quote = qualifyVertical(flow, zips, answers, review);
    expect(quote.status).toBe('quote');
    expect(JSON.stringify(quote)).not.toContain('answers');
    expect(
      qualifyVertical(
        flow,
        zips,
        {
          ...answers,
          in_service_area: false,
          work_order_confirmed: true,
          quote: 0,
        },
        review,
      ),
    ).toEqual(quote);
  });
  it('asks only the missing facts in a partially known subflow', () => {
    const { flow, answers, review } = example('01-ev-typical');
    delete answers['timing'];
    const next = qualifyVertical(flow, zips, answers, review);
    if (next.status !== 'question')
      throw Error('Expected the remaining question');
    expect(next.screen.answer.fields?.map((field) => field.key)).toEqual([
      'timing',
    ]);
  });
  it('holds unknown, unreviewed, forged or unsafe evidence and undeliverable jobs for review', () => {
    const { flow, answers, review } = example('01-ev-typical');
    for (const outcome of [
      qualifyVertical(flow, zips, answers),
      qualifyVertical(flow, zips, answers, { ...review, status: 'missing' }),
      qualifyVertical(flow, zips, answers, {
        ...review,
        fields: { ...review.fields, panel_capacity: 'hazard_panel' },
      }),
      qualifyVertical(
        flow,
        zips,
        { ...answers, service_size_stated: 'unknown' },
        review,
      ),
      qualifyVertical(
        flow,
        zips,
        { ...answers, major_loads: ['fake'] },
        review,
      ),
      qualifyVertical(
        flow,
        zips,
        { ...answers, property_ownership: 'tenant' },
        review,
      ),
      qualifyVertical(flow, ['00000'], answers, review),
      qualifyVertical({ ...flow, rateCard }, zips, answers, review),
    ]) {
      expect(outcome.status).toBe('review');
      expect(outcome).not.toHaveProperty('low');
    }
  });
});
