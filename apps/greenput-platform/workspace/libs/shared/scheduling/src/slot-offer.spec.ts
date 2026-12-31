import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { createSqliteD1 } from '@greenput/shared/testing';
import { availableSlots } from './slot-offer.ts';

it('uses each workspace’s hours, exceptions and travel time without committing a slot', async () => {
  const sqlite = createSqliteD1({
    files: [resolve(import.meta.dirname, '../../../../schema.sql')],
    sql: [
      `INSERT INTO workspaces(id,name,timezone,booking_lead_hours,booking_horizon_days,travel_buffer_minutes)
       VALUES ('a','North','UTC',0,2,30), ('b','South','UTC',0,2,30)`,
      `INSERT INTO workspace_availability(id, workspace_id, weekday, opens_at, closes_at)
       VALUES ('a','a',1,'08:00','15:00'),('b','b',1,'11:00','18:00')`,
      `INSERT INTO workspace_availability_exceptions(id, workspace_id, date, opens_at, closes_at)
       VALUES ('ex','b','2026-12-28','12:00','18:30')`,
    ],
  });
  try {
    const now = new Date('2026-12-28T00:00:00Z');
    const first = await availableSlots(sqlite.db, 'a', 360, now);
    const second = await availableSlots(sqlite.db, 'b', 360, now);
    expect(first?.slots.map((s) => s.startUtc)).toEqual([
      '2026-12-28T08:00:00.000Z',
      '2026-12-28T08:30:00.000Z',
    ]);
    expect(second?.slots.map((s) => s.startUtc)).toEqual([
      '2026-12-28T12:00:00.000Z',
    ]);
    expect(await availableSlots(sqlite.db, 'missing', 360, now)).toBeNull();
    expect(sqlite.rows('job_slots')).toHaveLength(0);
  } finally {
    sqlite.close();
  }
});
