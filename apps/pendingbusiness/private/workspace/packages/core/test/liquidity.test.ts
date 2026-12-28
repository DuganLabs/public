import { describe, expect, it } from 'vitest';
import {
  assessDailyLiquidity,
  compareDailyExample,
  type CashEntry,
  type DailyLiquidityInput,
} from '../src/index.js';

const start = '2028-02-28';
const asOf = '2028-02-29';
const through = '2028-03-01';
const opening = 1_000;
const base: DailyLiquidityInput = {
  start,
  asOf,
  through,
  openingSettledCents: opening,
  observedClose: { date: asOf, settledCents: opening },
  floorCents: 200,
  entries: [],
  obligations: [],
};
const obligation = { id: 'due', deadline: asOf, amountCents: 801 };
const debit: CashEntry = {
  id: 'a',
  date: start,
  direction: 'out',
  state: 'pending',
  amountCents: 300,
};
const income: CashEntry = {
  id: 'b',
  date: asOf,
  direction: 'in',
  state: 'settled',
  amountCents: 600,
};

function assess(changes: Partial<DailyLiquidityInput>) {
  return assessDailyLiquidity({ ...base, ...changes });
}

function known(changes: Partial<DailyLiquidityInput>) {
  const result = assess(changes);
  if (result.status === 'unknown') throw new Error(result.reason);
  return result;
}

describe('ordinary autopay on matched fictional histories', () => {
  it.each([
    { choice: 'pending', close: 7000, finalLow: 1000, gap: 1000, days: 1 },
    { choice: 'settled', close: 13000, finalLow: 7000, gap: 0, days: 0 },
  ])('finds no difference on the $choice history', ({ choice, close, finalLow, gap, days }) => {
    const example = compareDailyExample(choice);
    if (!example || example.result.status === 'unknown')
      throw new Error('expected reconciled history');
    // Independent expectations in cents. The $30 payment leaves $60 due,
    // and a deposit can count only after the February 29 low.
    expect(example.settledCents).toBe(close);
    expect(
      example.result.days.map(day => [
        day.date,
        day.settledCloseCents,
        day.reservedCents,
        day.lowCents,
      ]),
    ).toEqual([
      [start, 7000, 3000, 7000],
      [asOf, close, 0, 7000],
      [through, null, 6000, finalLow],
    ]);
    expect(example.result.peakShortfallCents).toBe(gap);
    expect(example.result.firstShortfall).toBe(days ? through : null);
    expect(example.comparison).toEqual({
      sameDailyLows: true,
      rows: [
        { method: 'preview', lowestCents: finalLow, peakShortfallCents: gap, daysBelowFloor: days },
        { method: 'autopay', lowestCents: finalLow, peakShortfallCents: gap, daysBelowFloor: days },
      ],
    });
  });

  it('withholds both paths on a one-cent mismatch, even after a reconciled example', () => {
    const prior = compareDailyExample('settled');
    expect(compareDailyExample('mismatch')).toEqual({
      settledCents: 12999,
      result: { status: 'unknown', reason: 'unreconciled', differenceCents: -1 },
      comparison: null,
    });
    expect(compareDailyExample('')).toBeNull();
    expect(compareDailyExample('anything else')).toBeNull();
    expect(compareDailyExample('settled')).toEqual(prior);
  });

  it.each([
    { choice: 'pending', close: 7000, nextLow: 1000, days: 2 },
    { choice: 'settled', close: 13000, nextLow: 7000, days: 1 },
  ])(
    'counts the same-day bill before the $choice deposit in both paths',
    ({ choice, close, nextLow, days }) => {
      const example = compareDailyExample(choice, asOf);
      if (!example || example.result.status !== 'shortfall') throw new Error('expected timing gap');
      expect(example.result.firstShortfall).toBe(asOf);
      expect(example.result.days.map(day => [day.reservedCents, day.lowCents])).toEqual([
        [3000, 7000],
        [6000, 1000],
        [0, nextLow],
      ]);
      expect(example.result.days[1]?.settledCloseCents).toBe(close);
      expect(example.comparison).toEqual({
        sameDailyLows: true,
        rows: [
          { method: 'preview', lowestCents: 1000, peakShortfallCents: 1000, daysBelowFloor: days },
          { method: 'autopay', lowestCents: 1000, peakShortfallCents: 1000, daysBelowFloor: days },
        ],
      });
      expect(compareDailyExample(choice, through)).toEqual(compareDailyExample(choice));
    },
  );

  it('accepts only the two fictional deadlines and never compares a mismatched close', () => {
    expect(compareDailyExample('settled', start)).toBeNull();
    expect(compareDailyExample('settled', '')).toBeNull();
    for (const deadline of [asOf, through]) {
      expect(compareDailyExample('mismatch', deadline)).toEqual({
        settledCents: 12999,
        result: { status: 'unknown', reason: 'unreconciled', differenceCents: -1 },
        comparison: null,
      });
    }
  });
});

