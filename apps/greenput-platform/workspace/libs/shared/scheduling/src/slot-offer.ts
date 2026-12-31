import type { D1Database } from '@cloudflare/workers-types';
import { generateSlots } from './slots.ts';
import type { BookedInterval, Slot } from './slots.ts';
import { isBookable } from '../../utils/src/availability.ts';
import type { DatedHours, WeekdayHours } from '@greenput/shared/utils';

const DAY_MS = 24 * 60 * 60_000;
/** The booking policy and hours of a workspace that can be booked. */
export interface BookingPolicy {
  readonly timezone: string;
  readonly leadHours: number;
  readonly horizonDays: number;
  readonly travelBufferMinutes: number;
  readonly concurrency: number;
  readonly week: readonly WeekdayHours[];
  readonly exceptions: readonly DatedHours[];
}

interface PolicyRow {
  timezone: string | null;
  booking_lead_hours: number | null;
  booking_horizon_days: number | null;
  travel_buffer_minutes: number | null;
  concurrent_jobs: number | null;
}

interface WeekRow {
  weekday: number;
  opens_at: string | null;
  closes_at: string | null;
  is_open: number;
}

interface ExceptionRow extends WeekRow {
  date: string;
}

const SELECT_POLICY =
  'SELECT timezone, booking_lead_hours, booking_horizon_days, travel_buffer_minutes, concurrent_jobs FROM workspaces WHERE id = ?';
const SELECT_WEEK =
  'SELECT weekday, opens_at, closes_at, is_open FROM workspace_availability WHERE workspace_id = ? ORDER BY weekday ASC';
const SELECT_EXCEPTIONS =
  'SELECT date, opens_at, closes_at, is_open FROM workspace_availability_exceptions WHERE workspace_id = ? ORDER BY date ASC';

const numberOr = (value: number | null, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * The workspace's hours and policy, or `null` when it cannot be booked: no
 * timezone, or no open weekday (`isBookable` in utils is the one definition).
 */
export async function loadBookingPolicy(
  db: D1Database,
  workspaceId: string,
): Promise<BookingPolicy | null> {
  const policy = await db
    .prepare(SELECT_POLICY)
    .bind(workspaceId)
    .first<PolicyRow>();
  if (!policy) return null;

  const [weekRows, exceptionRows] = await Promise.all([
    db.prepare(SELECT_WEEK).bind(workspaceId).all<WeekRow>(),
    db.prepare(SELECT_EXCEPTIONS).bind(workspaceId).all<ExceptionRow>(),
  ]);
  const week: WeekdayHours[] = weekRows.results.map((r) => ({
    weekday: r.weekday,
    isOpen: r.is_open === 1,
    opensAt: r.opens_at ?? undefined,
    closesAt: r.closes_at ?? undefined,
  }));
  const exceptions: DatedHours[] = exceptionRows.results.map((r) => ({
    date: r.date,
    isOpen: r.is_open === 1,
    opensAt: r.opens_at ?? undefined,
    closesAt: r.closes_at ?? undefined,
  }));

  const source = { timezone: policy.timezone, week, exceptions };
  if (!isBookable(source) || !policy.timezone) return null;

  return {
    timezone: policy.timezone,
    leadHours: numberOr(policy.booking_lead_hours, 24),
    horizonDays: numberOr(policy.booking_horizon_days, 30),
    travelBufferMinutes: numberOr(policy.travel_buffer_minutes, 30),
    concurrency: Math.max(1, Math.floor(numberOr(policy.concurrent_jobs, 1))),
    week,
    exceptions,
  };
}

/**
 * Work already on the calendar: every scheduled or in-progress job that has
 * not ended more than a day before `now`. Cancelled and finished jobs hold
 * no time.
 */
export async function loadBookedIntervals(
  db: D1Database,
  workspaceId: string,
  now: Date,
  /** A job being moved holds no time against itself (GP-105). */
  excludeJobId?: string,
): Promise<BookedInterval[]> {
  const since = new Date(now.getTime() - DAY_MS).toISOString();
  const rows = await db
    .prepare(
      `SELECT scheduled_start, scheduled_end FROM jobs
       WHERE workspace_id = ? AND status IN ('scheduled', 'in_progress') AND scheduled_end >= ?
         AND id <> ?`,
    )
    .bind(workspaceId, since, excludeJobId ?? '')
    .all<{ scheduled_start: string; scheduled_end: string }>();
  return rows.results.map((r) => ({
    startUtc: r.scheduled_start,
    endUtc: r.scheduled_end,
  }));
}

/** What a homeowner can pick from, sized by their own quote. */
export interface SlotOffer {
  readonly timezone: string;
  readonly durationMinutes: number;
  readonly horizonDays: number;
  readonly slots: readonly Slot[];
}

/** Shared read-only availability. A proposed time never reserves capacity. */
export async function availableSlots(
  db: D1Database,
  workspaceId: string,
  durationMinutes: number,
  now: Date,
  excludeJobId?: string,
): Promise<SlotOffer | null> {
  const policy = await loadBookingPolicy(db, workspaceId);
  if (!policy) return null;

  const jobs = await loadBookedIntervals(db, workspaceId, now, excludeJobId);
  const slots = generateSlots({
    availability: policy.week,
    exceptions: policy.exceptions,
    jobs,
    durationMinutes,
    timezone: policy.timezone,
    leadHours: policy.leadHours,
    horizonDays: policy.horizonDays,
    travelBufferMinutes: policy.travelBufferMinutes,
    concurrency: policy.concurrency,
    now,
  });
  return {
    timezone: policy.timezone,
    durationMinutes,
    horizonDays: policy.horizonDays,
    slots,
  };
}
