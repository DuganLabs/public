import type { ScenarioInputs, ScenarioResult, Situation, Waterfall } from '../types.js';
import { avalancheTarget, isLiabilityAmount } from '../debt/avalanche.js';
import { nextTaxThreshold } from '../tax/thresholds.js';

const SE_TAX_RESERVE_RATE = 0.33;
export const MAX_SCENARIO_INPUT = 1_000_000;

// Check each entered amount before summing. The round trip accepts $0.29
// despite binary multiplication noise, without promoting $0.009 to a cent.
export function isScenarioAmount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    value >= 0 &&
    value <= MAX_SCENARIO_INPUT &&
    Math.round(value * 100) / 100 === value
  );
}

/** Validate the household before using any residual as a debt payment. */
export function monthlyReserveIssue(situation: Situation) {
  if (situation.unverifiedLivingExpenses) return 'monthlyLivingExpenses';
  if (!isScenarioAmount(situation.liquidityFloorMonthly)) return 'liquidityFloorMonthly';
  const fixed = situation.fixedObligationsMonthly;
  const cents = Math.round(fixed * 100);
  if (!Number.isSafeInteger(cents) || fixed < 0) return 'monthlyLivingExpenses';
  // Older callers sum dollar amounts (e.g. 0.10 + 0.20). Allow that arithmetic
  // noise. An invalid debt minimum already has a distinct, explicit hold.
  if (
    Math.abs(cents / 100 - fixed) > Number.EPSILON * fixed &&
    situation.liabilities.every(
      l => l?.userId !== situation.userId || isLiabilityAmount(l.minPaymentMonthly),
    )
  )
    return 'monthlyLivingExpenses';
  return null;
}

export function routeCash(situation: Situation, inputs: ScenarioInputs): ScenarioResult {
  const { greenputMonthlyNet, oneTimeIncome = 0 } = inputs;
  if (!isScenarioAmount(greenputMonthlyNet) || !isScenarioAmount(oneTimeIncome)) {
    throw new RangeError('Scenario income must be in whole cents within the supported range.');
  }
  if (monthlyReserveIssue(situation)) throw new RangeError('Unverified monthly reserve.');
  const w2GrossAnnual = situation.incomeSources
    .filter(s => s.type === 'w2')
    .reduce((sum, s) => sum + s.grossAnnual, 0);
  const seAnnualProjection = greenputMonthlyNet * 12 + oneTimeIncome;
  const magiProjection = w2GrossAnnual + seAnnualProjection;

  const grossIn = (Math.round(greenputMonthlyNet * 100) + Math.round(oneTimeIncome * 100)) / 100;
  const taxReserve = round2(greenputMonthlyNet * SE_TAX_RESERVE_RATE);
  const fixedObligations = situation.fixedObligationsMonthly;
  const liquidityReserve = situation.liquidityFloorMonthly;

  // The unclamped residual is the one number a short month needs to show.
  // `remaining` stays clamped for the avalanche: allocating a negative
  // surplus to a debt is meaningless (and avalancheTarget guards it anyway).
  const residual = round2(
    grossIn - taxReserve - round2(fixedObligations) - round2(liquidityReserve),
  );
  const shortfall = residual < 0 ? -residual : 0;
  const remaining = Math.max(0, residual);

  const { unallocated, ...debtAvalanche } = avalancheTarget(
    situation.liabilities.filter(row => row?.userId === situation.userId),
    remaining,
    { fixedIncludingMinimums: fixedObligations },
  );

  const waterfall: Waterfall = {
    grossIn,
    taxReserve,
    fixedObligations: round2(fixedObligations),
    liquidityReserve: round2(liquidityReserve),
    debtAvalanche,
    // Retain the persisted scenario field name for historical comparisons.
    discretionary: unallocated,
    shortfall,
  };

  return {
    inputs,
    waterfall,
    nextThreshold: nextTaxThreshold(magiProjection),
    magiProjection: round2(magiProjection),
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
