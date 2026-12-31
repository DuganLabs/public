import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import {
  createSession,
  loadFlow,
  loadFlowByVersion,
  type D1Like,
} from '@greenput/shared/pricing';
import {
  loadFlattenedSeed,
  readFixture,
} from '../../../../libs/shared/pricing/src/seed-loader';
import { intakeRouter } from './intake';

const root = resolve(__dirname, '../../../..');
const seeds = resolve(root, 'seeds/pricing');
const { machines, rateCard } = loadFlattenedSeed(seeds);
const { answers } = readFixture(resolve(seeds, 'fixtures/01-ev-typical.json'));
const ev = machines.find((item) => item.slug === 'ev-charger-install');
if (!ev) throw Error('Missing EV fixture');
const approvedPanel = (answers['panel_photo'] as { fields: unknown }).fields;
const terms = {
  action: 'subscribe',
  fsmVersionId: 'ev-1',
  serviceZips: ['78704'],
  qualifiedUntil: '2099-12-31T00:00:00Z',
  confirmQualificationAndRates: true,
};
let sqlite: SqliteD1;
let db: D1Like;

function request(workspaceId: string, body?: unknown, actor = workspaceId) {
  const req = Object.assign(
    new Request('https://api.greenput.com/api/intake/vertical', {
      method: body ? 'POST' : 'GET',
      headers: {
        origin: 'https://app.greenput.com',
        'content-type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    { workspaceId, user: { workspaceId, id: actor, role: 'owner' } },
  );
  return intakeRouter.fetch(req, {
    DB: sqlite.db,
    ENVIRONMENT: 'production',
  }) as Promise<Response>;
}

async function read(workspace: string, body?: unknown) {
  const response = await request(workspace, body);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  return (await response.json()).data;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T00:00:00Z'));
  sqlite = createSqliteD1({
    files: [resolve(root, 'schema.sql')],
    sql: [
      `INSERT INTO workspaces(id,name,slug,timezone,booking_lead_hours,booking_horizon_days,travel_buffer_minutes)
         VALUES ('amber','Amber Fixture','amber','UTC',0,2,30), ('reed','Reed Fixture','reed','UTC',0,2,30)`,
      `INSERT INTO users(id,workspace_id,email,first_name,last_name,role,password_hash,email_verified_at)
         VALUES ('amber','amber','amber@example.com','A','Fixture','owner','',datetime('now')),
           ('reed','reed','reed@example.com','R','Fixture','owner','',datetime('now'))`,
      `INSERT INTO consumer_data_businesses(workspace_id,tenant_id,contractor_id,source,access_limit_per_minute)
         VALUES ('amber',1,1,'test',10), ('reed',2,2,'test',10)`,
      `INSERT INTO workspace_availability(id,workspace_id,weekday,opens_at,closes_at)
         VALUES ('amber','amber',1,'08:00','18:00'),('reed','reed',1,'11:00','18:00')`,
      `INSERT INTO pricing_fsms(id,slug,vertical,name,current_version_id)
         VALUES ('ev','ev-charger-install','ev_charger','EV install','ev-1')`,
      `INSERT INTO rate_cards(id,workspace_id,name)
         VALUES ('amber','amber','Amber rates'),('reed','reed','Reed rates')`,
    ],
  });
  db = sqlite.db as unknown as D1Like;
  sqlite.raw
    .prepare(
      "INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status) VALUES ('ev-1','ev',1,?,'published')",
    )
    .run(JSON.stringify(ev));
  for (const workspace of ['amber', 'reed']) {
    const card = structuredClone({ ...rateCard, tuning_state: 'tuned' });
    if (workspace === 'reed') {
      card.labor = { ...(rateCard.labor as object), electrician_hourly: 170 };
      card.materials.catalog['breaker.2p_40a'].cost = 52;
    }
    sqlite.raw
      .prepare(
        "INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status) VALUES (?,?,1,?,'published')",
      )
      .run('vertical:' + workspace, workspace, JSON.stringify(card));
  }
});
afterEach(() => {
  vi.useRealTimers();
  sqlite.close();
});

async function prepare(workspace: string) {
  const rateCardVersionId = 'vertical:' + workspace;
  const registration = await read(workspace, { ...terms, rateCardVersionId });
  const flow = await loadFlowByVersion(db, 'ev-1', rateCardVersionId);
  if (!flow) throw Error('missing fixture');
  const sessionId = 'quote-' + workspace;
  await createSession(db, { id: sessionId, workspaceId: workspace, flow });
  const facts = { ...answers };
  for (const key of [
    'first_name',
    'last_name',
    'email',
    'phone',
    'preferred_contact',
    'panel_photo',
  ])
    delete facts[key];
  sqlite.raw
    .prepare('UPDATE pricing_quote_sessions SET answers=? WHERE id=?')
    .run(JSON.stringify(facts), sessionId);
  sqlite.raw
    .prepare(
      "INSERT INTO files(id,workspace_id,entity_type,entity_id,filename,content_type,size,r2_key,uploaded_by) VALUES (?,?,'quote',?,'photo.jpg','image/jpeg',1,?,?)",
    )
    .run(workspace, workspace, sessionId, workspace, workspace);
  sqlite.raw
    .prepare(
      "INSERT INTO pricing_photo_reviews(id,session_id,workspace_id,answer_key,file_id,method,status,fields_json,reviewed_by,reviewed_at) VALUES (?,?,?,'panel_photo',?,'contractor_review','reviewed',?,?,datetime('now'))",
    )
    .run(
      workspace,
      sessionId,
      workspace,
      workspace,
      JSON.stringify(approvedPanel),
      workspace,
    );
  return {
    action: 'review-session',
    subscriptionId: registration.id,
    sessionId,
  };
}

describe('operator vertical intake', () => {
  it('saves an immutable, scoped rate card without enrollment or legacy repricing', async () => {
    sqlite.raw.exec(
      "INSERT INTO rate_cards(id,workspace_id,name) VALUES ('default',NULL,'Template')",
    );
    sqlite.raw
      .prepare(
        "INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status) VALUES ('base','default',1,?,'published')",
      )
      .run(JSON.stringify(rateCard));
    const rates = {
      action: 'rates',
      templateId: 'base',
      expectedVersion: 0,
      hourlyCents: 15200,
      minimumCents: 21000,
      tripCents: 6500,
      tripPolicy: 'diagnostic_only',
      markupPercent: 15,
      materialCents: { 'breaker.2p_40a': 5500 },
      confirmTemplateAndOverrides: true,
    };
    const saved = await read('amber', rates);
    const current = await read('amber');
    expect(current.currentRates.id).toBe(saved.id);
    expect(
      current.currentRates.rates.materials.catalog['breaker.2p_40a'].cost,
    ).toBe(55);
    expect(current.currentRates.rates.labor.electrician_hourly).toBe(152);
    expect(current.subscriptions).toEqual([]);
    expect((await read('reed')).currentRates).toBeNull();
    expect((await request('amber', rates)).status).toBe(409);
    expect(
      (await request('amber', { ...rates, materialCents: { unregistered: 1 } }))
        .status,
    ).toBe(400);
    expect((await loadFlow(db, 'amber', ev.slug))?.rateCardVersion.id).toBe(
      'base',
    );
    const subscription = await read('amber', {
      ...terms,
      rateCardVersionId: saved.id,
    });
    await read('amber', { ...rates, expectedVersion: 1, hourlyCents: 17000 });
    expect((await read('amber')).subscriptions[0]).toMatchObject({
      id: subscription.id,
      rateCardVersionId: saved.id,
    });
  });
  it('prices the same qualification trace against independent rates and capacity, without effects', async () => {
    const catalog = await read('amber');
    expect(catalog.vertical).toBe('residential-electrical');
    expect(catalog.services[0].subflows).toContain('panel_check');
    expect(catalog.subscriptions).toHaveLength(0);
    expect(await loadFlow(db, 'amber', ev.slug)).toBeNull();
    const amber = await prepare('amber');
    const reed = await prepare('reed');
    const a = await read('amber', amber);
    const b = await read('reed', reed);
    expect(a.fsmVersionId).toEqual(b.fsmVersionId);
    expect(a.rateCardVersionId).not.toEqual(b.rateCardVersionId);
    expect(a.result).toMatchObject({
      status: 'quote',
      low: 1000,
      high: 1275,
      durationMinutes: 360,
    });
    expect(b.result.path).toEqual(a.result.path);
    expect(b.result.low).toBeGreaterThan(a.result.low);
    expect(a.offer.slots[0].startUtc).toBe('2026-12-28T08:00:00.000Z');
    expect(b.offer.slots[0].startUtc).toBe('2026-12-28T11:00:00.000Z');
    expect(a.committed).toBe(false);
    sqlite.raw
      .exec(`INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status)
      SELECT 'ev-2',fsm_id,2,graph_json,'published' FROM pricing_fsm_versions WHERE id='ev-1';
      UPDATE pricing_fsms SET current_version_id='ev-2';
      INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status)
      SELECT 'vertical:new',rate_card_id,2,rates_json,'published' FROM rate_card_versions WHERE id='vertical:amber'`);
    expect(await read('amber', amber)).toEqual(a);
    expect(
      (
        await request('amber', {
          ...terms,
          rateCardVersionId: 'vertical:new',
          fsmVersionId: 'ev-2',
        })
      ).status,
    ).toBe(409);
    expect(await loadFlow(db, 'amber', ev.slug)).toBeNull();
    for (const table of [
      'jobs',
      'job_slots',
      'leads',
      'consumer_service_requests',
      'consumer_service_bookings',
      'consent_records',
    ])
      expect(sqlite.rows(table)).toHaveLength(0);
    expect(sqlite.rows('pricing_fsms')).toHaveLength(1);
    expect(sqlite.rows('vertical_service_subscriptions')).toHaveLength(2);
  });
  it('rejects stale, unapproved or foreign data and stops on withdrawal', async () => {
    expect((await request('amber', undefined, 'reed')).status).toBe(403);
    expect(
      (await request('amber', { ...terms, rateCardVersionId: 'vertical:reed' }))
        .status,
    ).toBe(409);
    expect(
      (
        await request('amber', {
          ...terms,
          rateCardVersionId: 'vertical:amber',
          confirmQualificationAndRates: false,
        })
      ).status,
    ).toBe(400);
    const amber = await prepare('amber');
    expect((await request('reed', amber)).status).toBe(404);
    const first = await read('amber', {
      action: 'qualify',
      subscriptionId: amber.subscriptionId,
      answers: { charger_location: 'attached_garage_inside' },
    });
    expect(first.result.screen.answer.key).toBe('charge_speed');
    expect(first.offer).toBeNull();
    sqlite.raw.exec("UPDATE pricing_photo_reviews SET status='unreviewed'");
    expect((await read('amber', amber)).result).toEqual({
      status: 'review',
      reason: 'panel_review_required',
    });
    const withdrawal = {
      action: 'withdraw',
      subscriptionId: amber.subscriptionId,
    };
    expect((await request('reed', withdrawal)).status).toBe(404);
    expect((await read('amber', withdrawal)).status).toBe('withdrawn');
    expect((await request('amber', amber)).status).toBe(404);
    expect(sqlite.rows('pricing_quote_sessions')).toHaveLength(1);
  });
});
