import { describe, it, expect } from 'vitest';
import { avalancheTarget } from '../src/debt/avalanche.js';
import type { Liability } from '../src/types.js';

const LOANS: Liability[] = [
  {
    id: 1,
    userId: 1,
    label: 'Personal',
    principal: 80_000,
    rateApr: 0.12,
    minPaymentMonthly: 1_800,
    type: 'personal_loan',
    priority: 1,
  },
  {
    id: 2,
    userId: 1,
    label: 'Student',
    principal: 10_000,
    rateApr: 0.06,
    minPaymentMonthly: 200,
    type: 'student',
    priority: 2,
  },
];

describe('avalancheTarget', () => {
  it('sends the full surplus to the highest-APR liability', () => {
    const alloc = avalancheTarget(LOANS, 2_000);
    expect(alloc.liabilityId).toBe(1);
    expect(alloc.amount).toBe(2_000);
  });

  it('returns a null target when surplus is zero', () => {
    const alloc = avalancheTarget(LOANS, 0);
    expect(alloc.liabilityId).toBeNull();
    expect(alloc.amount).toBe(0);
  });

  it('returns a null target when surplus is negative', () => {
    const alloc = avalancheTarget(LOANS, -100);
    expect(alloc.liabilityId).toBeNull();
    expect(alloc.amount).toBe(0);
  });

  it('returns a null target when liabilities array is empty', () => {
    const alloc = avalancheTarget([], 5_000);
    expect(alloc.liabilityId).toBeNull();
    expect(alloc.amount).toBe(0);
  });

  it('correctly prioritizes by APR even when principal amounts vary wildly', () => {
    const mixed: Liability[] = [
      {
        id: 10,
        userId: 1,
        label: 'CC 1',
        principal: 500,
        rateApr: 0.24,
        minPaymentMonthly: 50,
        type: 'cc',
        priority: 1,
      },
      {
        id: 20,
        userId: 1,
        label: 'Mortgage',
        principal: 300_000,
        rateApr: 0.045,
        minPaymentMonthly: 1_500,
        type: 'mortgage',
        priority: 2,
      },
      {
        id: 30,
        userId: 1,
        label: 'CC 2',
        principal: 2_000,
        rateApr: 0.18,
        minPaymentMonthly: 100,
        type: 'cc',
        priority: 3,
      },
    ];
    const alloc = avalancheTarget(mixed, 1_000);
    expect(alloc.liabilityId).toBeNull();
    expect(alloc.allocations).toEqual([
      { liabilityId: 10, amount: 500 },
      { liabilityId: 30, amount: 500 },
    ]);
    expect(alloc.amount).toBe(1000);
    expect(alloc.unallocated).toBe(0);
  });

  it('handles equal APRs by lower priority number and then lower ID regardless of input order', () => {
    const equal: Liability[] = [
      {
        id: 1,
        userId: 1,
        label: 'Debt A',
        principal: 10_000,
        rateApr: 0.15,
        minPaymentMonthly: 200,
        type: 'cc',
        priority: 1,
      },
      {
        id: 2,
        userId: 1,
        label: 'Debt B',
        principal: 5_000,
        rateApr: 0.15,
        minPaymentMonthly: 100,
        type: 'personal_loan',
        priority: 2,
      },
    ];
    const alloc = avalancheTarget([...equal].reverse(), 500);
    expect(alloc.liabilityId).toBe(1);
    expect(alloc.amount).toBe(500);
    const third = { ...equal[0], id: 3, principal: 1.01 };
    const ordered = avalancheTarget([equal[1], third, equal[0]], 10_001.02);
    expect(ordered.allocations).toEqual([
      { liabilityId: 1, amount: 10_000 },
      { liabilityId: 3, amount: 1.01 },
      { liabilityId: 2, amount: 0.01 },
    ]);
    expect(ordered).toEqual(avalancheTarget([third, ...equal], 10_001.02));
  });

  it('correctly allocates a tiny surplus', () => {
    const alloc = avalancheTarget(LOANS, 0.01);
    expect(alloc.liabilityId).toBe(1);
    expect(alloc.amount).toBe(0.01);
  });

  it('leaves excess unallocated only after exhausting every eligible balance', () => {
    const alloc = avalancheTarget(LOANS, 100_000);
    expect(alloc.liabilityId).toBeNull();
    expect(alloc.allocations).toEqual([
      { liabilityId: 1, amount: 80_000 },
      { liabilityId: 2, amount: 10_000 },
    ]);
    expect(alloc.amount).toBe(90_000);
    expect(alloc.unallocated).toBe(10_000);
  });

  it.each([0, -1, NaN, Infinity, -Infinity, 0.009, Number.MAX_VALUE])(
    'skips an unusable balance or surplus of %s',
    amount => {
      const bad = { ...LOANS[0], principal: amount };
      expect(avalancheTarget([bad, LOANS[1]], 1)).toEqual({
        allocations: [{ liabilityId: 2, amount: 1 }],
        liabilityId: 2,
        amount: 1,
        unallocated: 0,
      });
      expect(avalancheTarget([bad], 1)).toEqual({
        liabilityId: null,
        amount: 0,
        allocations: [],
        unallocated: 1,
      });
      expect(avalancheTarget(LOANS, amount)).toEqual({
        allocations: [],
        liabilityId: null,
        amount: 0,
        unallocated: 0,
      });
    },
  );

  it('does not select malformed rows or ambiguous balances', () => {
    const none = { liabilityId: null, amount: 0, allocations: [], unallocated: 10 };
    for (const invalid of [
      { id: 0 },
      { userId: -1 },
      { rateApr: -1 },
      { rateApr: Infinity },
      { rateApr: 1.01 },
      { rateApr: NaN },
      { minPaymentMonthly: -1 },
      { priority: 0 },
      { label: '' },
    ]) {
      expect(avalancheTarget([{ ...LOANS[0], ...invalid }], 10)).toEqual(none);
    }
    expect(avalancheTarget([LOANS[0], LOANS[0]], 10)).toEqual(none);
    expect(avalancheTarget([LOANS[0], { ...LOANS[1], userId: 2 }], 10)).toEqual(none);
  });

  it('preserves exact cents, never rounding an allocation up beyond either limit', () => {
    const loan = { ...LOANS[0], principal: 0.29 };
    expect(avalancheTarget([loan], 0.29)).toEqual({
      liabilityId: 1,
      amount: 0.29,
      allocations: [{ liabilityId: 1, amount: 0.29 }],
      unallocated: 0,
    });
    expect(avalancheTarget([loan], 0.3)).toEqual({
      allocations: [{ liabilityId: 1, amount: 0.29 }],
      liabilityId: 1,
      amount: 0.29,
      unallocated: 0.01,
    });
    expect(avalancheTarget([loan], 0.289).amount).toBe(0.28);
    expect(avalancheTarget([{ ...loan, principal: 0.289 }], 1).amount).toBe(0.28);
  });

  it('does not mutate the original liabilities array', () => {
    const original = [...LOANS];
    avalancheTarget(LOANS, 2_000);
    expect(LOANS).toEqual(original);
  });
});
