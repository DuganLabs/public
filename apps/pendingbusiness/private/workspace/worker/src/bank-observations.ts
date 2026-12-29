// Pure sandbox evidence reducer. No provider calls, credentials, persistence or money movement.
// A successful request is not proof an institution supplied current balances.
export interface BankScope {
  userId: number;
  itemId: string;
  generation: number;
}

type Connection = 'connected' | 'reauth-required' | 'removed';
type History = 'unknown' | 'initial' | 'historical';
type BalanceSource = 'cached' | 'institution-observed';
type Balance = {
  accountId: string;
  current: number | null;
  available: number | null;
  currency: string | null;
};
type Transaction = {
  transactionId: string;
  accountId: string;
  amount: number;
  currency: string | null;
  pending: boolean;
  pendingTransactionId: string | null;
};
type Removal = { transactionId: string; accountId: string };
type BalanceEvidence = {
  fetchedAt: number;
  // Only a separately attested institution timestamp may set this field.
  institutionAsOf: number | null;
  source: BalanceSource;
  accounts: readonly Balance[];
};
export interface BankEvidence {
  scope: BankScope;
  status: Connection;
  accountIds: readonly string[];
  cursor: string;
  history: History;
  transactions: readonly Transaction[];
  syncFetchedAt: number | null;
  balance: BalanceEvidence | null;
  // Used only to reject older observations. Never date a new read with this value.
  latestInstitutionAsOf: number | null;
}

export interface SyncPage {
  requestedCursor: string;
  nextCursor: string;
  hasMore: boolean;
  history: History;
  added: readonly Transaction[];
  modified: readonly Transaction[];
  removed: readonly Removal[];
}
export class EvidenceError extends Error {}