describe('daily liquidity evidence', () => {
  it('keeps a one-cent deadline gap visible despite a later positive close', () => {
    const result = known({
      obligations: [obligation],
      entries: [income],
      observedClose: { date: asOf, settledCents: 1_600 },
    });
    expect(result.status).toBe('shortfall');
    expect(result.firstShortfall).toBe(asOf);
    expect(result.peakShortfallCents).toBe(1);
    expect(result.days.map(row => row.date)).toEqual([start, asOf, through]);
    expect(result.days[1]).toMatchObject({
      settledCloseCents: 1_600,
      lowCents: 199,
      closeAfterReservesCents: 799,
      shortfallCents: 1,
    });
    expect(result.days[2]).toMatchObject({ settledCloseCents: null, shortfallCents: 0 });
  });

  it('reserves pending debits but excludes pending income, even with an unchanged settled balance', () => {
    const pending = { ...income, state: 'pending' as const };
    const due = { ...obligation, deadline: through, amountCents: 501 };
    const result = known({ entries: [debit, pending], obligations: [due] });
    expect(result.days[0]).toMatchObject({
      pendingOutCents: 300,
      settledCloseCents: 1_000,
      lowCents: 700,
    });
    expect(result.days[1]).toMatchObject({
      pendingInCents: 600,
      settledCloseCents: 1_000,
      lowCents: 700,
    });
    expect(result.firstShortfall).toBe(through);
    expect(result.peakShortfallCents).toBe(1);
    const settled = known({
      entries: [debit, income],
      obligations: [due],
      observedClose: { date: asOf, settledCents: 1_600 },
    });
    expect(settled.status).toBe('covered');
    expect(settled.days[2].lowCents).toBe(799);
    expect(settled.firstShortfall).toBeNull();
  });

  it('counts each linked cent once and reconciles a partial settlement separately from pending money', () => {
    const payment = { ...debit, obligationId: obligation.id };
    const posted = { ...payment, id: 'c', state: 'settled' as const, amountCents: 200 };
    const snapshot = {
      entries: Object.freeze([posted, payment]),
      obligations: [obligation],
      observedClose: { date: asOf, settledCents: 800 },
    };
    const result = known(snapshot);
    expect(result.days.map(row => row.reservedCents)).toEqual([500, 301, 0]);
    expect(result.days[0]).toMatchObject({ settledCloseCents: 800, closeAfterReservesCents: 500 });
    expect(result.peakShortfallCents).toBe(1);
    expect(result).toEqual(known({ ...snapshot, entries: [payment, posted] }));
    expect(result).toEqual(known(snapshot));
    expect(JSON.stringify(result)).not.toContain('obligationId');
  });

  it('charges overdue obligations on day one even if linked debits settle later', () => {
    const result = known({
      obligations: [{ ...obligation, deadline: '2028-02-27' }],
      entries: [
        { ...debit, obligationId: obligation.id, date: asOf, state: 'settled', amountCents: 801 },
      ],
      observedClose: { date: asOf, settledCents: 199 },
    });
    expect(result.firstShortfall).toBe(start);
    expect(result.days.map(row => row.reservedCents)).toEqual([801, 0, 0]);
    expect(result.days.map(row => row.settledCloseCents)).toEqual([1_000, 199, null]);
  });

  it('does not sweep later obligations into this period or breach an exact floor', () => {
    const result = known({
      obligations: [
        { ...obligation, amountCents: 800 },
        { ...obligation, id: 'later', deadline: '2028-03-02' },
      ],
    });
    expect(result.status).toBe('covered');
    expect(result.days[2].lowCents).toBe(200);
    expect(result.peakShortfallCents).toBe(0);
  });

  it('retains a negative opening balance and applies the floor once', () => {
    const result = known({
      openingSettledCents: -10,
      observedClose: { date: asOf, settledCents: -10 },
    });
    expect(result.days.map(row => row.shortfallCents)).toEqual([210, 210, 210]);
    expect(result.peakShortfallCents).toBe(210);
  });

  it.each([-1, 1])(
    'reports the signed reconciliation difference of %s without claiming coverage',
    delta => {
      expect(assess({ observedClose: { date: asOf, settledCents: opening + delta } })).toEqual({
        status: 'unknown',
        reason: 'unreconciled',
        differenceCents: delta,
      });
    },
  );

  it('requires dated closing evidence, a floor and complete ledger and obligation lists', () => {
    for (const key of [
      'openingSettledCents',
      'observedClose',
      'floorCents',
      'obligations',
      'entries',
    ]) {
      expect(assess({ [key]: null })).toMatchObject({
        status: 'unknown',
        reason: 'missing-evidence',
      });
    }
    expect(assess({ observedClose: { date: start, settledCents: opening } })).toMatchObject({
      status: 'unknown',
      reason: 'stale-observation',
    });
  });

  it('rejects duplicate states, ambiguous links, impossible dates and invalid cents', () => {
    const invalid: Partial<DailyLiquidityInput>[] = [
      { start: '2028-02-30' },
      { asOf: '2028-03-02' },
      { through: start },
      { floorCents: -1 },
      { floorCents: NaN },
      { openingSettledCents: Infinity },
      { entries: [income, { ...income, state: 'pending' }] },
      { entries: [{ ...income, date: through }] },
      { entries: [{ ...debit, amountCents: 0.1 }] },
      { entries: [{ ...debit, obligationId: 'unknown' }] },
      { entries: [{ ...income, obligationId: 'due' }], obligations: [obligation] },
      { entries: [{ ...debit, amountCents: 802, obligationId: 'due' }], obligations: [obligation] },
      { obligations: [obligation, obligation] },
      { obligations: [{ ...obligation, deadline: '2028-02-30' }] },
      { obligations: [{ ...obligation, amountCents: 0 }] },
    ];
    for (const input of invalid) expect(assess(input).status).toBe('unknown');
  });

  it('bounds work and cent arithmetic before claiming a result', () => {
    expect(known({ through: '2028-03-29' }).days).toHaveLength(31);
    expect(assess({ through: '2028-03-30' })).toMatchObject({
      status: 'unknown',
      reason: 'window',
    });
    expect(assess({ entries: Array(513).fill(debit) })).toMatchObject({
      status: 'unknown',
      reason: 'bounds',
    });
    expect(assess({ entries: [{ ...debit, amountCents: Number.MAX_SAFE_INTEGER }] })).toMatchObject(
      { status: 'unknown', reason: 'bounds' },
    );
  });
});
