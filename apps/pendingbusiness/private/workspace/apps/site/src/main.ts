/**
 * Dashboard view (app.html). BaseNative-flavored: state lives in signals, the
 * `bind*` helpers wire signals into the static HTML, and every ledger renders
 * through `lib/table.ts` — which sits on `@basenative/components`'
 * `renderTable`/`renderSkeleton`/`renderAlert`/`renderBadge` rather than
 * building rows by hand.
 *
 * Presentation rules applied here come from
 * `docs/visual-language.md`:
 *
 *  - One precision per column, nulls included, so decimals align (§2.3).
 *  - Figures default to neutral ink; colour attaches to a *direction* or a
 *    *state*, never to a position (§3.3).
 *  - Direction is always also carried by a rendered sign or a text badge, so
 *    it survives greyscale and forced-colors (§3.4).
 *  - Exactly one emphasised row per table (§5.7).
 */
import { signal, computed } from '@basenative/runtime';
import {
  compareDailyExample,
  type ExampleCashMetrics,
  avalancheOrder,
  isLiabilityAmount,
  FILING_SHORT_LABELS,
  isFilingStatus,
  isScenarioAmount,
  LIABILITY_TYPE_LABELS,
  MAX_SCENARIO_INPUT,
  type LiabilityType,
  type LiquidityDay,
} from '@pendingbusiness/core';
import { apiFetch } from './lib/auth-fetch.js';
import { errorMessage } from './lib/api-error.js';
import { bindText, bindAttr, bindHidden, bindStyleVar } from './lib/bind.js';
import { withSubmitting } from './lib/forms.js';
import { confirmDialog } from './lib/dialog.js';
import { bindTable, figure, identity, badge, note, text, type TableState } from './lib/table.js';
import { renderButton } from './lib/bn-components.js';
import { escapeAttr } from '@basenative/runtime/shared/escape';
import { usd, usdOwed, usdSigned, pct, stamp, fraction, DASH } from './lib/format.js';

interface IncomeSource {
  id: number;
  label: string;
  type: 'w2' | 'se' | 'k1' | 'other';
  grossAnnual: number;
  employer: string | null;
  has401kMatch: boolean;
}
interface Liability {
  id: number;
  label: string;
  principal: number;
  rateApr: number;
  minPaymentMonthly: number;
  type: LiabilityType;
  priority: number;
}
interface Situation {
  userId: number;
  filingStatus: string;
  state: string;
  incomeSources: IncomeSource[];
  liabilities: Liability[];
  fixedObligationsMonthly: number;
  liquidityFloorMonthly: number;
  kidsCount: number;
}
interface Threshold {
  name: string;
  amount: number | null;
  distance: number;
}
interface ScorpRow {
  netProfit: number;
  soleProp: { fica: number };
  scorp: { w2Portion: number; distributionPortion: number; fica: number };
  ficaSavings: number;
}
interface SituationResponse {
  situation: Situation;
  projectedMagi: number;
  stackedMarginal: number;
  nextThreshold: Threshold;
  scorpLadder: ScorpRow[];
  augusta: {
    rentalDays: number;
    dailyRate: number;
    taxFreeIncome: number;
    businessDeduction: number;
    taxBenefit: number;
  };
  ctc: { baseCredit: number; kids: number; currentAnnual: number };
  salt: { cap2026Base: number; currentAnnual: number };
}
interface Waterfall {
  grossIn: number;
  taxReserve: number;
  fixedObligations: number;
  liquidityReserve: number;
  debtAvalanche: {
    liabilityId: number | null;
    amount: number;
    /** Older snapshots store only the single target and original amount. */
    allocations?: { liabilityId: number; amount: number }[];
    withheld?: 'minimums';
  };
  discretionary: number;
  /** Positive when reserves and obligations exceed gross in; 0 otherwise. */
  shortfall: number;
}
interface ScenarioResult {
  inputs: { greenputMonthlyNet: number; oneTimeIncome?: number };
  waterfall: Waterfall;
  nextThreshold: Threshold;
  magiProjection: number;
}
type TargetBalance = Pick<
  Liability,
  'id' | 'label' | 'principal' | 'rateApr' | 'minPaymentMonthly'
>;
// Older responses may omit the transient labels. Never guess from a separate read.
interface ScenarioPreview extends ScenarioResult {
  targetBalances?: TargetBalance[];
}
interface SavedScenario {
  id: number;
  label: string;
  createdAt: string;
  inputs: ScenarioResult['inputs'];
  result: ScenarioResult;
}
interface AccountRow {
  id: number;
  institution: string | null;
  name: string;
  type: string;
  subtype: string | null;
  mask: string | null;
  currentBalance: number | null;
  availableBalance: number | null;
  currency: string | null;
}
interface AccountsResponse {
  accounts: AccountRow[];
  totals: { cash: number; creditDebt: number; loanDebt: number };
}
interface MeResponse {
  user: { handle: string } | null;
  profile?: {
    displayName: string | null;
    filingStatus: string | null;
    state: string | null;
  } | null;
}

// ─── state signals ───────────────────────────────────────────

const me = signal<MeResponse | null>(null);
const situation = signal<SituationResponse | null>(null);
const situationError = signal<string | null>(null);
const scenario = signal<ScenarioPreview | null>(null);
const previewUnavailable = signal(false);
const savedScenarios = signal<SavedScenario[]>([]);
const savedError = signal<string | null>(null);
const savedLoaded = signal<boolean>(false);
const accountsData = signal<AccountsResponse | null>(null);
const accountsError = signal<string | null>(null);
const statusMsg = signal<string>('');
const statusState = signal<'ok' | 'error' | null>(null);

function setStatus(text_: string, state: 'ok' | 'error' | null = null): void {
  statusMsg.set(text_);
  statusState.set(state);
}

/**
 * Fold a (value, error) signal pair into the three states every ledger has to
 * render — loading, error with a retry, and ready. Error is a section-level
 * `renderAlert`, not a status line at the far end of the page.
 */
