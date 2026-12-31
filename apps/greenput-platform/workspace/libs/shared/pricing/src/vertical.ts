import { estimatedDurationMinutes } from './duration.ts';
import { coerceScreenAnswers, step, type Screen } from './session.ts';
import { questionKeys } from './traverse.ts';
import { validate } from './validate.ts';
import type { LoadedFlow } from './store.ts';
import type { PhotoReading } from './photo.ts';
import type { Answers, State } from './types.ts';

/** Seed job classes are stable billing identifiers. Group them without renaming them. */
export const RESIDENTIAL_ELECTRICAL = 'residential-electrical';

export type VerticalStep =
  | { status: 'question'; screen: Screen; path: string[] }
  | { status: 'review'; reason: string; terminal?: string }
  | {
      status: 'quote';
      terminal: string;
      path: string[];
      low: number;
      high: number;
      durationMinutes: number;
    };

// Quoting needs a service area and timing. Contact details belong to the
// separately approved disclosure, never the pre-disclosure question set.
function qualificationQuestion(state: State): State {
  if (
    state._from_fragment !== 'property_and_contact' ||
    state.answer?.type !== 'group' ||
    !state.answer.fields?.some((field) => field.key === 'service_zip')
  )
    return state;
  const fields = state.answer.fields.filter(
    (field) => field.key === 'service_zip' || field.key === 'timing',
  );
  return {
    ...state,
    ask: { question: 'Where and when do you need this service?' },
    answer: { ...state.answer, fields },
  };
}

// Only a separately scoped, server-read review can resolve a photo. In
// particular a JSON answer containing "reviewed" is never a review.
function reviewedPanel(reading?: PhotoReading): boolean {
  if (
    reading?.status !== 'reviewed' ||
    !['contractor_review', 'greenput_ops_review'].includes(reading.method)
  )
    return false;
  const fields = reading.fields;
  return (
    [
      'spare_capable',
      'spare_needs_tandem',
      'full_needs_subpanel',
      'service_upgrade_needed',
    ].includes(String(fields['panel_capacity'])) &&
    ['square_d', 'siemens', 'eaton', 'ge', 'murray', 'other'].includes(
      String(fields['panel_brand']),
    ) &&
    fields['aluminium_branch_visible'] === false &&
    Number.isSafeInteger(fields['panel_main_amps']) &&
    Number(fields['panel_main_amps']) > 0 &&
    Number.isSafeInteger(fields['panel_spaces_free']) &&
    Number(fields['panel_spaces_free']) >= 0
  );
}

/**
 * Web forms and conversational callers supply the same typed facts. Walk
 * the published graph, accepting only answers actually asked on this path.
 * Never trust derived fields, review status or environment switches in input.
 * No PII, graph, cost lines or authority to act escape in the result.
 */
export function qualifyVertical(
  flow: LoadedFlow,
  serviceZips: readonly string[],
  input: Answers,
  review?: PhotoReading,
): VerticalStep {
  const { machine, rateCard } = flow;
  if (
    flow.fsm.workspace_id !== null ||
    flow.version.fsm_id !== flow.fsm.id ||
    flow.fsm.slug !== machine.slug ||
    flow.fsm.vertical !== machine.vertical ||
    machine['trade'] !== 'electrical' ||
    rateCard['tuning_state'] !== 'tuned' ||
    validate(machine, rateCard).errors.length !== 0
  )
    return { status: 'review', reason: 'configuration' };
  const graph = {
    ...machine,
    states: machine.states.map(qualificationQuestion),
  };
  const answers: Answers = {};
  for (let count = 0; count <= graph.states.length; count++) {
    const zip = answers['service_zip'];
    const inArea = typeof zip === 'string' && serviceZips.includes(zip);
    const walked = step(graph, rateCard, answers, {
      in_service_area: inArea,
      rate_card_tuned: true,
    });
    if (walked.status === 'complete') {
      const { terminal, path, low, high, kind } = walked.result;
      if (
        kind !== 'quote' ||
        !inArea ||
        low === null ||
        high === null ||
        !Number.isFinite(low) ||
        !Number.isFinite(high) ||
        low <= 0 ||
        high < low ||
        walked.result.answers['authorisation_required'] === true
      )
        return { status: 'review', reason: 'qualification', terminal };
      const durationMinutes = estimatedDurationMinutes(walked.result);
      if (!Number.isSafeInteger(durationMinutes))
        return { status: 'review', reason: 'duration' };
      return { status: 'quote', terminal, path, low, high, durationMinutes };
    }
    const { screen } = walked;
    const state: State = {
      id: screen.stateId,
      kind: 'question',
      answer: screen.answer,
    };
    if (screen.answer.type === 'photo') {
      if (screen.answer.key !== 'panel_photo' || !reviewedPanel(review))
        return { status: 'review', reason: 'panel_review_required' };
      answers['panel_photo'] = review;
      continue;
    }
    const keys = questionKeys(state);
    const missing = keys.filter((key) => !Object.hasOwn(input, key));
    if (missing.length) {
      if (screen.answer.type !== 'group') return walked;
      const fields = screen.answer.fields?.filter((field) =>
        missing.includes(field.key),
      );
      return {
        ...walked,
        screen: { ...screen, answer: { ...screen.answer, fields } },
      };
    }
    const parsed = coerceScreenAnswers(state, input);
    if (!parsed.ok) return { status: 'review', reason: 'invalid_answer' };
    for (const key of keys) {
      const value = parsed.answers[key];
      if (
        value === 'unknown' ||
        value === 'cannot_find' ||
        value === 'not_sure' ||
        value === 'dont_know' ||
        (Array.isArray(value) &&
          (!Array.isArray(input[key]) ||
            value.length !== input[key].length ||
            value.includes('unknown') ||
            new Set(value).size !== value.length))
      )
        return { status: 'review', reason: 'unknown_answer' };
    }
    Object.assign(answers, parsed.answers);
  }
  return { status: 'review', reason: 'transition_limit' };
}
