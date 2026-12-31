import type {
  ServiceProposal,
  ServiceSubmission,
} from '../../models/src/service-definition.ts';
import type { Machine, RateCard, State, Answers } from './types.ts';
import { step } from './session.ts';
import { validate } from './validate.ts';

/**
 * Providers describe only questions and forward branches. A new service reuses
 * a reviewed service's complete pricing and safety path. No branch can jump
 * into the base, bypass a check, override costs or supply executable guards.
 */
export function compileContribution(
  base: Machine,
  rates: RateCard,
  input: ServiceProposal,
) {
  if (
    base['trade'] !== 'electrical' ||
    (input.kind === 'service'
      ? input.slug === base.slug
      : input.slug !== base.slug || input.name !== base.name) ||
    (input.kind === 'question' && input.questions.length !== 1) ||
    input.questions.length < 1 ||
    input.questions.length > 6
  )
    return null;
  const previous = base.states.filter((s) =>
    s.id.startsWith('proposal_'),
  ).length;
  if (previous + input.questions.length > 12) return null;
  const key = (n: number) => 'proposal_' + (n + previous);
  const review = key(1) + '_review';
  const route = (to: 'continue' | 'review' | number) =>
    typeof to === 'number' ? key(to) : to === 'continue' ? base.entry : review;
  const states: State[] = [];
  const reached = new Set([1]);
  const paths = new Map([[1, 1]]);
  let exits = 0;
  for (const [i, row] of input.questions.entries()) {
    const n = i + 1;
    if (!reached.has(n) || row.fallback !== 'review' || row.yes === row.no)
      return null;
    for (const to of [row.yes, row.no]) {
      if (to === 'continue') exits += paths.get(n) ?? 0;
      else if (to !== 'review') {
        if (!Number.isInteger(to) || to <= n || to > input.questions.length)
          return null;
        reached.add(to);
        paths.set(to, (paths.get(to) ?? 0) + (paths.get(n) ?? 0));
      }
    }
    const id = key(n);
    states.push({
      id,
      kind: 'question',
      ask: { question: row.ask, why: row.why },
      answer: {
        type: 'choice',
        key: id,
        required: true,
        unknown_option: true,
        options: [
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
          { value: 'unknown', label: 'Not sure' },
        ],
      },
      next: [
        { when: { var: id, eq: 'yes' }, go: route(row.yes) },
        { when: { var: id, eq: 'no' }, go: route(row.no) },
        { always: true, go: review },
      ],
    });
  }
  // Limit total fan-out across successive publications before running the
  // existing path validator. This also bounds exhaustive fixture generation.
  const branches = exits * Number(base['proposal_paths'] ?? 1);
  if (!Number.isSafeInteger(branches) || branches < 1 || branches > 8)
    return null;
  const machine: Machine = {
    ...base,
    slug: input.slug,
    name: input.name,
    entry: key(1),
    proposal_paths: branches,
    includes_fragments: [...(base.includes_fragments ?? []), key(1)],
    states: [...states, ...base.states],
    terminals: [
      ...base.terminals,
      { id: review, kind: 'no_quote', title: 'Review required' },
    ],
    meta: { ...base.meta, homeowner_title: input.name },
  };
  const report = validate(machine, rates);
  if (report.errors.length || report.depth > 32) return null;
  const fixtures: ServiceSubmission['fixtures'] = [];
  function walk(n: number, answers: Answers, choices: string[]): boolean {
    const next = step(machine, rates, answers);
    if (next.status !== 'question' || next.screen.stateId !== key(n))
      return false;
    const row = input.questions[n - 1];
    for (const choice of ['yes', 'no', 'unknown'] as const) {
      const to = choice === 'unknown' ? row.fallback : row[choice];
      const values = { ...answers, [key(n)]: choice };
      const path = [...choices, choice];
      if (typeof to === 'number') {
        if (!walk(to, values, path)) return false;
      } else {
        const result = step(machine, rates, values);
        if (
          to === 'continue'
            ? result.status !== 'question' || !result.path.includes(base.entry)
            : result.status !== 'complete' ||
              result.result.terminal !== review ||
              result.result.low !== null
        )
          return false;
        fixtures.push({ answers: path, outcome: to });
      }
    }
    return true;
  }
  return walk(1, {}, []) ? { machine, fixtures } : null;
}