function stateOf<S, R>(
  value: S | null,
  error: string | null,
  rows: (v: S) => readonly R[],
  retry: () => void,
): TableState<R> {
  if (error) return { status: 'error', message: error, retry };
  if (value == null) return { status: 'loading' };
  return { status: 'ready', rows: rows(value) };
}

const THRESHOLDS: readonly { name: string; amount: number }[] = [
  { name: 'NIIT', amount: 250_000 },
  { name: 'CTC phaseout', amount: 400_000 },
  { name: 'SALT phaseout', amount: 505_000 },
];

/** Above this APR a liability is flagged as a caution, with a text badge. */
const HOT_APR = 0.15;
/** Annual payroll overhead an S-Corp election has to clear to be worth it. */
const SCORP_OVERHEAD = 1_500;

const TYPE_LABELS: Readonly<Record<string, string>> = {
  w2: 'W-2',
  se: 'Self-employed',
  k1: 'K-1',
  other: 'Other',
};

function liabilityLabel(id: number | null, liabilities: readonly TargetBalance[]): string {
  if (id === null) return 'no target';
  const l = liabilities.find(x => x.id === id);
  return l
    ? `Debt #${l.id} · ${l.label} @ ${pct(l.rateApr)} · ${usd(l.principal, 2)} balance` +
        (l.minPaymentMonthly > 0 ? ` · ${usd(l.minPaymentMonthly, 2)} minimum reserved` : '')
    : `Debt #${id} · Balance unavailable`;
}

// ─── derived signals ─────────────────────────────────────────

function liabilityTotal(rows: readonly Liability[], key: 'principal' | 'minPaymentMonthly') {
  if (!rows.every(row => isLiabilityAmount(row[key]))) return null;
  return rows.reduce((sum, row) => sum + row[key], 0);
}

const sortedLiabilities = computed<readonly Liability[]>(() => {
  const s = situation();
  if (!s) return [];
  return [...s.situation.liabilities].sort(avalancheOrder);
});

// ─── header identity ─────────────────────────────────────────

/**
 * Filing-status display comes from @pendingbusiness/core, which is also where
 * the bracket tables and the DB vocabulary live. The local copy this replaces
 * carried three keys (`married_jointly`, `married_separately`,
 * `head_of_household`) that `users.filing_status` has never been able to hold
 * — its CHECK constraint permits only the five short IRS codes.
 */
function filingLabel(status: string | null | undefined): string {
  if (!status) return '';
  return isFilingStatus(status) ? FILING_SHORT_LABELS[status] : status;
}

bindText('me-line', () => {
  const m = me();
  if (!m?.user) return 'Signed in';
  const parts = [m.user.handle, filingLabel(m.profile?.filingStatus), m.profile?.state ?? ''];
  return ['Signed in', ...parts.filter(p => p.length > 0)].join(' · ');
});

/*
 * The threshold heading read a literal "2026 · MFJ" in app.html, so a user of
 * any other filing status saw a dashboard labelled with somebody else's. Both
 * meta lines now come from the situation the worker actually computed.
 *
 * (The SALT tile carried the same literal and no longer states a status at
 * all — the readout's <dt> is just "SALT cap" — so there is nothing to bind
 * there any more.)
 */
bindText('thresholds-meta', () => {
  const s = situation();
  if (!s) return DASH;
  return `2026 \u00b7 ${filingLabel(s.situation.filingStatus) || DASH}`;
});

bindText('state-meta', () => {
  const s = situation();
  if (!s) return DASH;
  return `2026 \u00b7 ${filingLabel(s.situation.filingStatus) || DASH} \u00b7 ${s.situation.state}`;
});

// ─── readout strip ───────────────────────────────────────────
// All four figures are neutral ink: a position is a fact, not a direction.
// Colour lives on the status line beneath, and only where there is a state.

bindText('stat-magi', () => {
  const s = situation();
  return s ? usd(s.projectedMagi) : DASH;
});
bindText('stat-marginal', () => {
  const s = situation();
  return s ? pct(s.stackedMarginal, 1) : DASH;
});
bindText('stat-next-name', () => {
  const s = situation();
  return s ? s.nextThreshold.name : DASH;
});

/** Headroom to the next threshold, as a 0..1 fill for the meter. */
const thresholdFill = computed(() => {
  const s = situation();
  if (!s || s.nextThreshold.amount === null) return { v: 1, state: 'crossed' as const };
  const target = s.nextThreshold.amount;
  const v = fraction(s.projectedMagi, target);
  return { v, state: v >= 0.9 ? ('caution' as const) : ('ok' as const) };
});

bindStyleVar('stat-next-meter', '--v', () => thresholdFill().v.toFixed(4));
bindAttr('stat-next-meter', 'data-state', () => {
  const f = thresholdFill();
  return f.state === 'ok' ? null : f.state;
});
bindText('stat-next-distance', () => {
  const s = situation();
  if (!s) return DASH;
  if (s.nextThreshold.amount === null) return 'all thresholds crossed';
  const f = thresholdFill();
  const close = f.state === 'caution' ? ' · close' : '';
  return `${usd(s.nextThreshold.distance)} of headroom${close}`;
});
bindAttr('stat-next-distance', 'data-tone', () =>
  thresholdFill().state === 'ok' ? null : 'caution',
);

bindText('stat-debt', () => {
  const s = situation();
  if (!s) return DASH;
  const v = liabilityTotal(s.situation.liabilities, 'principal');
  return v === null ? 'Unverified' : usdOwed(v);
});
bindText('stat-debt-note', () => {
  const s = situation();
  if (!s) return 'across all tracked liabilities';
  const n = s.situation.liabilities.length;
  const min = liabilityTotal(s.situation.liabilities, 'minPaymentMonthly');
  if (min === null) return `${n} liabilities · Unverified minimums`;
  return `${n} liabilities · ${usd(min)}/mo minimum`;
});

// ─── income sources ──────────────────────────────────────────

const maxGross = computed(() => {
  const s = situation();
  if (!s) return 0;
  return Math.max(0, ...s.situation.incomeSources.map(x => x.grossAnnual));
});

