import { LIABILITY_TYPES, type Liability, type Waterfall } from '../types.js';

export type AvalancheAllocation = Waterfall['debtAvalanche'] & {
  /** Whole cents left after every eligible balance has been considered. */
  unallocated: number;
};

// A cent amount must round-trip, even when amount * 100 is just below
// an integer (for example, 0.29). Keep limits specific to each field.
export function isLiabilityAmount(amount: number): boolean {
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) && amount >= 0 && cents / 100 === amount;
}

// Never round up past the recorded balance. Comparing in dollars also avoids
// losing a cent when, for example, 0.29 * 100 is slightly less than 29.
function availableCents(value: number): number {
  const cents = Math.round(value * 100);
  if (!Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(cents)) return 0;
  return cents / 100 > value ? cents - 1 : cents;
}

// Match the liability write contract, including rows from older snapshots.
function eligible(row: Liability): boolean {
  return (
    Number.isSafeInteger(row.id) &&
    row.id > 0 &&
    Number.isSafeInteger(row.userId) &&
    row.userId > 0 &&
    typeof row.label === 'string' &&
    row.label.trim().length > 0 &&
    row.label.length <= 120 &&
    LIABILITY_TYPES.includes(row.type) &&
    availableCents(row.principal) > 0 &&
    row.principal <= 10_000_000 &&
    Number.isFinite(row.rateApr) &&
    row.rateApr >= 0 &&
    row.rateApr <= 1 &&
    Number.isFinite(row.minPaymentMonthly) &&
    row.minPaymentMonthly >= 0 &&
    row.minPaymentMonthly <= 1_000_000 &&
    Number.isInteger(row.priority) &&
    row.priority >= 1 &&
    row.priority <= 1_000
  );
}

export function avalancheOrder(
  a: Pick<Liability, 'id' | 'rateApr' | 'priority'>,
  b: Pick<Liability, 'id' | 'rateApr' | 'priority'>,
): number {
  return b.rateApr - a.rateApr || a.priority - b.priority || a.id - b.id;
}

export function avalancheTarget(
  liabilities: readonly Liability[],
  surplus: number,
  // Only the monthly runner knows these same debts' minimums are already
  // inside fixed obligations. A standalone surplus has no such evidence.
  monthly?: { fixedIncludingMinimums: number },
): AvalancheAllocation {
  const available = availableCents(surplus);
  const none = { liabilityId: null, amount: 0, allocations: [], unallocated: available / 100 };
  const seen = new Set<number>();
  const candidates: { row: Liability; capacity: number }[] = [];
  let owner: number | undefined;
  let fixedCents = monthly ? Math.round(monthly.fixedIncludingMinimums * 100) : 0;
  if (!Number.isSafeInteger(fixedCents) || fixedCents < 0) return { ...none, withheld: 'minimums' };
  for (const row of liabilities) {
    if (!row) continue;
    if (seen.has(row.id)) return none; // A duplicated ID cannot identify one balance.
    seen.add(row.id);
    const minimum = monthly ? Math.round(row.minPaymentMonthly * 100) : 0;
    // Never infer a smaller minimum from an inconsistent aggregate or
    // silently round a fractional-cent minimum into a usable balance.
    if (monthly && (!isLiabilityAmount(row.minPaymentMonthly) || minimum > fixedCents))
      return { ...none, withheld: 'minimums' };
    fixedCents -= minimum;
    // A monthly preview must not infer a payoff amount from a fractional
    // balance. Keep its valid minimum reserved and continue to the next row.
    if (monthly && !isLiabilityAmount(row.principal)) continue;
    if (!eligible(row)) continue;
    if (owner !== undefined && owner !== row.userId) return none;
    owner = row.userId;
    // For the extra payment cap only, the full reserved minimum could
    // reduce principal. This does not assert a settlement or payoff quote.
    const capacity = availableCents(row.principal) - minimum;
    if (capacity > 0) candidates.push({ row, capacity });
  }
  if (!available) return none;
  let remaining = available;
  const allocations = [];
  for (const { row: target, capacity } of candidates.sort((a, b) => avalancheOrder(a.row, b.row))) {
    const cents = Math.min(remaining, capacity);
    allocations.push({ liabilityId: target.id, amount: cents / 100 });
    remaining -= cents;
    if (!remaining) break;
  }
  return {
    // Never attach a multi-balance total to a single liability.
    liabilityId: allocations.length === 1 ? allocations[0].liabilityId : null,
    amount: (available - remaining) / 100,
    allocations,
    unallocated: remaining / 100,
  };
}
