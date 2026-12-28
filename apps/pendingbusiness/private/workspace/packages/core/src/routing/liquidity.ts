/**
 * A dated, single-ledger exercise in integer cents. No monthly extrapolation,
 * wall clock, provider requests, payment instructions or persistence.
 */
export interface CashEntry {
  id: string;
  date: string;
  state: 'settled' | 'pending';
  direction: 'in' | 'out';
  amountCents: number;
  /** Only an explicit outgoing link can reduce an open obligation. */
  obligationId?: string;
}

export interface CashObligation {
  id: string;
  deadline: string;
  /** Amount still owed at the start of the first day. */
  amountCents: number;
}

export interface DailyLiquidityInput {
  start: string;
  asOf: string;
  through: string;
  openingSettledCents: number | null;
  observedClose: { date: string; settledCents: number } | null;
  floorCents: number | null;
  /** Complete current states from start through asOf. null means unavailable. */
  entries: readonly CashEntry[] | null;
  /** Open obligations including overdue items. null means unavailable. */
  obligations: readonly CashObligation[] | null;
}

export interface LiquidityDay {
  date: string;
  settledInCents: number;
  settledOutCents: number;
  pendingInCents: number;
  pendingOutCents: number;
  /** Amount newly reserved, including any linked payments counted early. */
  reservedCents: number;
  /** No settled observation is projected beyond asOf. */
  settledCloseCents: number | null;
  lowCents: number;
  closeAfterReservesCents: number;
  shortfallCents: number;
}

type UnknownReason =
  | 'window'
  | 'missing-evidence'
  | 'stale-observation'
  | 'invalid-amount'
  | 'invalid-obligation'
  | 'invalid-entry'
  | 'ambiguous-link'
  | 'bounds'
  | 'unreconciled';

export type DailyLiquidity =
  | { status: 'unknown'; reason: UnknownReason; differenceCents: number | null }
  | {
      status: 'shortfall' | 'covered';
      differenceCents: 0;
      days: LiquidityDay[];
      firstShortfall: string | null;
      peakShortfallCents: number;
    };

// Computation bounds only. The caller supplies the horizon and reserve floor.
const MAX_DAYS = 31;
const MAX_RECORDS = 512;
const DAY = 86_400_000;

function day(date: string): number {
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) return NaN;
  const ms = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return NaN;
  return ms / DAY;
}

function validId(id: string): boolean {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && id.trim() === id;
}

function unknown(reason: UnknownReason, differenceCents: number | null = null): DailyLiquidity {
  return { status: 'unknown', reason, differenceCents };
}

export function assessDailyLiquidity(input: DailyLiquidityInput): DailyLiquidity {
  const start = day(input.start);
  const asOf = day(input.asOf);
  const end = day(input.through);
  if (!(start <= asOf && asOf <= end && end - start < MAX_DAYS)) return unknown('window');

  const {
    openingSettledCents: opening,
    observedClose,
    floorCents: floor,
    entries,
    obligations,
  } = input;
  if (
    opening == null ||
    !observedClose ||
    floor == null ||
    !Array.isArray(entries) ||
    !Array.isArray(obligations)
  )
    return unknown('missing-evidence');
  if (observedClose.date !== input.asOf) return unknown('stale-observation');
  if (entries.length + obligations.length > MAX_RECORDS) return unknown('bounds');
  if (![opening, observedClose.settledCents, floor].every(Number.isSafeInteger) || floor < 0)
    return unknown('invalid-amount');

  // Bound even intermediate sums. Absolute magnitudes include both observed
  // balances so subtraction for reconciliation cannot lose a cent either.
  let magnitude = Math.abs(opening) + Math.abs(observedClose.settledCents) + floor;
  const days: LiquidityDay[] = Array.from({ length: end - start + 1 }, (_, i) => ({
    date: new Date((start + i) * DAY).toISOString().slice(0, 10),
    settledInCents: 0,
    settledOutCents: 0,
    pendingInCents: 0,
    pendingOutCents: 0,
    reservedCents: 0,
    settledCloseCents: null,
    lowCents: 0,
    closeAfterReservesCents: 0,
    shortfallCents: 0,
  }));
  const due = new Map<string, { index: number; remaining: number }>();
  for (const obligation of obligations) {
    if (
      !obligation ||
      !validId(obligation.id) ||
      due.has(obligation.id) ||
      !Number.isSafeInteger(obligation.amountCents) ||
      obligation.amountCents <= 0
    )
      return unknown('invalid-obligation');
    const deadline = day(obligation.deadline);
    if (!Number.isFinite(deadline)) return unknown('invalid-obligation');
    magnitude += obligation.amountCents;
    due.set(obligation.id, {
      index: Math.max(0, deadline - start),
      remaining: obligation.amountCents,
    });
  }

  const seen = new Set<string>();
  for (const entry of entries) {
    if (
      !entry ||
      !validId(entry.id) ||
      seen.has(entry.id) ||
      !Number.isSafeInteger(entry.amountCents) ||
      entry.amountCents <= 0 ||
      (entry.direction !== 'in' && entry.direction !== 'out') ||
      (entry.state !== 'settled' && entry.state !== 'pending')
    )
      return unknown('invalid-entry');
    const date = day(entry.date);
    if (!(start <= date && date <= asOf)) return unknown('invalid-entry');
    seen.add(entry.id);
    const amount = entry.amountCents;
    magnitude += amount;
    const row = days[date - start];
    if (entry.direction === 'in') {
      if (entry.obligationId !== undefined) return unknown('ambiguous-link');
      if (entry.state === 'settled') row.settledInCents += amount;
      else row.pendingInCents += amount;
      continue;
    }
    if (entry.state === 'settled') row.settledOutCents += amount;
    else row.pendingOutCents += amount;

    // Count each outgoing cent once at the earlier of its date and deadline.
    // A payment recorded late must not erase a prior day's shortfall.
    let reserve = row;
    if (entry.obligationId !== undefined) {
      const obligation = due.get(entry.obligationId);
      if (!obligation || amount > obligation.remaining) return unknown('ambiguous-link');
      obligation.remaining -= amount;
      reserve = days[Math.min(date - start, obligation.index)];
    }
    reserve.reservedCents += amount;
  }
  if (!Number.isSafeInteger(magnitude)) return unknown('bounds');
  for (const { index, remaining } of due.values()) {
    if (index < days.length) days[index].reservedCents += remaining;
  }

  let settled = opening;
  let available = opening;
  let peakShortfallCents = 0;
  let firstShortfall: string | null = null;
  for (const row of days) {
    settled += row.settledInCents - row.settledOutCents;
    if (row.date <= input.asOf) row.settledCloseCents = settled;
    // Without intraday timestamps, do not rely on same-day incoming money
    // to cover outgoing commitments. Pending income never enters cash.
    row.lowCents = available - row.reservedCents;
    row.shortfallCents = Math.max(0, floor - row.lowCents);
    if (row.shortfallCents > 0) firstShortfall ??= row.date;
    peakShortfallCents = Math.max(peakShortfallCents, row.shortfallCents);
    available = row.lowCents + row.settledInCents;
    row.closeAfterReservesCents = available;
  }
  const difference = observedClose.settledCents - settled;
  if (difference !== 0) return unknown('unreconciled', difference);
  return {
    status: firstShortfall ? 'shortfall' : 'covered',
    differenceCents: 0,
    days,
    firstShortfall,
    peakShortfallCents,
  };
}

