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

  it('rejects a cursor loop or rewind without changing the committed records', () => {
    const state = applyCompleteTransactionSync(start(), scope, [first, last], 10);
    const snapshot = structuredClone(state);
    const remove = {
      ...first,
      requestedCursor: state.cursor,
      added: [],
      removed: [{ transactionId: posted.transactionId, accountId: posted.accountId }],
    };
    for (const nextCursor of [state.cursor, '']) {
      const finish = { ...last, nextCursor, added: [], removed: [] };
      expect(() => applyCompleteTransactionSync(state, scope, [remove, finish], 20)).toThrow(
        'Incomplete or stale sync chain',
      );
      expect(state).toEqual(snapshot);
    }
    const unchanged = { ...last, requestedCursor: state.cursor, added: [], removed: [] };
    expect(applyCompleteTransactionSync(state, scope, [unchanged], 20)).toEqual({
      ...snapshot,
      syncFetchedAt: 20,
    });
  });

  it('does not resurrect a removal on another account or treat a modification as an addition', () => {
    const state = applyCompleteTransactionSync(start(), scope, [first, last], 10);
    const snapshot = structuredClone(state);
    const remove = {
      ...first,
      requestedCursor: state.cursor,
      added: [],
      removed: [{ transactionId: posted.transactionId, accountId: posted.accountId }],
    };
    const moved = { ...posted, accountId: 'missing' };
    for (const changes of [{ added: [moved] }, { modified: [moved] }]) {
      const finish = { ...last, nextCursor: 'end', added: [], removed: [], ...changes };
      expect(() => applyCompleteTransactionSync(state, scope, [remove, finish], 20)).toThrow();
      expect(state).toEqual(snapshot);
    }
    const removed = applyCompleteTransactionSync(state, scope, [{ ...remove, hasMore: false }], 20);
    expect(removed.transactions).toEqual([]);
    const late = { ...last, nextCursor: 'end', added: [], modified: [posted], removed: [] };
    expect(() => applyCompleteTransactionSync(removed, scope, [late], 30)).toThrow();
    expect(removed.transactions).toEqual([]);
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

  it('keeps the last known institution time across an undated fetch without carrying values forward', () => {
    const observation = {
      fetchedAt: 100,
      institutionAsOf: 90,
      source: 'institution-observed' as const,
      accounts: [{ accountId: 'one', current: 20, available: 10, currency: 'USD' }],
    };
    const observed = recordBalanceObservation(start(), scope, observation);
    const undated = recordBalanceObservation(observed, scope, {
      fetchedAt: 110,
      institutionAsOf: null,
      source: 'cached',
      accounts: [],
    });
    expect(readBankEvidence(undated, scope, 120, 100)).toMatchObject({
      freshness: 'unknown',
      institutionAsOf: null,
      accounts: [
        { accountId: 'one', current: null, available: null },
        { accountId: 'missing', current: null, available: null },
      ],
    });
    expect(() =>
      recordBalanceObservation(undated, scope, {
        ...observation,
        fetchedAt: 120,
        institutionAsOf: 80,
      }),
    ).toThrow('Older balance read');
    const newer = recordBalanceObservation(undated, scope, {
      ...observation,
      fetchedAt: 120,
      institutionAsOf: 115,
    });
    expect(readBankEvidence(newer, scope, 120, 5).freshness).toBe('observed-within-window');
  });

  it('isolates two populated Items through removal, even with overlapping transaction IDs', () => {
    const a = applyCompleteTransactionSync(start(), scope, [first, last], 10);
    const second = {
      ...pending,
      transactionId: posted.transactionId,
      accountId: 'two',
      amount: 42,
      currency: 'EUR',
    };
    const b = applyCompleteTransactionSync(
      createBankEvidence(other, ['two']),
      other,
      [{ ...first, added: [second], hasMore: false }],
      10,
    );
    const populated = recordBalanceObservation(b, other, {
      source: 'institution-observed',
      institutionAsOf: 10,
      fetchedAt: 12,
      accounts: [{ accountId: 'two', current: 50, available: null, currency: 'EUR' }],
    });
    const snapshot = structuredClone(populated);
    expect(readBankEvidence(populated, other, 15, 3)).toMatchObject({
      freshness: 'stale',
      accounts: [{ accountId: 'two', current: 50, available: null, currency: 'EUR' }],
      pending: [second],
      posted: [],
    });
    const repeat = { ...last, added: [second], removed: [] };
    const deduped = applyCompleteTransactionSync(populated, other, [repeat], 15);
    expect(deduped.transactions).toEqual([second]);
    expect(() => applyCompleteTransactionSync(deduped, other, [repeat], 16)).toThrow();
    for (const wrong of [
      scope,
      { ...other, userId: scope.userId },
      { ...other, itemId: scope.itemId },
    ]) {
      expect(() => readBankEvidence(populated, wrong, 15, 3)).toThrow('Evidence scope mismatch');
      expect(() => changeConnection(populated, wrong, 'removed')).toThrow(
        'Evidence scope mismatch',
      );
    }
    expect(populated).toEqual(snapshot);
    const removed = changeConnection(populated, other, 'removed');
    expect(removed).toMatchObject({
      latestInstitutionAsOf: null,
      balance: null,
      transactions: [],
      cursor: '',
    });
    expect(readBankEvidence(removed, removed.scope, 15, 3)).toMatchObject({
      connection: 'removed',
      accounts: [],
      pending: [],
      posted: [],
      freshness: 'unknown',
      transactionFetchedAt: null,
      institutionAsOf: null,
      fetchedAt: null,
    });
    expect(() => readBankEvidence(removed, other, 15, 3)).toThrow('Evidence scope mismatch');
    expect(readBankEvidence(a, scope, 15, 3).posted).toEqual([posted]);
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
