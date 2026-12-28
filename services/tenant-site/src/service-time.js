// Existing appointments are instants. Never interpret an unzoned local
// string as UTC or construct a slot from a workspace's availability.
export function instant(raw) {
  const match = typeof raw === 'string' && /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(raw);
  if (!match || !Number.isFinite(Date.parse(raw)) || new Date(match[1]).toISOString().slice(0, 10) !== match[1]) return null;
  return new Date(raw).toISOString();
}

export function appointmentWindow(row) {
  const startUtc = instant(row.scheduled_start);
  const endUtc = instant(row.scheduled_end);
  return startUtc && endUtc && startUtc < endUtc ? { startUtc, endUtc } : null;
}

// Compute elapsed time from instants. A repeated hour on a clock is not
// a zero-duration visit. Preserve sub-minute precision on edited jobs.
export function visitLength({ startUtc, endUtc }) {
  const elapsed = Date.parse(endUtc) - Date.parse(startUtc);
  const minutes = Math.floor(elapsed / 60000);
  const seconds = (elapsed % 60000) / 1000;
  return [minutes && minutes + (minutes === 1 ? ' minute' : ' minutes'),
    seconds && seconds + (seconds === 1 ? ' second' : ' seconds')].filter(Boolean).join(' ');
}

export function slotLabel({ startUtc, endUtc }, timeZone) {
  const dates = [new Date(startUtc), new Date(endUtc)];
  const fractional = dates.some(date => date.getUTCMilliseconds());
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'shortOffset',
    ...(fractional || dates.some(date => date.getUTCSeconds()) ? { second: '2-digit' } : {}),
    ...(fractional ? { fractionalSecondDigits: 3 } : {}),
  });
  // Compare the two wall dates and offsets in the saved zone. A UTC date
  // comparison would collapse a local midnight or miss a repeated hour.
  const [start, end] = dates.map(date => {
    const parts = Object.fromEntries(format.formatToParts(date).map(part => [part.type, part.value]));
    const day = parts.weekday + ', ' + parts.month + ' ' + parts.day + ', ' + parts.year;
    const clock = parts.hour + ':' + parts.minute + (parts.second ? ':' + parts.second : '') +
      (parts.fractionalSecond ? '.' + parts.fractionalSecond : '');
    return { day, clock, period: parts.dayPeriod, offset: parts.timeZoneName };
  });
  if (start.day !== end.day || start.offset !== end.offset) {
    return dates.map(date => format.format(date)).join(' – ');
  }
  const period = start.period === end.period ? '' : ' ' + start.period;
  return start.day + ' · ' + start.clock + period + '–' + end.clock + ' ' + end.period + ' ' + end.offset;
}

// The booked zone stays attached to this visit even if workspace hours
// change. A missing or unusable zone never falls back to the viewer's clock.
export function recordedAppointment(row) {
  const window = appointmentWindow(row);
  if (!window) return null;
  const base = { ...window, duration: visitLength(window) };
  if (typeof row.time_zone === 'string' && row.time_zone && row.time_zone !== 'UTC') {
    try {
      return { ...base, zone: row.time_zone, local: slotLabel(window, row.time_zone) };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return base;
}

// D1 timestamps are UTC. Compare the canonical instant as well as its
// shape: SQLite accepts relative dates and normalizes impossible days.
export function effectiveDate(value, now, allowDateOnly = false) {
  if (typeof value !== 'string') return false;
  let iso;
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) {
    iso = value.length === 20 ? value.slice(0, -1) + '.000Z' : value;
  } else if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) {
    iso = value.replace(' ', 'T') + '.000Z';
  } else if (allowDateOnly && /^\d{4}-\d\d-\d\d$/.test(value)) {
    iso = value + 'T00:00:00.000Z';
  } else return false;
  const instant = Date.parse(iso);
  return instant <= now && new Date(instant).toISOString() === iso;
}