export interface ExampleCashMetrics {
  method: 'preview' | 'autopay';
  lowestCents: number;
  peakShortfallCents: number;
  daysBelowFloor: number;
}

/**
 * Matched fictional histories for the dashboard. The two selectors change
 * only the example deposit and bill deadline, never any account or policy.
 */
export function compareDailyExample(choice: string, deadline = '2028-03-01') {
  if (choice !== 'pending' && choice !== 'settled' && choice !== 'mismatch') return null;
  const start = '2028-02-28';
  const asOf = '2028-02-29';
  const through = '2028-03-01';
  if (deadline !== asOf && deadline !== through) return null;
  const openingSettledCents = 10000;
  const floorCents = 2000;
  // Independent closing observations, not sums derived from the entries.
  const settledCents = { pending: 7000, settled: 13000, mismatch: 12999 }[choice];
  const bill = { id: 'bill', deadline, amountCents: 9000 };
  const payment: CashEntry = {
    id: 'payment',
    date: start,
    direction: 'out',
    state: 'settled',
    amountCents: 3000,
    obligationId: bill.id,
  };
  const deposit: CashEntry = {
    id: 'deposit',
    date: asOf,
    direction: 'in',
    state: choice === 'pending' ? 'pending' : 'settled',
    amountCents: 6000,
  };
  const result = assessDailyLiquidity({
    start,
    asOf,
    through,
    openingSettledCents,
    floorCents,
    observedClose: { date: asOf, settledCents },
    obligations: [bill],
    entries: [payment, deposit],
  });
  if (result.status === 'unknown') return { settledCents, result, comparison: null };

  // Replay the identical events with an ordinary due-date debit for the
  // unpaid amount. This path uses no preview reserves, lows or gap values.
  // Neither path assumes credit, fees, interest or an intraday arrival time.
  let cash = openingSettledCents;
  const autopay = [start, asOf, through].map(date => {
    if (date === payment.date) cash -= payment.amountCents;
    if (date === bill.deadline) cash -= bill.amountCents - payment.amountCents;
    const low = cash;
    if (date === deposit.date && deposit.state === 'settled') cash += deposit.amountCents;
    return low;
  });
  const preview = result.days.map(row => row.lowCents);
  const metrics = (method: ExampleCashMetrics['method'], lows: number[]): ExampleCashMetrics => {
    const lowestCents = Math.min(...lows);
    return {
      method,
      lowestCents,
      peakShortfallCents: Math.max(0, floorCents - lowestCents),
      daysBelowFloor: lows.filter(low => low < floorCents).length,
    };
  };
  return {
    settledCents,
    result,
    comparison: {
      sameDailyLows: preview.every((low, i) => low === autopay[i]),
      rows: [metrics('preview', preview), metrics('autopay', autopay)],
    },
  };
}
