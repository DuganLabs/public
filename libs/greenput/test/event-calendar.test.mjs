import test from 'node:test';
import assert from 'node:assert/strict';
import { eventDay, timingError, timingFields, timingIssue, validDate, validEventZone } from '../src/event-calendar.js';

const event = {
  collection: 'event', subjectDate: '2024-11-02', startTime: '21:15',
  endTime: '03:00', endDate: '2024-11-03', timeZone: 'America/New_York',
};

test('calendar dates preserve the source precision and reject invalid leap days', () => {
  for (const value of ['2024', '2024-02', '2024-02-29', '2000-02-29', '0001-01-01']) {
    assert.equal(validDate(value), true, value);
  }
  for (const value of ['0000', '2023-02-29', '1900-02-29', '2024-02-30', '2024-13',
    '2024-00-01', '2024-04-00', '2024-4-1', '', null, 2024]) {
    assert.equal(validDate(value), false, String(value));
  }
  assert.equal(validDate('2024', true), false);
  assert.equal(validDate('2024-02', true), false);
  assert.equal(validDate('2024-02-29', true), true);
});

test('only reviewed IANA names and explicit UTC are valid organizer zones', () => {
  for (const zone of ['UTC', 'America/New_York', 'Asia/Kathmandu', 'Australia/Lord_Howe']) {
    assert.equal(validEventZone(zone), true, zone);
  }
  for (const zone of ['EST', '+05:30', 'Europe/Unknown', 'GMT', '', null, undefined,
    'America/' + 'x'.repeat(70)]) {
    assert.equal(validEventZone(zone), false, String(zone));
  }
  assert.deepEqual(timingFields, ['endDate', 'startTime', 'endTime', 'timeZone']);
});

for (const engine of ['native', 'Intl fallback']) {
  test('source-precise event validation: ' + engine, t => {
    if (engine === 'native' && !globalThis.Temporal?.ZonedDateTime) {
      return t.skip('Temporal unavailable in this runtime');
    }
    if (engine === 'Intl fallback' && globalThis.Temporal) {
      t.mock.property(globalThis, 'Temporal', undefined);
    }
    const check = (change, field) => {
      const fields = { ...event, ...change };
      const original = structuredClone(fields);
      const issue = timingIssue(fields);
      assert.equal(issue?.field, field, JSON.stringify(change));
      assert.equal(timingError(fields), issue?.message ?? null);
      assert.deepEqual(fields, original);
    };
    check({}, undefined);
    check({ endDate: '' }, 'endTime');
    check({ startTime: '' }, 'startTime');
    check({ startTime: '9:20' }, 'startTime');
    check({ endTime: '24:00' }, 'endTime');
    check({ endTime: '09:60' }, 'endTime');
    check({ endTime: '01:30' }, 'endTime');
    check({ timeZone: 'EST' }, 'timeZone');
    check({ timeZone: '+05:30' }, 'timeZone');
    check({ timeZone: 'Europe/Unknown' }, 'timeZone');
    check({ timeZone: 'UTC', endDate: '', endTime: '22:00' }, undefined);
    check({ timeZone: 'Asia/Kathmandu' }, undefined);
    check({ endTime: null }, 'endTime');
    check({ endDate: '2024-11-01' }, 'endDate');
    check({ endDate: '2025-02-29' }, 'endDate');
    check({ endDate: '2025-01' }, 'endDate');
    check({ collection: 'business', subjectDate: '' }, 'endDate');

    // Date-only records have a source date but no invented organizer time.
    const dateOnly = { collection: 'event', subjectDate: '2024-11-02', endDate: '2024-11-05' };
    assert.equal(timingIssue(dateOnly), null);
    assert.equal(timingIssue({ ...dateOnly, subjectDate: '2024-11' })?.field, 'subjectDate');

    const spring = { collection: 'event', subjectDate: '2024-03-10', timeZone: event.timeZone };
    assert.equal(timingIssue({ ...spring, startTime: '02:30' })?.field, 'startTime');
    assert.equal(timingIssue({ ...spring, startTime: '01:59', endTime: '03:00' }), null);
    assert.equal(timingIssue({
      collection: 'event', subjectDate: '2024-04-07', startTime: '01:45', timeZone: 'Australia/Lord_Howe',
    })?.field, 'startTime');

    // Reviewed event calendar days do not borrow the machine's time zone.
    const before = Date.parse('2024-11-04T04:59:59.999Z');
    const after = before + 1;
    assert.equal(eventDay('America/New_York', before), '2024-11-03');
    assert.equal(eventDay('America/New_York', after), '2024-11-04');
    assert.equal(eventDay('UTC', before), '2024-11-04');
    assert.equal(eventDay('Asia/Kathmandu', Date.parse('2024-11-03T18:15:00.000Z')), '2024-11-04');
  });
}
