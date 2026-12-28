import type { ServiceDefinition } from '../../models/src/service-definition.ts';
import {
  resolveLeadRate,
  SERVICE_TO_ELECTRICAL_SERVICE,
} from '../../models/src/lead-rate-card.ts';
import { validate } from './validate.ts';
import { evaluate } from './evaluate.ts';
import { estimatedDurationMinutes } from './duration.ts';
import { qualifies } from './lead.ts';
import type { Machine, RateCard, State } from './types.ts';

export type { ServiceDefinition } from '../../models/src/service-definition.ts';

/**
 * Compile a bounded authoring format into the existing engine. The server owns
 * answer keys, edge order, cost expressions, contact fields and the no-price
 * fallback. No submitted expression, script or rate-card path is interpreted.
 */
export function compileServiceDefinition(input: ServiceDefinition) {
  const rate = resolveLeadRate(input.slug);
  if (!rate || !Number.isFinite(rate.priceUsd)) return null;
  const vertical = SERVICE_TO_ELECTRICAL_SERVICE[input.slug] ?? rate.vertical;
  const leadRate = resolveLeadRate(vertical);
  if (
    !leadRate ||
    leadRate.priceUsd !== rate.priceUsd ||
    leadRate.vertical !== rate.vertical
  )
    return null;
  const { slug, name, qualification } = input;
  const pass: Record<string, string> = {};
  const states: State[] = qualification.map(
    ({ question, why, qualifiesWhen }, i) => {
      const key = 'qualification_' + i;
      pass[key] = qualifiesWhen;
      return {
        id: key,
        kind: 'question',
        ask: { question, why },
        answer: {
          type: 'choice',
          key,
          required: true,
          exhaustive: true,
          options: [
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
            { value: 'unknown', label: 'Not sure' },
          ],
        },
        next: [
          {
            when: { var: key, eq: qualifiesWhen },
            go:
              i + 1 === qualification.length
                ? 'contact'
                : 'qualification_' + (i + 1),
          },
          { always: true, go: 'review' },
        ],
      };
    },
  );
  states.push({
    id: 'contact',
    kind: 'question',
    ask: {
      question: 'Where can we reach you?',
      why: 'The business needs a way to follow up about this quote.',
    },
    answer: {
      type: 'group',
      fields: [
        {
          key: 'first_name',
          type: 'text',
          label: 'First name',
          required: true,
        },
        { key: 'email', type: 'email', label: 'Email address', required: true },
      ],
    },
    next: [{ always: true, go: 'price' }],
  });
  const machine: Machine = {
    slug,
    name,
    vertical,
    entry: 'qualification_0',
    states,
    meta: {
      homeowner_title: name,
      homeowner_intro: input.description,
      typical_question_count: states.length,
    },
    terminals: [
      {
        id: 'review',
        kind: 'no_quote',
        title: 'This needs a review',
        body: 'Contact the business to discuss your answers before booking.',
      },
      {
        id: 'price',
        kind: 'quote',
        title: name,
        line_items: [
          {
            id: 'work',
            kind: 'labour',
            label: name,
            qty: { base: input.durationMinutes / 60 },
            rate: 'labour.hourly',
          },
        ],
      },
    ],
  };
  const rateCard: RateCard = {
    slug,
    name,
    labour: { hourly: input.hourlyRateCents / 100 },
    materials: { catalog: {} },
    fees: { minimum_job: 0 },
    uncertainty: {
      base_spread_pct: input.spreadPercent,
      max_spread_pct: input.spreadPercent,
      skew: 0.5,
      flat_pad_usd: 0,
      round_to: 0.01,
    },
  };
  const report = validate(machine, rateCard);
  if (report.errors.length) return null;
  // Evaluate every possible failing branch as well as the only qualifying
  // path. Preview never starts a session or writes the stand-in answers.
  for (const key of Object.keys(pass)) {
    for (const value of ['unknown', pass[key] === 'yes' ? 'no' : 'yes']) {
      if (
        evaluate(machine, rateCard, { ...pass, [key]: value }).kind !==
        'no_quote'
      )
        return null;
    }
  }
  const quote = evaluate(machine, rateCard, {
    ...pass,
    first_name: 'Preview',
    email: 'preview@example.invalid',
  });
  if (
    !qualifies(quote) ||
    quote.low === null ||
    quote.high === null ||
    !Number.isFinite(quote.high) ||
    !(quote.low > 0 && quote.low <= quote.high)
  )
    return null;
  return {
    machine,
    rateCard,
    preview: {
      questions: report.depth,
      appointmentMinutes: estimatedDurationMinutes(quote),
      low: quote.low,
      high: quote.high,
      vertical,
    },
  };
}
