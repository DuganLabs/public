import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { ServiceProposal } from '../../models/src/service-definition';
import { loadFlattenedSeed } from './seed-loader';
import { compileContribution } from './contribution';
import { step } from './session';
const { machines, rateCard } = loadFlattenedSeed(
  resolve(import.meta.dirname, '../../../../seeds/pricing'),
);
const row = {
  ask: 'Is a site walk needed?',
  why: 'Plan service.',
  yes: 'review',
  no: 'continue',
  fallback: 'review',
} as const;
describe('entry subflows', () => {
  it.each(machines)(
    'preserves every existing $slug path behind the new gate',
    (base) => {
      const input: ServiceProposal = {
        slug: base.slug,
        name: base.name,
        kind: 'question',
        baseVersionId: 'one',
        questions: [row],
      };
      const result = compileContribution(base, rateCard, input);
      if (!result) throw Error('Invalid subflow fixture');
      expect(result.fixtures).toHaveLength(3);
      expect(result.machine.states.slice(1)).toEqual(base.states);
      expect(
        step(result.machine, rateCard, { proposal_1: 'unknown' }),
      ).toMatchObject({
        status: 'complete',
        result: { kind: 'no_quote', low: null },
      });
      expect(compileContribution(base, rateCard, input)).toEqual(result);
    },
  );
  it('rejects back edges, dead questions, dangling targets and routes with no path to service', () => {
    const base = machines[0];
    for (const questions of [
      [{ ...row, yes: 1 }],
      [row, row],
      [{ ...row, no: 3 }, row],
      [{ ...row, no: 'review' as const }],
    ]) {
      expect(
        compileContribution(base, rateCard, {
          slug: base.slug,
          name: base.name,
          kind: 'subflow',
          baseVersionId: 'one',
          questions,
        }),
      ).toBeNull();
    }
  });
});
