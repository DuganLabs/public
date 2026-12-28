/**
 * Currency + relative-time formatters. Replace `GpCurrencyPipe` and
 * `RelativeTimePipe` from the Angular shell.
 */

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

const usdCents = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

export function formatCurrency(
  value: number,
  options: { cents?: boolean } = {},
): string {
  return options.cents ? usdCents.format(value) : usd.format(value);
}

/** Preserve exact safe integer cents instead of rounding a fractional dollar. */
export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) return 'Unknown';
  const amount = BigInt(Math.abs(cents));
  const dollars = formatCurrency(Number(amount / 100n));
  return (
    (cents < 0 ? '-' : '') +
    dollars +
    '.' +
    String(amount % 100n).padStart(2, '0')
  );
}
/** "420.50", "$1,200", "-100" → signed whole cents; null when not money. */
export function parseDollars(text: string): number | null {
  const parts = /^(-?)\$?(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(
    text.trim(),
  );
  if (!parts?.[2]) return null;
  const whole = Number(parts[2].replaceAll(',', ''));
  const cents = whole * 100 + Number((parts[3] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? (parts[1] ? -cents : cents) : null;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

export function formatRelativeTime(
  iso: string | Date,
  now: Date = new Date(),
): string {
  const then = iso instanceof Date ? iso : new Date(iso);
  const diff = now.getTime() - then.getTime();
  if (Number.isNaN(diff)) return '';
  if (diff < MINUTE) return 'just now';
  if (diff < HOUR) {
    const m = Math.floor(diff / MINUTE);
    return `${m} minute${m === 1 ? '' : 's'} ago`;
  }
  if (diff < DAY) {
    const h = Math.floor(diff / HOUR);
    return `${h} hour${h === 1 ? '' : 's'} ago`;
  }
  if (diff < WEEK) {
    const d = Math.floor(diff / DAY);
    return `${d} day${d === 1 ? '' : 's'} ago`;
  }
  return then.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: now.getFullYear() === then.getFullYear() ? undefined : 'numeric',
  });
}