bindTable<IncomeSource>(
  'income-rows',
  {
    caption: 'Annual gross by source.',
    emptyMessage: 'No income sources recorded yet.',
    footLabel: 'Total',
    skeletonRows: 4,
    columns: [
      {
        key: 'label',
        label: 'Source',
        identity: true,
        width: '36%',
        cell: s => identity(s.label, s.employer ?? undefined),
      },
      {
        key: 'type',
        label: 'Type',
        width: '22%',
        cell: s => note(TYPE_LABELS[s.type] ?? s.type.toUpperCase()),
      },
      {
        key: 'grossAnnual',
        label: 'Gross / yr',
        numeric: true,
        primary: true,
        width: '26%',
        cell: s => figure(usd(s.grossAnnual), { bar: fraction(s.grossAnnual, maxGross()) }),
        foot: rows => figure(usd(rows.reduce((sum, r) => sum + r.grossAnnual, 0))),
      },
      {
        key: 'has401kMatch',
        label: '401(k)',
        width: '16%',
        cell: s => (s.has401kMatch ? badge('match', 'success') : note(DASH)),
      },
    ],
  },
  () =>
    stateOf(
      situation(),
      situationError(),
      s => s.situation.incomeSources,
      () => void loadSituation(),
    ),
);

// ─── liabilities ─────────────────────────────────────────────
// APR is the decision variable, so it gets two decimals and the caution
// badge; principal gets the magnitude bar. Emphasise the first allocation
// in the current preview. The first listed debt may already be paid off.

const maxPrincipal = computed(() =>
  Math.max(
    0,
    ...sortedLiabilities()
      .map(l => l.principal)
      .filter(isLiabilityAmount),
  ),
);
const allocationOrder = computed(() => {
  const preview = scenario();
  const rows = preview?.waterfall.debtAvalanche.allocations ?? [];
  const targets = new Map(preview?.targetBalances?.map(row => [row.id, row]));
  return new Map(
    rows.map(({ liabilityId }, i) => [
      liabilityId,
      { order: i + 1, basis: targets.get(liabilityId) },
    ]),
  );
});

function ledgerOrder(row: Liability) {
  const allocation = allocationOrder().get(row.id);
  if (!allocation) return;
  const { basis, order } = allocation;
  if (
    !basis ||
    basis.label !== row.label ||
    basis.principal !== row.principal ||
    basis.rateApr !== row.rateApr ||
    basis.minPaymentMonthly !== row.minPaymentMonthly
  )
    return 'Reload to check';
  return order;
}

bindTable<Liability>(
  'liability-rows',
  {
    caption: 'Highest APR first. Ties use the lower priority number, then the lower record ID.',
    emptyMessage: 'No liabilities tracked.',
    footLabel: 'Total',
    skeletonRows: 5,
    rowVariant: l => (ledgerOrder(l) === 1 ? 'emphasis' : undefined),
    columns: [
      {
        key: 'label',
        label: 'Liability',
        identity: true,
        width: '30%',
        cell: l => identity(l.label, `Debt #${l.id} · ${LIABILITY_TYPE_LABELS[l.type] ?? l.type}`),
      },
      {
        key: 'principal',
        label: 'Principal',
        numeric: true,
        primary: true,
        width: '20%',
        cell: l =>
          isLiabilityAmount(l.principal)
            ? figure(usdOwed(l.principal, 2), { bar: fraction(l.principal, maxPrincipal()) })
            : figure('Unverified'),
        foot: rows => {
          const total = liabilityTotal(rows, 'principal');
          return figure(total === null ? 'Unverified' : usdOwed(total, 2));
        },
      },
      {
        key: 'rateApr',
        label: 'APR',
        numeric: true,
        width: '16%',
        cell: l => figure(pct(l.rateApr), l.rateApr >= HOT_APR ? { tone: 'caution' } : {}),
      },
      {
        key: 'minPaymentMonthly',
        label: 'Min / mo',
        numeric: true,
        width: '18%',
        cell: l =>
          figure(
            isLiabilityAmount(l.minPaymentMonthly) ? usd(l.minPaymentMonthly, 2) : 'Unverified',
          ),
        foot: rows => {
          const total = liabilityTotal(rows, 'minPaymentMonthly');
          return figure(total === null ? 'Unverified' : usd(total, 2));
        },
      },
      {
        key: 'target',
        label: 'Status',
        width: '16%',
        cell: l => {
          if (!isLiabilityAmount(l.principal)) return note('Check principal');
          if (!isLiabilityAmount(l.minPaymentMonthly)) return note('Check minimum');
          const order = ledgerOrder(l);
          if (typeof order === 'string') return note(order);
          if (order === 1) return badge('avalanche target', 'primary');
          if (order) return note(`Preview #${order}`);
          if (l.principal === 0) return note('No balance');
          if (l.rateApr >= HOT_APR) return badge('over line', 'warning');
          return note(DASH);
        },
      },
    ],
  },
  () =>
    stateOf(
      situation(),
      situationError(),
      () => sortedLiabilities(),
      () => void loadSituation(),
    ),
);

// ─── tax thresholds ──────────────────────────────────────────

interface ThresholdRow {
  name: string;
  amount: number;
  crossed: boolean;
  distance: number;
}

bindTable<ThresholdRow>(
  'threshold-rows',
  {
    caption: 'Where the next dollar changes the rules.',
    emptyMessage: 'No thresholds configured.',
    skeletonRows: 3,
    rowVariant: t => (t.crossed ? 'muted' : undefined),
    columns: [
      {
        key: 'name',
        label: 'Threshold',
        identity: true,
        width: '38%',
        cell: t => identity(t.name),
      },
      {
        key: 'amount',
        label: 'Crosses at',
        numeric: true,
        width: '30%',
        cell: t => figure(usd(t.amount)),
      },
      {
        key: 'distance',
        label: 'Headroom',
        numeric: true,
        primary: true,
        width: '32%',
        cell: t =>
          t.crossed
            ? badge('crossed', 'error')
            : figure(usd(t.distance), t.distance / t.amount <= 0.1 ? { tone: 'caution' } : {}),
      },
    ],
  },
  () =>
    stateOf(
      situation(),
      situationError(),
      s =>
        THRESHOLDS.map(t => ({
          ...t,
          crossed: s.projectedMagi >= t.amount,
          distance: t.amount - s.projectedMagi,
        })),
      () => void loadSituation(),
    ),
);

