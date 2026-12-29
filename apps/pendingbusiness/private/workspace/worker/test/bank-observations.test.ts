import { describe, expect, it } from 'vitest';
import {
  applyCompleteTransactionSync,
  changeConnection,
  createBankEvidence,
  readBankEvidence,
  recordBalanceObservation,
  type BankScope,
  type SyncPage,
} from '../src/bank-observations.js';

const scope: BankScope = { userId: 1, itemId: 'synthetic-item-a', generation: 0 };
const other: BankScope = { userId: 2, itemId: 'synthetic-item-b', generation: 0 };
const start = () => createBankEvidence(scope, ['one', 'missing']);
const pending = {
  transactionId: 'pending-1',
  accountId: 'one',
  amount: 20,
  currency: 'USD',
  pending: true,
  pendingTransactionId: null,
};
const posted = {
  ...pending,
  transactionId: 'posted-1',
  pending: false,
  pendingTransactionId: pending.transactionId,
};
const first: SyncPage = {
  requestedCursor: '',
  nextCursor: 'page-2',
  hasMore: true,
  history: 'initial',
  added: [pending],
  modified: [],
  removed: [],
};
const last: SyncPage = {
  requestedCursor: 'page-2',
  nextCursor: 'next',
  hasMore: false,
  history: 'historical',
  added: [posted],
  modified: [],
  removed: [{ transactionId: pending.transactionId, accountId: 'one' }],
};

describe('isolated bank evidence', () => {
  it('commits only a full cursor chain and keeps pending / posted evidence separate', () => {
    const before = start();
    expect(() => applyCompleteTransactionSync(before, scope, [first], 10)).toThrow();
    expect(before.cursor).toBe('');
    expect(before.transactions).toEqual([]);
    const complete = applyCompleteTransactionSync(before, scope, [first, last], 10);
    expect(complete.cursor).toBe('next');
    expect(readBankEvidence(complete, scope, 11, 100)).toMatchObject({
      transactionHistory: 'historical',
      pending: [],
      posted: [posted],
      freshness: 'unknown',
    });
    const update: SyncPage = {
      requestedCursor: 'next',
      nextCursor: 'next2',
      hasMore: false,
      history: 'historical',
      added: [],
      modified: [{ ...posted, amount: 22 }],
      removed: [],
    };
    const modified = applyCompleteTransactionSync(complete, scope, [update], 20);
    expect(modified.transactions).toEqual([{ ...posted, amount: 22 }]);
    expect(() => applyCompleteTransactionSync(modified, scope, [first, last], 21)).toThrow();
    const remove: SyncPage = {
      requestedCursor: 'next2',
      nextCursor: 'next3',
      hasMore: false,
      history: 'historical',
      added: [],
      modified: [],
      removed: [{ accountId: 'one', transactionId: posted.transactionId }],
    };
    expect(applyCompleteTransactionSync(modified, scope, [remove], 22).transactions).toEqual([]);
  });

  it('rejects broken cursor links, malformed evidence, conflicting accounts and cross-member reads', () => {
    const a = start();
    const b = createBankEvidence(other, ['two']);
    expect(() => readBankEvidence(a, other, 1, 1)).toThrow();
    expect(() => applyCompleteTransactionSync(b, scope, [first, last], 10)).toThrow();
    expect(() =>
      applyCompleteTransactionSync(a, scope, [first, { ...last, requestedCursor: 'wrong' }], 10),
    ).toThrow();
    for (const transaction of [
      { ...pending, accountId: 'two' },
      { ...pending, amount: NaN },
    ]) {
      expect(() =>
        applyCompleteTransactionSync(a, scope, [{ ...first, added: [transaction] }, last], 10),
      ).toThrow();
    }
    expect(() =>
      applyCompleteTransactionSync(
        a,
        scope,
        [
          first,
          { ...last, removed: [{ accountId: 'missing', transactionId: pending.transactionId }] },
        ],
        10,
      ),
    ).toThrow();
    expect(a.transactions).toEqual([]);
    expect(b.transactions).toEqual([]);
  });

  it('does not convert a recent cached fetch or missing account into current cash', () => {
    const cached = recordBalanceObservation(start(), scope, {
      fetchedAt: 1000,
      institutionAsOf: null,
      source: 'cached',
      accounts: [{ accountId: 'one', current: 20, available: null, currency: 'USD' }],
    });
    expect(readBankEvidence(cached, scope, 1001, 5)).toMatchObject({
      freshness: 'unknown',
      balanceSource: 'cached',
      institutionAsOf: null,
      accounts: [
        { accountId: 'one', current: 20, available: null, currency: 'USD' },
        { accountId: 'missing', current: null, available: null, currency: null },
      ],
    });
    const observed = recordBalanceObservation(cached, scope, {
      fetchedAt: 1002,
      institutionAsOf: 800,
      source: 'cached',
      accounts: [{ accountId: 'one', current: 20, available: null, currency: 'USD' }],
    });
    expect(readBankEvidence(observed, scope, 1003, 100).freshness).toBe('stale');
    expect(readBankEvidence(observed, scope, 1003, 500).freshness).toBe('observed-within-window');
    expect(() =>
      recordBalanceObservation(observed, scope, {
        fetchedAt: 1003,
        institutionAsOf: null,
        source: 'institution-observed',
        accounts: [],
      }),
    ).toThrow();
    expect(() =>
      recordBalanceObservation(observed, scope, {
        fetchedAt: 1003,
        institutionAsOf: 700,
        source: 'cached',
        accounts: [],
      }),
    ).toThrow();
  });

  it('distinguishes an empty initial pull from historical completeness; revocation and new grant reset data', () => {
    const early = applyCompleteTransactionSync(
      start(),
      scope,
      [
        {
          ...first,
          hasMore: false,
          added: [],
          history: 'unknown',
          nextCursor: '',
        },
      ],
      10,
    );
    expect(readBankEvidence(early, scope, 10, 5).transactionHistory).toBe('unknown');
    const complete = applyCompleteTransactionSync(early, scope, [first, last], 20);
    const revoked = changeConnection(complete, scope, 'reauth-required');
    expect(readBankEvidence(revoked, revoked.scope, 20, 5)).toMatchObject({
      connection: 'reauth-required',
      accounts: [],
      pending: [],
      posted: [],
      transactionHistory: 'unknown',
    });
    expect(() => applyCompleteTransactionSync(revoked, scope, [first, last], 21)).toThrow();
    const reauth = changeConnection(revoked, revoked.scope, 'connected', ['new-account']);
    expect(reauth.cursor).toBe('');
    expect(readBankEvidence(reauth, reauth.scope, 22, 5).accounts).toEqual([
      { accountId: 'new-account', current: null, available: null, currency: null },
    ]);
    const removed = changeConnection(reauth, reauth.scope, 'removed');
    expect(() => changeConnection(removed, removed.scope, 'connected', ['one'])).toThrow();
    expect(readBankEvidence(removed, removed.scope, 30, 5).posted).toEqual([]);
  });
});