function checked(condition: unknown, message: string): asserts condition {
  if (!condition) throw new EvidenceError(message);
}
function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512;
}
function timestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function numberOrNull(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}
function currency(value: unknown): boolean {
  return value === null || (typeof value === 'string' && /^[A-Z]{3}$/.test(value));
}
function owns(state: BankEvidence, scope: BankScope) {
  checked(
    state.scope.userId === scope.userId &&
      state.scope.itemId === scope.itemId &&
      state.scope.generation === scope.generation,
    'Evidence scope mismatch',
  );
}
function active(state: BankEvidence, scope: BankScope) {
  owns(state, scope);
  checked(state.status === 'connected', 'Item is not connected');
}
function accountList(accountIds: readonly string[]) {
  checked(
    Array.isArray(accountIds) &&
      accountIds.every(id) &&
      new Set(accountIds).size === accountIds.length,
    'Invalid account mapping',
  );
  return [...accountIds];
}
function empty(scope: BankScope, accountIds: readonly string[], status: Connection): BankEvidence {
  checked(
    Number.isSafeInteger(scope.userId) &&
      scope.userId > 0 &&
      id(scope.itemId) &&
      Number.isSafeInteger(scope.generation) &&
      scope.generation >= 0,
    'Invalid scope',
  );
  return {
    scope: { ...scope },
    status,
    accountIds: accountList(accountIds),
    cursor: '',
    history: 'unknown',
    transactions: [],
    syncFetchedAt: null,
    balance: null,
    latestInstitutionAsOf: null,
  };
}
export function createBankEvidence(scope: BankScope, accountIds: readonly string[]): BankEvidence {
  return empty(scope, accountIds, 'connected');
}
// Mark revoked/expired evidence inaccessible immediately. Reauthorization
// starts a new generation / full pull rather than inheriting a changed grant.
export function changeConnection(
  state: BankEvidence,
  scope: BankScope,
  status: Connection,
  approvedAccountIds: readonly string[] = [],
): BankEvidence {
  owns(state, scope);
  checked(state.status !== 'removed', 'Removed Item cannot be reused');
  checked(
    (status === 'reauth-required' && state.status === 'connected') ||
      (status === 'connected' && state.status === 'reauth-required') ||
      status === 'removed',
    'Invalid lifecycle transition',
  );
  return empty(
    { ...scope, generation: scope.generation + 1 },
    status === 'connected' ? approvedAccountIds : [],
    status,
  );
}
function accountAllowed(state: BankEvidence, value: unknown) {
  checked(id(value) && state.accountIds.includes(value), 'Account is outside Item grant');
}
export function recordBalanceObservation(
  state: BankEvidence,
  scope: BankScope,
  evidence: BalanceEvidence,
): BankEvidence {
  active(state, scope);
  checked(
    timestamp(evidence.fetchedAt) &&
      (evidence.institutionAsOf === null ||
        (timestamp(evidence.institutionAsOf) && evidence.institutionAsOf <= evidence.fetchedAt)) &&
      (evidence.source === 'cached' || evidence.source === 'institution-observed'),
    'Invalid balance provenance',
  );
  checked(
    evidence.source !== 'institution-observed' || evidence.institutionAsOf !== null,
    'Institution evidence requires its own timestamp',
  );
  checked(
    (!state.balance || evidence.fetchedAt >= state.balance.fetchedAt) &&
      (state.latestInstitutionAsOf === null ||
        evidence.institutionAsOf === null ||
        evidence.institutionAsOf >= state.latestInstitutionAsOf),
    'Older balance read',
  );
  checked(Array.isArray(evidence.accounts), 'Invalid balance payload');
  const accounts = new Map<string, Balance>();
  for (const account of evidence.accounts) {
    accountAllowed(state, account?.accountId);
    checked(
      !accounts.has(account.accountId) &&
        numberOrNull(account.current) &&
        numberOrNull(account.available) &&
        currency(account.currency),
      'Invalid account balance',
    );
    accounts.set(account.accountId, {
      accountId: account.accountId,
      current: account.current,
      available: account.available,
      currency: account.currency,
    });
  }
  // A missing account is unknown, never a zero or a carried-forward observation.
  return {
    ...state,
    latestInstitutionAsOf: evidence.institutionAsOf ?? state.latestInstitutionAsOf,
    balance: {
      fetchedAt: evidence.fetchedAt,
      institutionAsOf: evidence.institutionAsOf,
      source: evidence.source,
      accounts: [...accounts.values()],
    },
  };
}
function validTransaction(t: Transaction, state: BankEvidence, existing: Transaction | undefined) {
  accountAllowed(state, t?.accountId);
  checked(
    id(t.transactionId) &&
      typeof t.amount === 'number' &&
      Number.isFinite(t.amount) &&
      currency(t.currency) &&
      typeof t.pending === 'boolean' &&
      (t.pendingTransactionId === null || id(t.pendingTransactionId)) &&
      t.pendingTransactionId !== t.transactionId,
    'Invalid transaction evidence',
  );
  checked(!existing || existing.accountId === t.accountId, 'Transaction account mapping conflict');
}
export function applyCompleteTransactionSync(
  state: BankEvidence,
  scope: BankScope,
  pages: readonly SyncPage[],
  fetchedAt: number,
): BankEvidence {
  active(state, scope);
  checked(
    timestamp(fetchedAt) && (state.syncFetchedAt === null || fetchedAt >= state.syncFetchedAt),
    'Older transaction read',
  );
  checked(Array.isArray(pages) && pages.length > 0, 'No sync pages');
  let cursor = state.cursor;
  let history = state.history;
  const consumed = new Set<string>();
  const removedIds = new Set<string>();
  const transactions = new Map(state.transactions.map(t => [t.transactionId, t]));
  for (const [i, page] of pages.entries()) {
    checked(
      page &&
        typeof page.requestedCursor === 'string' &&
        typeof page.nextCursor === 'string' &&
        page.requestedCursor === cursor &&
        typeof page.hasMore === 'boolean' &&
        page.hasMore === i < pages.length - 1 &&
        (!page.hasMore || page.nextCursor !== cursor) &&
        (page.nextCursor !== '' || cursor === '') &&
        !consumed.has(page.nextCursor),
      'Incomplete or stale sync chain',
    );
    consumed.add(cursor);
    checked(
      page.history === 'unknown' || page.history === 'initial' || page.history === 'historical',
      'Invalid history status',
    );
    // A later unknown/not-ready update does not establish historical completeness.
    history = page.history;
    const { added, modified, removed } = page;
    checked(
      Array.isArray(added) && Array.isArray(modified) && Array.isArray(removed),
      'Malformed transaction update',
    );
    checked(
      page.nextCursor !== cursor ||
        (added.length === 0 && modified.length === 0 && removed.length === 0),
      'Transaction change without cursor progress',
    );
    const pageSeen = new Set<string>();
    for (const t of modified) {
      checked(transactions.has(t?.transactionId), 'Missing transaction for modification');
    }
    for (const t of [...added, ...modified]) {
      validTransaction(t, state, transactions.get(t?.transactionId));
      checked(!removedIds.has(t.transactionId), 'Transaction already removed in this batch');
      checked(!pageSeen.has(t.transactionId), 'Conflicting transaction update');
      pageSeen.add(t.transactionId);
      transactions.set(t.transactionId, {
        transactionId: t.transactionId,
        accountId: t.accountId,
        amount: t.amount,
        currency: t.currency,
        pending: t.pending,
        pendingTransactionId: t.pendingTransactionId,
      });
    }
    for (const t of removed) {
      accountAllowed(state, t?.accountId);
      checked(id(t.transactionId) && !pageSeen.has(t.transactionId), 'Invalid removal');
      pageSeen.add(t.transactionId);
      const row = transactions.get(t.transactionId);
      checked(!row || row.accountId === t.accountId, 'Removal account mismatch');
      removedIds.add(t.transactionId);
      transactions.delete(t.transactionId);
    }
    cursor = page.nextCursor;
  }
  // The caller must discard the whole paginated batch on any error, including
  // mutation during pagination; the original cursor and state were not mutated.
  return {
    ...state,
    cursor,
    history,
    transactions: [...transactions.values()],
    syncFetchedAt: fetchedAt,
  };
}
export function readBankEvidence(
  state: BankEvidence,
  scope: BankScope,
  now: number,
  maximumAgeMs: number,
) {
  owns(state, scope);
  checked(timestamp(now) && timestamp(maximumAgeMs), 'Invalid freshness window');
  const unavailable = state.status !== 'connected';
  const b = unavailable ? null : state.balance;
  const bankTime = b?.institutionAsOf ?? null;
  const freshness =
    !b || bankTime === null || bankTime > now
      ? 'unknown'
      : now - bankTime > maximumAgeMs
        ? 'stale'
        : 'observed-within-window';
  // Do not aggregate currencies, derive a balance from transaction history or
  // interpret a within-window institution observation as funds authorization.
  return {
    connection: state.status,
    freshness,
    balanceSource: b?.source ?? null,
    fetchedAt: b?.fetchedAt ?? null,
    institutionAsOf: bankTime,
    accounts: unavailable
      ? []
      : state.accountIds.map(accountId => {
          const a = b?.accounts.find(row => row.accountId === accountId);
          return {
            accountId,
            current: a?.current ?? null,
            available: a?.available ?? null,
            currency: a?.currency ?? null,
          };
        }),
    transactionHistory: unavailable ? 'unknown' : state.history,
    transactionFetchedAt: unavailable ? null : state.syncFetchedAt,
    pending: unavailable ? [] : state.transactions.filter(t => t.pending).map(t => ({ ...t })),
    posted: unavailable ? [] : state.transactions.filter(t => !t.pending).map(t => ({ ...t })),
  };
}