// ─── S-Corp ladder ───────────────────────────────────────────
// Emphasis marks the FIRST rung that clears payroll overhead — the
// break-even. The old rule emphasised every row saving over $2,000, which
// was all four, so the whole table read as emphasised and the one useful
// row was invisible.

const scorpBreakEven = computed(() => {
  const ladder = situation()?.scorpLadder ?? [];
  return ladder.findIndex(r => r.ficaSavings > SCORP_OVERHEAD);
});

const maxScorpSaving = computed(() =>
  Math.max(0, ...(situation()?.scorpLadder ?? []).map(r => r.ficaSavings)),
);

bindTable<ScorpRow>(
  'scorp-rows',
  {
    caption: 'FICA at each rung of self-employed net profit.',
    emptyMessage: 'No ladder available.',
    skeletonRows: 4,
    rowVariant: (_r, i) => (i === scorpBreakEven() ? 'emphasis' : undefined),
    columns: [
      {
        key: 'netProfit',
        label: 'SE net / yr',
        identity: true,
        width: '26%',
        cell: (r, i) => identity(usd(r.netProfit), i === scorpBreakEven() ? 'break-even' : ''),
      },
      {
        key: 'soleProp',
        label: 'Sole prop FICA',
        numeric: true,
        width: '24%',
        cell: r => figure(usdOwed(r.soleProp.fica)),
      },
      {
        key: 'scorp',
        label: 'S-Corp FICA',
        numeric: true,
        width: '24%',
        cell: r => figure(usdOwed(r.scorp.fica)),
      },
      {
        key: 'ficaSavings',
        label: 'Saved',
        numeric: true,
        primary: true,
        width: '26%',
        cell: r =>
          figure(usdSigned(r.ficaSavings), {
            ...(r.ficaSavings > SCORP_OVERHEAD ? { tone: 'gain' as const } : {}),
            bar: fraction(r.ficaSavings, maxScorpSaving()),
          }),
      },
    ],
  },
  () =>
    stateOf(
      situation(),
      situationError(),
      s => s.scorpLadder,
      () => void loadSituation(),
    ),
);

// ─── tax levers ──────────────────────────────────────────────

bindText('augusta-income', () => {
  const s = situation();
  return s ? usd(s.augusta.taxFreeIncome) : DASH;
});
bindText('augusta-benefit', () => {
  const s = situation();
  if (!s) return DASH;
  return `${s.augusta.rentalDays} days × ${usd(s.augusta.dailyRate)} · ${usd(
    s.augusta.taxBenefit,
  )} benefit`;
});
bindAttr('augusta-benefit', 'data-tone', () => (situation() ? 'gain' : null));

bindText('ctc-current', () => {
  const s = situation();
  return s ? usd(s.ctc.currentAnnual) : DASH;
});
bindText('ctc-status', () => {
  const s = situation();
  if (!s) return DASH;
  const full = s.ctc.baseCredit * s.ctc.kids;
  if (s.ctc.currentAnnual === full) return `full · ${s.ctc.kids} × ${usd(s.ctc.baseCredit)}`;
  if (s.ctc.currentAnnual === 0) return 'fully phased out';
  return `reduced from ${usd(full)}`;
});
bindAttr('ctc-status', 'data-tone', () => {
  const s = situation();
  if (!s) return null;
  const full = s.ctc.baseCredit * s.ctc.kids;
  if (s.ctc.currentAnnual === full) return 'gain';
  return s.ctc.currentAnnual === 0 ? 'loss' : 'caution';
});

bindText('salt-current', () => {
  const s = situation();
  return s ? usd(s.salt.currentAnnual) : DASH;
});
bindText('salt-status', () => {
  const s = situation();
  if (!s) return DASH;
  return s.salt.currentAnnual === s.salt.cap2026Base
    ? `full cap · ${usd(s.salt.cap2026Base)}`
    : `reduced from ${usd(s.salt.cap2026Base)}`;
});
bindAttr('salt-status', 'data-tone', () => {
  const s = situation();
  if (!s) return null;
  return s.salt.currentAnnual === s.salt.cap2026Base ? 'gain' : 'caution';
});

// ─── waterfall ───────────────────────────────────────────────
// Every step renders its own sign, so the routing reads as an arithmetic
// with no colour at all. The residual is the one emphasised row.

interface Step {
  label: string;
  detail?: string;
  amount: number | string;
  /** Signed presentation: deductions render negative. */
  outflow: boolean;
  residual?: boolean;
}

const waterfallSteps = computed<readonly Step[]>(() => {
  const s = scenario();
  if (!s) return [];
  const w = s.waterfall;
  const liabilities = s.targetBalances ?? [];
  // A month that does not cover itself has one number that matters more
  // than any other: the size of the hole. It takes the residual emphasis
  // from Unallocated (which is then a meaningless $0.00), so at most one
  // row is ever emphasised.
  const held = w.debtAvalanche.withheld === 'minimums';
  const short = !held && w.shortfall > 0;
  const allocations = w.debtAvalanche.allocations;
  const targets = allocations?.length ? allocations : [w.debtAvalanche];
  return [
    { label: 'Gross in', amount: w.grossIn, outflow: false },
    { label: 'Tax reserve', detail: '33% of SE net', amount: w.taxReserve, outflow: true },
    {
      label: 'Fixed obligations',
      detail: 'Includes monthly minimums',
      amount: held ? 'Unverified' : w.fixedObligations,
      outflow: true,
    },
    { label: 'Liquidity floor', amount: w.liquidityReserve, outflow: true },
    ...(short || held
      ? [
          {
            label: 'Shortfall',
            detail: held ? 'Check monthly minimums' : 'this month does not cover itself',
            amount: held ? 'Unverified' : w.shortfall,
            outflow: true,
            residual: short,
          },
        ]
      : []),
    ...targets.map((row, i) => ({
      label: targets.length === 1 ? 'Debt avalanche' : `Debt ${i + 1} of ${targets.length}`,
      detail: held ? 'Check monthly minimums' : liabilityLabel(row.liabilityId, liabilities),
      amount: held ? 'On hold' : row.amount,
      outflow: true,
    })),
    {
      label: 'Unallocated',
      amount: held ? 'Unverified' : w.discretionary,
      outflow: false,
      residual: !short && !held,
    },
  ];
});

