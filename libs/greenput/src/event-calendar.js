// Calendar policy belongs to the reviewed registry. Explicitly exclude
// numeric offsets and ambiguous abbreviations that Intl may also accept.
export function validEventZone(value) {
  if (value === 'UTC') return true;
  if (typeof value !== 'string' || value.length > 64 || !/^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

// Keep the precision of the source, including historical partial dates.
export function validDate(value, exactDay) {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}(-\d\d(-\d\d)?)?$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month === undefined) return !exactDay;
  if (month < 1 || month > 12) return false;
  if (day === undefined) return !exactDay;
  if (globalThis.Temporal?.PlainDate) {
    try { Temporal.PlainDate.from(value); return true; } catch { return false; }
  }
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day > 0 && day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

// Adjacent local events usually share a zone. Retain at most one formatter,
// never a submitted time, an offset or an article between requests.
let lastZone;
function checkedZone(timeZone) {
  if (lastZone && lastZone.name === timeZone) return lastZone;
  if (!validEventZone(timeZone)) return null;
  lastZone = { name: timeZone };
  return lastZone;
}

// Older Worker runtimes have Intl but no Temporal. Probe both sides of a
// clock change and round-trip each possible offset. A skipped minute has
// no matching instant, a repeated minute has two. Never use the host zone.
function fallbackInstant(date, time, zone) {
  const formatter = zone.formatter ??= new Intl.DateTimeFormat('en', {
    timeZone: zone.name, calendar: 'iso8601', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const number = (year, month, day, hour, minute, second = 0) => {
    const value = new Date(0);
    value.setUTCFullYear(year, month - 1, day);
    return value.setUTCHours(hour, minute, second, 0);
  };
  const local = instant => {
    const { year, month, day, hour, minute, second } = Object.fromEntries(
      formatter.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
    return number(year, month, day, hour, minute, second);
  };
  const wall = number(...date.split('-').map(Number), ...time.split(':').map(Number));
  const offsets = new Set([wall - 86400000, wall, wall + 86400000].map(t => local(t) - t));
  const matches = [...offsets].map(offset => wall - offset).filter(t => local(t) === wall);
  return matches.length === 1 ? matches[0] : null;
}

function instant(day, time, zone) {
  try {
    if (!globalThis.Temporal?.ZonedDateTime) return fallbackInstant(day, time, zone);
    return Temporal.ZonedDateTime.from(day + 'T' + time + '[' + zone.name + ']',
      { disambiguation: 'reject', overflow: 'reject' }).epochMilliseconds;
  } catch { return null; }
}

export const timingFields = Object.freeze(['endDate', 'startTime', 'endTime', 'timeZone']);

export function timingIssue(fields) {
  const { collection, subjectDate, endDate, startTime, endTime, timeZone } = fields;
  if (collection === 'event' && !validDate(subjectDate, true))
    return { field: 'subjectDate', message: 'Enter the full date when the event starts.' };
  const first = timingFields.find(name => fields[name] !== undefined && fields[name] !== '');
  if (!first) return null;
  if (collection !== 'event') return { field: first, message: 'Clear the event dates, times and time zone for this collection.' };
  const malformed = timingFields.find(name => fields[name] !== undefined && typeof fields[name] !== 'string');
  if (malformed) return { field: malformed, message: 'Check the event dates, times and time zone.' };
  if (endDate && (!validDate(endDate, true) || endDate < subjectDate))
    return { field: 'endDate', message: 'Choose an end date on or after the event date.' };
  if (!startTime && !endTime && !timeZone) return null;
  if (!clock.test(startTime)) return { field: 'startTime', message: 'Enter the start time. Use hours and minutes for both times.' };
  if (endTime && !clock.test(endTime)) return { field: 'endTime', message: 'Enter the end time in hours and minutes.' };
  const zone = checkedZone(timeZone);
  if (!zone) return { field: 'timeZone', message: 'Enter the organizer’s IANA time zone or UTC, or leave both times and the zone blank.' };
  const start = instant(subjectDate, startTime, zone);
  const end = endTime ? instant(endDate || subjectDate, endTime, zone) : undefined;
  if (start === null || end === null)
    return { field: start === null ? 'startTime' : 'endTime',
      message: 'A clock change skips or repeats this time. Check the source or publish just the dates.' };
  if (endTime && end <= start) return { field: 'endTime',
    message: 'The end must follow the start. For an overnight event, include the later end date.' };
  return null;
}

export function timingError(fields) {
  return timingIssue(fields)?.message ?? null;
}

export function eventDay(timeZone, now) {
  if (globalThis.Temporal?.Instant) return Temporal.Instant.fromEpochMilliseconds(Number(now))
    .toZonedDateTimeISO(timeZone).toPlainDate().toString();
  if (timeZone === 'UTC') return new Date(now).toISOString().slice(0, 10);
  const calendar = new Intl.DateTimeFormat('en', {
    timeZone, calendar: 'iso8601', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const parts = Object.fromEntries(calendar.formatToParts(now).map(({ type, value }) => [type, value]));
  return parts.year.padStart(4, '0') + '-' + parts.month + '-' + parts.day;
}
