// GreenPut job evidence shared by the business and the linked account.
// A recorded work interval is independent of booking, acceptance and payment.
import { instant, recordedAppointment, slotLabel } from './service-time.js';

export const finishedWork = status => ['completed', 'invoiced', 'paid'].includes(status);

export function workRecord(row) {
  const booked = instant(row.booked_at);
  const ended = instant(row.actual_end);
  const unknown = { items: [{ title:'Recorded work time unavailable' }] };
  if (!finishedWork(row.status) || !booked || !ended || ended < booked || Date.parse(ended) > Date.now()) return unknown;
  // GreenPut allows scheduled → completed without pressing Start. An end
  // alone can establish invoice chronology but never elapsed time.
  if (row.actual_start === null) {
    return { items: [{ title:'Recorded finish', detail:ended.replace('T',' ').replace(/(?:\.000)?Z$/, ' UTC') },
      { title:'Duration unavailable', detail:'No start time was recorded.' }], ended };
  }
  const visit = recordedAppointment({
    scheduled_start: row.actual_start, scheduled_end: row.actual_end, time_zone: row.time_zone,
  });
  if (!visit || visit.startUtc < booked) return unknown;
  const items = [{ title: 'Recorded work time', detail: slotLabel(visit, 'UTC') }];
  if (visit.local) items.unshift({ title: 'Work in ' + visit.zone, detail: visit.local });
  items.push({ title: 'Recorded duration', detail: visit.duration });
  return { items, ended: visit.endUtc };
}

export const acceptance = 'Customer acceptance is unverified.';

// Keep the exact number printed on the invoice, including an optional #.
// It is only a display label, never an identifier for loading records.
export const displayJobNumber = value => typeof value === 'string' && /^#?\d{1,8}$/.test(value) ? value : null;

export const utcTime = new Intl.DateTimeFormat('en-US', {
  timeZone:'UTC', month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short',
});

export function billingTime(raw) {
  // D1's datetime('now') produces UTC without an explicit offset.
  const at = instant(typeof raw === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw)
    ? raw.replace(' ', 'T') + 'Z' : raw);
  return at && Date.parse(at) <= Date.now() ? at : null;
}

export const validCents = cents => Number.isSafeInteger(cents) && cents >= 0;
export const dollars = cents => Math.floor(cents / 100).toLocaleString('en-US') + '.' + String(cents % 100).padStart(2,'0') + ' USD';

// Signed change orders use the writer's Math.round interval [-0.5, 0.5).
// Keep descriptions and private notes out of both projections. Guard the
// sum of magnitudes so a large credit cannot hide lost integer precision.
export const invoiceLines = `(
    SELECT json_object('count', count(*),
      'subtotal', CASE WHEN total(abs(1.0 * li.total)) <= 9007199254740991 THEN CAST(total(li.total) AS INTEGER) END,
      'invalid', count(*) FILTER (WHERE NOT coalesce((
        li.quantity > 0 AND li.quantity <= 9007199254740991
        AND li.unit_price BETWEEN -9007199254740991 AND 9007199254740991 AND li.unit_price=CAST(li.unit_price AS INTEGER)
        AND li.total BETWEEN -9007199254740991 AND 9007199254740991 AND li.total=CAST(li.total AS INTEGER)
        AND li.quantity*li.unit_price-li.total >= -0.5 AND li.quantity*li.unit_price-li.total < 0.5
      ),0)))
    FROM job_line_items li WHERE li.job_id=j.id
  )`;

export function invoiceAmounts(row) {
  const lines = JSON.parse(row.lines);
  const subtotal = lines.count && !lines.invalid && validCents(lines.subtotal) ? lines.subtotal : null;
  // A zero default without supporting lines cannot establish a zero invoice.
  const amount = validCents(row.invoice_cents) && (row.invoice_cents || subtotal === 0) ? row.invoice_cents : null;
  return { amount, subtotal, count: lines.count, issuedAt: billingTime(row.invoiced_at) };
}