const grossIn = computed(() => scenario()?.waterfall.grossIn ?? 0);

// Bars scale to the largest quantity in the table, not to gross in. In a
// covered month that is gross in; in a short month an outflow can exceed it,
// and scaling to gross in would draw a $5,650 obligation against $1,000 of
// income as the same full bar as one that consumed exactly the income.
const barScale = computed(() => {
  let max = grossIn();
  for (const step of waterfallSteps()) {
    if (typeof step.amount !== 'number') return null;
    max = Math.max(max, step.amount);
  }
  return max;
});

bindHidden('waterfall', previewUnavailable);
bindTable<Step>(
  'waterfall-rows',
  {
    // Read at render time, inside bindTable's effect, so the caption follows
    // the scenario without the primitive having to accept a signal.
    get caption(): string {
      if (scenario()?.waterfall.debtAvalanche.withheld)
        return 'Monthly preview. Check monthly minimums before comparing amounts.';
      return (scenario()?.waterfall.shortfall ?? 0) > 0
        ? 'One month of income — it does not cover the month.'
        : 'Monthly preview. Daily cash availability is unknown.';
    },
    emptyMessage: 'Enter an amount above to route a month.',
    skeletonRows: 6,
    rowVariant: step => (step.residual ? 'emphasis' : undefined),
    columns: [
      {
        key: 'label',
        label: 'Step',
        identity: true,
        width: '55%',
        cell: step => identity(step.label, step.detail),
      },
      {
        key: 'amount',
        label: 'Amount',
        numeric: true,
        primary: true,
        width: '45%',
        // Keep cents visible so the comparison uses the same precision as the preview.
        cell: step => {
          if (typeof step.amount !== 'number') return figure(step.amount);
          const scale = barScale();
          return figure(step.outflow ? usdOwed(step.amount, 2) : usd(step.amount, 2), {
            bar: scale === null ? undefined : fraction(step.amount, scale),
          });
        },
      },
    ],
  },
  () => {
    if (situationError()) {
      return {
        status: 'error',
        message: situationError() ?? '',
        retry: () => void loadSituation(),
      };
    }
    if (scenario() == null) return { status: 'loading' };
    return { status: 'ready', rows: waterfallSteps() };
  },
);

// The waterfall shows every capped row. Announce the total and remainder
// without treating the recorded principal as a payoff quote.
bindText('allocation-note', () => {
  const current = scenario();
  if (!current || situationError()) return '';
  const preview = current.waterfall;
  const allocation = preview.debtAvalanche;
  if (allocation.withheld === 'minimums')
    return 'Extra payments are on hold. Check each monthly minimum in Settings and enter amounts to the cent. The unallocated amount is unverified.';
  const count = allocation.allocations?.length ?? 0;
  if (count <= 1 && preview.discretionary <= 0) return '';
  const remainder = `${usd(preview.discretionary, 2)} remains unallocated.`;
  if (count > 1)
    return `The preview allocates ${usd(allocation.amount, 2)} across ${count} balances. ${remainder}`;
  if (allocation.liabilityId === null) return `No eligible target. ${remainder}`;
  const target = current.targetBalances?.find(row => row.id === allocation.liabilityId);
  if (!target) return `The recorded principal for this allocation is unavailable. ${remainder}`;
  return `The preview caps the extra amount for ${target.label} at ${usd(allocation.amount, 2)}. ${remainder}`;
});

bindText('wf-threshold', () => {
  const s = scenario();
  if (!s) return DASH;
  return s.nextThreshold.amount === null
    ? 'all crossed'
    : `${s.nextThreshold.name} · ${usd(s.nextThreshold.distance)} away`;
});
bindText('wf-magi', () => (scenario() ? usd(scenario()!.magiProjection) : DASH));

function dailyExample(choice: string, deadline: string) {
  const example = compareDailyExample(choice, deadline);
  if (!example) return null;
  const { settledCents, result, comparison } = example;
  const close = `Example closing balance on February 29 is ${usd(settledCents / 100, 2)}.`;
  if (result.status === 'unknown' || !comparison) {
    const issue =
      result.status === 'unknown' &&
      result.reason === 'unreconciled' &&
      result.differenceCents !== null
        ? `The balance differs from settled transactions by ${usd(Math.abs(result.differenceCents) / 100, 2)}.`
        : 'The dated evidence is incomplete.';
    return {
      message: `${close} ${issue} Daily coverage is unknown. No autopay comparison is available.`,
      rows: [],
      comparison: [],
    };
  }
  const timing =
    choice === 'pending'
      ? 'The pending deposit does not count.'
      : 'The deposit settles on the due date. Without an arrival time, the preview counts the bill first.';
  const finding =
    result.status === 'shortfall'
      ? `${timing} Cash falls ${usd(result.peakShortfallCents / 100, 2)} below the floor on ${result.firstShortfall}.`
      : 'The deposit settles before the bill is due. Cash stays at or above the floor through March 1.';
  const difference = comparison.sameDailyLows
    ? 'The preview and ordinary autopay have the same daily lows and gaps.'
    : 'The daily lows differ. Compare the two examples below.';
  return {
    message: `${close} The balance matches settled transactions. ${finding} ${difference}`,
    rows: result.days,
    comparison: comparison.rows,
  };
}

// A deposit can be deselected to close the example. While open, exactly one
// deadline stays selected as the reader switches between deposit states.
function dailyChoice(group: HTMLElement, initial = '') {
  const choice = signal(initial);
  for (const button of group.querySelectorAll('button')) {
    const selected = () => choice() === button.value;
    button.addEventListener('click', () => choice.set(!initial && selected() ? '' : button.value));
    bindAttr(button, 'aria-pressed', () => String(selected()));
    bindAttr(button, 'data-variant', () => (selected() ? 'primary' : 'default'));
  }
  return choice;
}

const example = document.getElementById('daily-control');
const billDeadline = document.getElementById('daily-deadline');
if (example && billDeadline) {
  const choice = dailyChoice(example);
  const deadline = dailyChoice(billDeadline, '2028-03-01');
  const daily = computed(() => dailyExample(choice(), deadline()));
  bindHidden('daily-case', () => !daily());
  bindHidden(billDeadline, () => !daily());
  bindHidden('daily-rows', () => !daily()?.rows.length);
  bindHidden('daily-comparison', () => !daily()?.comparison.length);
  bindText('daily-result', () => daily()?.message ?? '');
  bindTable<ExampleCashMetrics>(
    'daily-comparison',
    {
      get caption() {
        const due = deadline() === '2028-02-29' ? 'February 29' : 'March 1';
        return `Same ledger and $20 floor. On ${due} the preview reserves the remaining $60 and ordinary autopay debits it. Both examples exclude fees and interest.`;
      },
      emptyMessage: 'No matched figures to show.',
      columns: [
        {
          key: 'method',
          label: 'Example',
          identity: true,
          cell: row => identity(row.method === 'preview' ? 'Daily preview' : 'Ordinary autopay'),
        },
        {
          key: 'lowest',
          label: 'Lowest cash',
          numeric: true,
          cell: row => figure(usd(row.lowestCents / 100, 2)),
        },
        {
          key: 'gap',
          label: 'Largest gap',
          numeric: true,
          cell: row => figure(usd(row.peakShortfallCents / 100, 2)),
        },
        {
          key: 'days',
          label: 'Days below floor',
          numeric: true,
          cell: row => figure(String(row.daysBelowFloor)),
        },
      ],
    },
    () => ({ status: 'ready', rows: daily()?.comparison ?? [] }),
  );
  bindTable<LiquidityDay>(
    'daily-rows',
    {
      caption:
        'Example only. The daily low counts bills before deposits. March 1 has no observed close.',
      emptyMessage: 'No daily figures to show.',
      columns: [
        { key: 'date', label: 'Date', identity: true, cell: day => identity(day.date) },
        {
          key: 'reserve',
          label: 'New reserve',
          numeric: true,
          cell: day => figure(usd(day.reservedCents / 100, 2)),
        },
        {
          key: 'close',
          label: 'Settled close',
          numeric: true,
          cell: day =>
            figure(day.settledCloseCents === null ? DASH : usd(day.settledCloseCents / 100, 2)),
        },
        {
          key: 'low',
          label: 'Daily low',
          numeric: true,
          cell: day => figure(usd(day.lowCents / 100, 2)),
        },
        {
          key: 'gap',
          label: 'Below floor',
          numeric: true,
          cell: day =>
            figure(usd(day.shortfallCents / 100, 2), {
              tone: day.shortfallCents ? 'loss' : undefined,
            }),
        },
      ],
    },
    () => ({ status: 'ready', rows: daily()?.rows ?? [] }),
  );
  example.removeAttribute('hidden');
}

// ─── saved scenarios ─────────────────────────────────────────

const savedRows = document.getElementById('saved-rows');

function allocationLabel(s: SavedScenario): string {
  const { debtAvalanche: plan, shortfall, discretionary } = s.result.waterfall;
  if (plan.withheld === 'minimums') return 'On hold · check minimums';
  // Zero extra payments and zero unallocated cash occur on both sides of
  // the boundary. Only the saved result can distinguish a gap from a tie.
  const gap =
    shortfall > 0 && isLiabilityAmount(shortfall) ? `Monthly shortfall · ${usd(shortfall, 2)}` : '';
  if (!plan.allocations)
    return gap ? `Earlier single-target model · ${gap}` : 'Earlier single-target model';
  const count = plan.allocations.length;
  if (!count) {
    if (gap) return gap;
    if (shortfall === 0 && discretionary === 0) return 'Monthly break-even';
    return 'No extra allocation';
  }
  return count === 1 ? '1 balance' : `${count} balances`;
}

function savedAllocation(s: SavedScenario): string {
  const saved = stamp(s.createdAt);
  const name = identity(`Scenario #${s.id}`, saved);
  const count = allocationLabel(s);
  const plan = s.result.waterfall.debtAvalanche;
  if (plan.withheld || !plan.allocations?.length) return name + note(count);

  // The saved IDs and order are independent of subsequent edits to the debts.
  const label = escapeAttr(`${count} in scenario #${s.id} saved ${saved}`);
  const debts = plan.allocations
    .map(row => `<li>${identity(`Debt #${row.liabilityId}`, usdOwed(row.amount, 2))}</li>`)
    .join('');
  return (
    name +
    `<details><summary aria-label="${label}">${text(count)}</summary><ol>${debts}</ol></details>`
  );
}

bindTable<SavedScenario>(
  savedRows,
  {
    caption: 'Open a balance count to see the saved debt IDs and simulated amounts in order.',
    emptyMessage: 'No saved scenarios yet — run one above and press Save scenario.',
    skeletonRows: 3,
    columns: [
      {
        key: 'createdAt',
        label: 'Saved',
        identity: true,
        width: '16%',
        cell: savedAllocation,
      },
      {
        key: 'in',
        label: 'SE net / mo',
        numeric: true,
        width: '13%',
        cell: s => figure(usd(s.inputs.greenputMonthlyNet, 2)),
      },
      {
        key: 'oneTimeIncome',
        label: 'One-time',
        numeric: true,
        width: '13%',
        cell: s => figure(usd(s.inputs.oneTimeIncome ?? 0, 2)),
      },
      {
        key: 'avalanche',
        label: 'Avalanche',
        numeric: true,
        width: '13%',
        cell: s =>
          figure(
            s.result.waterfall.debtAvalanche.withheld
              ? 'On hold'
              : usdOwed(s.result.waterfall.debtAvalanche.amount, 2),
          ),
      },
      {
        key: 'discretionary',
        label: 'Unallocated',
        numeric: true,
        width: '15%',
        cell: s =>
          figure(
            s.result.waterfall.debtAvalanche.withheld
              ? 'Unverified'
              : usd(s.result.waterfall.discretionary, 2),
          ),
      },
      {
        key: 'threshold',
        label: 'Threshold',
        width: '13%',
        cell: s =>
          s.result.nextThreshold.amount === null
            ? badge('all crossed', 'warning')
            : text(`${s.result.nextThreshold.name} · ${usd(s.result.nextThreshold.distance)}`),
      },
      {
        key: 'actions',
        label: 'Actions',
        width: '17%',
        // A cell is an HTML string and `bindTable` rewrites the container on
        // every run, so no listener can live here — the row id rides on a
        // data attribute and one delegated click handler below picks it up.
        cell: s =>
          renderButton('Delete', {
            variant: 'default',
            size: 'lg',
            attrs: `data-delete-scenario="${escapeAttr(String(s.id))}" aria-label="Delete scenario #${escapeAttr(String(s.id))} saved ${escapeAttr(stamp(s.createdAt))}"`,
          }),
      },
    ],
  },
  () => {
    if (savedError()) {
      return { status: 'error', message: savedError() ?? '', retry: () => void loadSaved() };
    }
    if (!savedLoaded()) return { status: 'loading' };
    return { status: 'ready', rows: savedScenarios() };
  },
);

// Attached once, outside any effect: the table's markup is replaced on every
// render, but the container it lives in is not.
savedRows?.addEventListener('click', event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLButtonElement>('[data-delete-scenario]');
  if (!button) return;
  const id = Number(button.dataset.deleteScenario);
  if (!Number.isSafeInteger(id) || id < 1) return;
  void deleteScenario(id, button);
});

async function deleteScenario(id: number, button: HTMLButtonElement): Promise<void> {
  const row = savedScenarios().find(s => s.id === id);
  if (!row) return;
  const ok = await confirmDialog({
    title: `Delete scenario #${row.id}?`,
    body: `Saved ${stamp(row.createdAt)} · ${allocationLabel(row)}. This removes only the saved simulation and cannot be undone.`,
    confirmLabel: 'Delete',
    cancelLabel: 'Keep',
    destructive: true,
  });
  if (!ok) return;

  button.disabled = true;
  try {
    const res = await apiFetch(`/api/scenarios/${encodeURIComponent(String(id))}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      setStatus(`Couldn't delete scenario (HTTP ${res.status}). Try again.`, 'error');
      return;
    }
    setStatus('Scenario deleted.', 'ok');
    window.setTimeout(() => setStatus(''), 2000);
  } catch (err) {
    const message =
      err instanceof Error
        ? `Couldn't delete scenario: ${err.message}`
        : 'Network error. Try again.';
    setStatus(message, 'error');
  } finally {
    button.disabled = false;
    void loadSaved();
  }
}

// ─── scenario status ─────────────────────────────────────────

bindText('scenario-status', statusMsg);
bindAttr('scenario-status', 'data-state', () => statusState() ?? null);

// ─── connected accounts ──────────────────────────────────────
// Debt balances render negative and net into the totals row, so the table
// foots to an actual position rather than a pile of unsigned magnitudes.

const DEBT_TYPES = new Set(['credit', 'loan']);

function isDebt(a: AccountRow): boolean {
  return DEBT_TYPES.has(a.type);
}

function signedBalance(a: AccountRow): number {
  const v = a.currentBalance ?? 0;
  return isDebt(a) ? -Math.abs(v) : v;
}

bindText('accounts-cash', () => {
  const d = accountsData();
  return d && d.accounts.length ? usd(d.totals.cash) : DASH;
});
bindText('accounts-credit', () => {
  const d = accountsData();
  return d && d.accounts.length ? usdOwed(d.totals.creditDebt) : DASH;
});
bindText('accounts-loan', () => {
  const d = accountsData();
  return d && d.accounts.length ? usdOwed(d.totals.loanDebt) : DASH;
});
bindText('accounts-meta', () => {
  const d = accountsData();
  if (!d) return DASH;
  return d.accounts.length === 0 ? 'none linked' : `${d.accounts.length} linked`;
});

bindTable<AccountRow>(
  'accounts-rows',
  {
    caption: 'Balances owed render negative and net into the total.',
    emptyMessage: 'No accounts connected yet.',
    emptyAction: { href: '/settings', label: 'Connect a bank via Plaid →' },
    footLabel: 'Net position',
    skeletonRows: 4,
    columns: [
      {
        key: 'name',
        label: 'Account',
        identity: true,
        width: '34%',
        cell: a =>
          identity(
            a.name,
            [a.institution, a.mask ? `····${a.mask}` : null].filter(Boolean).join(' · '),
          ),
      },
      {
        key: 'type',
        label: 'Type',
        width: '22%',
        cell: a =>
          isDebt(a)
            ? badge(a.subtype ?? a.type, 'error')
            : note([a.type, a.subtype].filter(Boolean).join(' / ')),
      },
      {
        key: 'currentBalance',
        label: 'Current',
        numeric: true,
        primary: true,
        width: '22%',
        cell: a =>
          figure(
            a.currentBalance == null ? DASH : usd(signedBalance(a)),
            isDebt(a) ? { tone: 'loss' } : {},
          ),
        foot: rows => figure(usd(rows.reduce((sum, r) => sum + signedBalance(r), 0))),
      },
      {
        key: 'availableBalance',
        label: 'Available',
        numeric: true,
        width: '22%',
        cell: a => figure(a.availableBalance == null ? DASH : usd(a.availableBalance)),
      },
    ],
  },
  () =>
    stateOf(
      accountsData(),
      accountsError(),
      d => d.accounts,
      () => void loadAccounts(),
    ),
);

// ─── live preview (debounced) ────────────────────────────────

const form = document.getElementById('scenario-form');
const seInput = document.getElementById('greenput-input');
const otInput = document.getElementById('onetime-input');

let previewTimer: number | null = null;
let previewRevision = 0;
let previewError = '';
function scenarioError(message: string, save: boolean, revision: number): void {
  if (revision !== previewRevision) {
    if (save && statusMsg() === 'Saving…')
      setStatus('Could not confirm the previous save.', 'error');
    return;
  }
  scenario.set(null);
  previewUnavailable.set(true);
  // A successful preview may clear its own error, never a failed save.
  previewError = save ? '' : message;
  setStatus(message, 'error');
}
function schedulePreview(): void {
  // Invalidate older responses as soon as typing starts, including during
  // the debounce interval. An earlier result must not replace the new one.
  previewRevision++;
  scenario.set(null);
  previewUnavailable.set(false);
  if (previewTimer !== null) window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => {
    previewTimer = null;
    void runScenario(false);
  }, 250);
}

/**
 * A blank amount means zero. Invalid amounts, including fractional cents,
 * leave the preview unavailable until the reader corrects the field.
 */
function readAmount(el: Element | null): number | null {
  if (el instanceof HTMLInputElement && el.validity.badInput) return null;
  const raw = (el as HTMLInputElement | null)?.value ?? '';
  if (raw.trim() === '') return 0;
  const n = Number(raw);
  return isScenarioAmount(n) ? n : null;
}

function markInvalid(el: Element | null, invalid: boolean): void {
  if (!(el instanceof HTMLInputElement)) return;
  el.setAttribute('aria-invalid', String(invalid));
  if (invalid) el.setAttribute('aria-describedby', 'scenario-status');
  else el.removeAttribute('aria-describedby');
}

function readInputs(): { greenputMonthlyNet: number; oneTimeIncome: number } | null {
  const greenputMonthlyNet = readAmount(seInput);
  const oneTimeIncome = readAmount(otInput);
  markInvalid(seInput, greenputMonthlyNet === null);
  markInvalid(otInput, oneTimeIncome === null);
  if (greenputMonthlyNet === null || oneTimeIncome === null) return null;
  return { greenputMonthlyNet, oneTimeIncome };
}

async function runScenario(save: boolean): Promise<void> {
  if (save && previewTimer !== null) {
    window.clearTimeout(previewTimer);
    previewTimer = null;
  }
  const revision = ++previewRevision;
  const inputs = readInputs();
  if (!inputs) {
    scenarioError(
      `Preview unavailable. Enter a non-negative amount up to ${MAX_SCENARIO_INPUT.toLocaleString()} with at most two decimal places.`,
      false,
      revision,
    );
    if (save) form?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
    return;
  }
  const { greenputMonthlyNet, oneTimeIncome } = inputs;
  // Only a deliberate Save persists a row; the debounced preview computes
  // and nothing else (the worker defaults `persist` to false as well).
  const body: Record<string, number | boolean> = { greenputMonthlyNet, persist: save };
  if (oneTimeIncome > 0) body.oneTimeIncome = oneTimeIncome;

  if (save) setStatus('Saving…');

  try {
    const res = await apiFetch('/api/scenario', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      if (res.status === 409) {
        const body = await res.json().catch(() => null);
        if (body?.error?.code === 'UNVERIFIED_RESERVE' && typeof body.error.message === 'string') {
          scenarioError(
            `${save ? 'Scenario not saved' : 'Preview unavailable'}. ${body.error.message}`,
            save,
            revision,
          );
          return;
        }
      }
      scenarioError(`Couldn't run scenario (HTTP ${res.status}). Try again.`, save, revision);
      return;
    }
    const data = (await res.json()) as ScenarioPreview;
    if (save) void loadSaved();
    if (revision !== previewRevision) {
      if (save && statusMsg() === 'Saving…') setStatus('Previous inputs saved.', 'ok');
      return;
    }
    scenario.set(data);
    previewUnavailable.set(false);
    if (save) {
      setStatus('Saved.', 'ok');
      window.setTimeout(() => {
        if (statusMsg() === 'Saved.') setStatus('');
      }, 2000);
    } else if (previewError && statusMsg() === previewError) {
      previewError = '';
      setStatus('');
    }
  } catch (err) {
    const message =
      err instanceof Error ? `Couldn't run scenario: ${err.message}` : 'Network error. Try again.';
    scenarioError(message, save, revision);
  }
}

async function loadMe(): Promise<void> {
  try {
    const res = await apiFetch('/api/auth/me');
    if (!res.ok) return;
    me.set((await res.json()) as MeResponse);
  } catch {
    /* header keeps its neutral "Signed in" */
  }
}

async function loadSituation(): Promise<void> {
  situationError.set(null);
  try {
    const res = await apiFetch('/api/situation');
    if (!res.ok) throw new Error(await errorMessage(res));
    const data = (await res.json()) as SituationResponse;
    situation.set(data);
  } catch (err) {
    const detail = err instanceof Error ? err.message : '';
    /*
     * The worker's messages are complete sentences that already say what to
     * do — the 409 names the filing statuses it can actually model — so they
     * are shown as written rather than parenthesised behind a generic lead.
     * A bare status code or a network failure is all we have for the rest,
     * and that gets the generic sentence.
     */
    situationError.set(
      /[.!?]$/.test(detail)
        ? detail
        : `Couldn't load your situation${detail ? ` (${detail})` : ''}.`,
    );
  }
}

async function loadSaved(): Promise<void> {
  savedError.set(null);
  try {
    const res = await apiFetch('/api/scenarios');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { scenarios: SavedScenario[] };
    savedScenarios.set(data.scenarios);
  } catch (err) {
    const detail = err instanceof Error ? ` (${err.message})` : '';
    savedError.set(`Couldn't load saved scenarios${detail}.`);
  } finally {
    savedLoaded.set(true);
  }
}

async function loadAccounts(): Promise<void> {
  accountsError.set(null);
  try {
    const res = await apiFetch('/api/plaid/accounts');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as AccountsResponse;
    accountsData.set(data);
  } catch (err) {
    const detail = err instanceof Error ? ` (${err.message})` : '';
    accountsError.set(`Couldn't load connected accounts${detail}.`);
  }
}

if (form instanceof HTMLFormElement) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    await withSubmitting(form, () => runScenario(true));
  });
}
if (seInput instanceof HTMLInputElement) seInput.addEventListener('input', schedulePreview);
if (otInput instanceof HTMLInputElement) otInput.addEventListener('input', schedulePreview);

void loadMe();
void loadSituation().then(() => void runScenario(false));
void loadSaved();
void loadAccounts();
