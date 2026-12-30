import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import {
  listEligibleServices,
  listPublishedFlows,
  loadFlow,
  loadEligibleService,
  loadFlowByVersion,
  type D1Like,
} from '@greenput/shared/pricing';
import type { Env } from '../env';
import { servicesRoute } from './services';

const definition = {
  slug: 'ev-charger-install',
  name: 'Fixture service',
  description: 'Synthetic test offer',
  qualification: [
    {
      question: 'Is the site accessible?',
      why: 'The business needs access.',
      qualifiesWhen: 'yes',
    },
    {
      question: 'Is a site inspection needed?',
      why: 'A visit requires review.',
      qualifiesWhen: 'no',
    },
  ],
  durationMinutes: 90,
  hourlyRateCents: 10000,
  spreadPercent: 10,
};
let sqlite: SqliteD1;
let env: Env;
let db: D1Like;

beforeEach(() => {
  sqlite = createSqliteD1({
    files: [resolve(__dirname, '../../../../schema.sql')],
    sql: [
      `INSERT INTO workspaces (id,name,slug,billing_status,stripe_customer_id,lead_fee_override_usd,timezone)
      VALUES ('one','Fixture','fixture','active','cus_fixture',7,'America/Chicago'),
        ('two','Other','other','active','cus_other',8,'America/Chicago')`,
      `INSERT INTO users (id,workspace_id,email,first_name,last_name,role,password_hash)
      VALUES ('admin','one','a@example.invalid','Fixture','Admin','admin',''),
        ('owner','one','o@example.invalid','Fixture','Owner','owner',''),
        ('other','two','b@example.invalid','Other','Owner','owner','')`,
      "UPDATE users SET email_verified_at=datetime('now')",
      `INSERT INTO consumer_data_businesses (workspace_id,tenant_id,contractor_id,source,access_limit_per_minute)
      VALUES ('one',1,1,'fixture',10),('two',2,2,'other',10)`,
      ...[0, 1, 2, 3, 4, 5, 6].map(
        (
          day,
        ) => `INSERT INTO workspace_availability(id,workspace_id,weekday,opens_at,closes_at)
      VALUES ('day-${day}','one',${day},'08:00','17:00')`,
      ),
    ],
  });
  env = { DB: sqlite.db, ENVIRONMENT: 'production' } as unknown as Env;
  db = sqlite.db as unknown as D1Like;
});
afterEach(() => sqlite.close());

const call = (
  body?: unknown,
  options: {
    id?: string;
    workspace?: string;
    origin?: string;
    role?: string;
    apiKey?: boolean;
    path?: string;
  } = {},
) => {
  const request = new Request(
    'https://api.greenput.com' + (options.path ?? '/api/services'),
    {
      method: body ? 'POST' : 'GET',
      headers: {
        origin: options.origin ?? 'https://app.greenput.com',
        'content-type': 'application/json',
        ...(options.apiKey ? { authorization: 'Bearer fixture' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );
  const workspaceId = options.workspace ?? 'one';
  return servicesRoute(
    Object.assign(request, {
      workspaceId,
      user: {
        workspaceId,
        id: options.id ?? 'admin',
        role: options.role ?? 'admin',
      },
    }),
    env,
  );
};
const stage = async (
  expectedRevision = 0,
  changes: Record<string, unknown> = {},
) => {
  const res = await call({
    action: 'stage',
    expectedRevision,
    definition: { ...definition, ...changes },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { data: { id: string } }).data.id;
};
const publish = async (id: string) => {
  expect((await call({ action: 'publish', revisionId: id })).status).toBe(200);
};

describe('workspace service releases', () => {
  it('checks the exact current release for campaign planning without writing or returning a draft', async () => {
    const decision = async (
      revisionId: string,
      eligible: boolean,
      foreign = false,
    ) => {
      const changes = () =>
        sqlite.raw.prepare('SELECT total_changes() AS n').get();
      const before = changes();
      const res = await call(
        { action: 'campaign-eligibility', revisionId },
        foreign ? { workspace: 'two', id: 'other', role: 'owner' } : {},
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await res.json()).toEqual({
        data: { revisionId, campaignPlanningEligible: eligible },
      });
      expect(changes()).toEqual(before);
    };
    const first = await stage();
    await decision(first, false);
    await publish(first);
    await decision(first, true);
    await decision(first, false, true);
    const next = await stage(1, {
      name: 'Draft changes',
      hourlyRateCents: 12000,
    });
    await decision(first, true);
    await decision(next, false);
    await publish(next);
    await decision(first, false);
    await decision(next, true);
    // Even a stale current pointer must not resurrect an older release.
    sqlite.raw.exec('SAVEPOINT stale');
    sqlite.raw
      .prepare('UPDATE pricing_fsms SET current_version_id=?,name=?')
      .run(first, definition.name);
    await decision(first, false);
    sqlite.raw.exec('ROLLBACK TO stale; RELEASE stale');
    expect((await call({ action: 'withdraw', revisionId: next })).status).toBe(
      200,
    );
    await decision(next, false);
    await decision(first, false);
  });

  it('denies campaign planning when approval, commercial readiness or a published snapshot changes', async () => {
    const revisionId = await stage();
    await publish(revisionId);
    const command = { action: 'campaign-eligibility', revisionId };
    expect((await call(command, { apiKey: true })).status).toBe(403);
    expect((await call({ ...command, workspaceId: 'two' })).status).toBe(422);
    for (const mutation of [
      "UPDATE workspaces SET billing_status='past_due'",
      "UPDATE workspaces SET timezone='Invalid/Zone'",
      'UPDATE workspace_availability SET is_open=0',
      'UPDATE workspace_service_revisions SET published_by=NULL',
      "UPDATE workspace_service_revisions SET published_by='other'",
      "UPDATE workspace_service_revisions SET published_at=datetime('now','+1 day')",
      "UPDATE pricing_fsm_versions SET status='draft'",
      "UPDATE rate_card_versions SET status='archived'",
      "UPDATE workspace_service_revisions SET definition_json=json_set(definition_json,'$.qualification[0].question','Different question')",
      "UPDATE rate_cards SET workspace_id='two'",
      "UPDATE workspace_service_revisions SET definition_json=json_set(definition_json,'$.hourlyRateCents',999)",
    ]) {
      sqlite.raw.exec('SAVEPOINT change');
      sqlite.raw.exec(mutation);
      const result = await call(command);
      expect(result.status).toBe(200);
      expect(await result.json(), mutation).toEqual({
        data: { revisionId, campaignPlanningEligible: false },
      });
      sqlite.raw.exec('ROLLBACK TO change; RELEASE change');
    }
  });

  it('keeps every managed revision and its rates out of legacy intake, including template fallback', async () => {
    sqlite.raw.exec(`
      INSERT INTO pricing_fsms (id,workspace_id,slug,vertical,name,current_version_id)
        VALUES ('template',NULL,'ev-charger-install','ev_charger','Template','v0'),
               ('other-flow',NULL,'another','ev_charger','Other','v1');
      INSERT INTO pricing_fsm_versions (id,fsm_id,version_number,graph_json,status)
        VALUES ('v0','template',1,'{}','published'),('v1','other-flow',1,'{}','published');
      INSERT INTO rate_cards (id,workspace_id,name) VALUES ('card',NULL,'Default');
      INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status)
        VALUES ('rate','card',1,'{}','published');
    `);
    const check = async () => {
      expect((await listPublishedFlows(db, 'one')).map((f) => f.slug)).toEqual([
        'another',
      ]);
      expect(await loadFlow(db, 'one', definition.slug)).toBeNull();
      expect((await loadFlow(db, 'one', 'another'))?.rateCardVersion.id).toBe(
        'rate',
      );
      expect((await loadFlow(db, 'two', definition.slug))?.version.id).toBe(
        'v0',
      );
    };
    const id = await stage();
    await check();
    await publish(id);
    const pinned = await loadEligibleService(db, 'one', definition.slug);
    if (!pinned) throw new Error('missing publication');
    expect(pinned.version.id).toBe(id);
    await check();
    expect((await call({ action: 'withdraw', revisionId: id })).status).toBe(
      200,
    );
    await check();
    expect(await loadEligibleService(db, 'one', definition.slug)).toBeNull();
    expect(
      (await loadFlowByVersion(db, id, pinned.rateCardVersion.id))?.version.id,
    ).toBe(id);
  });

  it('requires the current workspace role, an authorized origin and a human session', async () => {
    const action = { action: 'stage', expectedRevision: 0, definition };
    for (const options of [
      { id: 'other' },
      { role: 'tech' },
      { origin: 'https://other.example.invalid' },
      { origin: '' },
      { apiKey: true },
    ]) {
      expect((await call(action, options)).status).toBe(403);
    }
    sqlite.raw.exec("UPDATE users SET role='office' WHERE id='admin'");
    expect((await call(action)).status).toBe(403);
    expect(sqlite.rows('pricing_fsms')).toHaveLength(0);
  });
  it('checks the verified actor and linked workspace for both reads and writes', async () => {
    const preview = { action: 'preview', definition };
    const owner = { id: 'owner', role: 'owner' };
    expect((await call(preview, owner)).status).toBe(200);
    expect((await call(undefined, { role: 'owner' })).status).toBe(403);
    expect(
      (await call(undefined, { path: '/api/campaigns/eligible-services' }))
        .status,
    ).toBe(404);
    for (const mutation of [
      "UPDATE users SET email_verified_at=NULL WHERE id='admin'",
      "UPDATE users SET email_verified_at='2025-02-31' WHERE id='admin'",
      "UPDATE users SET email_verified_at=datetime('now','+1 day') WHERE id='admin'",
      "UPDATE consumer_data_businesses SET suspended_at=1 WHERE workspace_id='one'",
      "DELETE FROM consumer_data_businesses WHERE workspace_id='one'",
    ]) {
      sqlite.raw.exec('SAVEPOINT change');
      sqlite.raw.exec(mutation);
      expect((await call()).status).toBe(403);
      expect((await call(preview)).status).toBe(403);
      sqlite.raw.exec('ROLLBACK TO change; RELEASE change');
    }
  });

  it('rechecks authority in each write batch before recording a draft or a publication', async () => {
    const batch = sqlite.db.batch.bind(sqlite.db);
    const suspend = () => {
      sqlite.db.batch = (statements) => {
        sqlite.db.batch = batch;
        sqlite.raw.exec(
          "UPDATE consumer_data_businesses SET suspended_at=1 WHERE workspace_id='one'",
        );
        return batch(statements);
      };
    };
    suspend();
    expect(
      (await call({ action: 'stage', definition, expectedRevision: 0 })).status,
    ).toBe(409);
    for (const table of [
      'pricing_fsms',
      'pricing_fsm_versions',
      'rate_cards',
      'rate_card_versions',
      'workspace_service_revisions',
    ]) {
      expect(sqlite.rows(table)).toHaveLength(0);
    }
    sqlite.raw.exec(
      "UPDATE consumer_data_businesses SET suspended_at=NULL WHERE workspace_id='one'",
    );
    const revisionId = await stage();
    suspend();
    expect((await call({ action: 'publish', revisionId })).status).toBe(409);
    expect(sqlite.rows('workspace_service_revisions')).toMatchObject([
      { publication_id: null, published_by: null },
    ]);
    expect(sqlite.rows('pricing_fsms')).toMatchObject([
      { current_version_id: null },
    ]);
    expect(sqlite.rows('rate_card_versions')).toMatchObject([
      { status: 'draft' },
    ]);
  });

  it('publishes only on an exact schedule fit, keeps provenance and supports withdrawal on hold', async () => {
    const id = await stage();
    const owner = { id: 'owner', role: 'owner' };
    const action = { action: 'publish', revisionId: id };
    sqlite.raw.exec(
      "UPDATE workspaces SET travel_buffer_minutes=30; UPDATE workspace_availability SET opens_at='09:10',closes_at='11:29'",
    );
    expect((await call(action, owner)).status).toBe(409);
    sqlite.raw.exec("UPDATE workspace_availability SET closes_at='11:30'");
    expect((await call(action, owner)).status).toBe(200);
    expect(sqlite.rows('workspace_service_revisions')).toMatchObject([
      {
        id,
        created_by: 'admin',
        published_by: 'owner',
        publication_id: expect.any(String),
        withdrawn_at: null,
      },
    ]);
    expect(await listEligibleServices(db, 'one')).toMatchObject([
      { current_version_id: id },
    ]);
    sqlite.raw.exec("UPDATE workspace_availability SET opens_at='09:31'");
    expect(await listEligibleServices(db, 'one')).toEqual([]);
    const stop = { action: 'withdraw', revisionId: id };
    expect((await call(stop)).status).toBe(200);
    expect((await call(stop)).status).toBe(409);
    sqlite.raw.exec("UPDATE workspace_availability SET opens_at='09:10'");
    expect(await listEligibleServices(db, 'one')).toEqual([]);
    expect(sqlite.rows('workspace_service_revisions')).toMatchObject([
      {
        id,
        published_by: 'owner',
        withdrawn_by: 'admin',
        withdrawn_at: expect.any(String),
      },
    ]);
  });

  it('previews qualification and pricing without writing leads, sessions, or fees', async () => {
    expect(
      await (await call({ action: 'preview', definition })).json(),
    ).toMatchObject({
      data: {
        low: 142.5,
        high: 157.5,
        vertical: 'ev_charger',
        appointmentMinutes: 90,
      },
    });
    for (const changes of [
      { slug: 'unmapped-service' },
      { hourlyRateCents: 0 },
      { qualification: [] },
      { durationMinutes: 13 },
      { graph: { entry: 'arbitrary' } },
      { name: '<script>' },
      { leadFeeOverrideUsd: 1 },
    ]) {
      expect(
        (
          await call({
            action: 'stage',
            expectedRevision: 0,
            definition: { ...definition, ...changes },
          })
        ).status,
      ).toBe(422);
    }
    for (const table of [
      'pricing_fsms',
      'pricing_quote_sessions',
      'leads',
      'lead_meter_events',
    ])
      expect(sqlite.rows(table)).toHaveLength(0);
  });
  it('prevents foreign publication, stale edits and stale approval without leaking draft names', async () => {
    const first = await stage();
    expect(await loadEligibleService(db, 'one', definition.slug)).toBeNull();
    expect(
      (
        await call(
          { action: 'publish', revisionId: first },
          { id: 'other', workspace: 'two', role: 'owner' },
        )
      ).status,
    ).toBe(404);
    expect(
      (await call({ action: 'stage', definition, expectedRevision: 0 })).status,
    ).toBe(409);
    const second = await stage(1, { name: 'Changed' });
    expect((await call({ action: 'publish', revisionId: first })).status).toBe(
      409,
    );
    expect(await listEligibleServices(db, 'one')).toEqual([]);
    await publish(second);
    expect((await call({ action: 'publish', revisionId: second })).status).toBe(
      409,
    );
    await stage(2, {
      name: 'Invisible draft',
      hourlyRateCents: 20000,
      durationMinutes: 120,
    });
    expect(await listEligibleServices(db, 'one')).toMatchObject([
      { name: 'Changed', revision: 2 },
    ]);
    expect(await listEligibleServices(db, 'two')).toEqual([]);
    expect(await (await call()).json()).toMatchObject({
      data: {
        latest: [
          {
            revision: 3,
            publishedRevisionId: second,
            publishedRevision: 2,
            publishedName: 'Changed',
            publishedHourlyRateCents: 10000,
            publishedDurationMinutes: 90,
            definition: { hourlyRateCents: 20000, durationMinutes: 120 },
          },
        ],
        eligible: [{ id: second, revision: 2 }],
      },
    });
    expect(
      (await call({ action: 'withdraw', revisionId: second })).status,
    ).toBe(200);
    expect(await loadEligibleService(db, 'one', definition.slug)).toBeNull();
    expect(await (await call()).json()).toMatchObject({
      data: {
        latest: [
          {
            revision: 3,
            publishedRevisionId: null,
            publishedName: null,
            publishedHourlyRateCents: null,
            publishedDurationMinutes: null,
            publishedRevision: null,
          },
        ],
      },
    });
    expect(await listEligibleServices(db, 'one')).toEqual([]);
  });
  it('blocks missing commercial settings and rejects modified snapshots at publication', async () => {
    const id = await stage();
    const action = { action: 'publish', revisionId: id };
    for (const statement of [
      'lead_fee_override_usd=NULL',
      "billing_status='past_due'",
      'stripe_customer_id=NULL',
      "timezone='Invalid/Zone'",
    ]) {
      sqlite.raw.exec(`UPDATE workspaces SET ${statement} WHERE id='one'`);
      expect((await call(action)).status).toBe(409);
      sqlite.raw.exec(
        "UPDATE workspaces SET lead_fee_override_usd=7, billing_status='active', stripe_customer_id='cus_fixture',timezone='America/Chicago' WHERE id='one'",
      );
    }
    for (const status of ['failed', 'processing']) {
      sqlite.raw.exec('SAVEPOINT hold');
      sqlite.raw
        .prepare(
          "INSERT INTO workspace_usage_ledger (id,workspace_id,kind,amount_micro_usd,balance_after_micro_usd,payment_status) VALUES ('example','one','topup',1,1,?)",
        )
        .run(status);
      expect((await call(action)).status).toBe(409);
      sqlite.raw.exec('ROLLBACK TO hold; RELEASE hold');
    }
    sqlite.raw.exec("UPDATE workspace_availability SET closes_at='08:45'");
    expect((await call(action)).status).toBe(409);
    sqlite.raw.exec(
      "UPDATE workspace_availability SET closes_at='17:00',is_open=0",
    );
    expect((await call(action)).status).toBe(409);
    sqlite.raw.exec(
      "UPDATE workspace_availability SET is_open=1; UPDATE rate_card_versions SET rates_json='{}'",
    );
    expect((await call(action)).status).toBe(409);
    expect(sqlite.rows('pricing_fsm_versions')).toMatchObject([
      { status: 'draft' },
    ]);
    expect(sqlite.rows('pricing_fsms')).toMatchObject([
      { current_version_id: null },
    ]);
  });
  it.each([
    { durationMinutes: 90, total: 15000 },
    { durationMinutes: 75, total: 12500 },
  ])(
    'prices $durationMinutes minutes with a 90-minute appointment before publication',
    async ({ durationMinutes, total }) => {
      const preview = await call({
        action: 'preview',
        definition: { ...definition, durationMinutes },
      });
      expect(await preview.json()).toMatchObject({
        data: {
          appointmentMinutes: 90,
          low: (total * 0.95) / 100,
          high: (total * 1.05) / 100,
        },
      });
      const id = await stage(0, { durationMinutes });
      await publish(id);
      const release = await loadEligibleService(db, 'one', definition.slug);
      expect(release?.version.id).toBe(id);
      expect(release?.rateCard).toMatchObject({ labour: { hourly: 100 } });
    },
  );
  it('pins rates per service and per session, even across republishing', async () => {
    const initial = await stage();
    await publish(initial);
    const old = await loadEligibleService(db, 'one', definition.slug);
    if (!old) throw new Error('missing release');
    await publish(await stage(0, { slug: 'plumbing', hourlyRateCents: 8100 }));
    expect(
      (await loadEligibleService(db, 'one', definition.slug))?.rateCardVersion
        .id,
    ).toBe(old.rateCardVersion.id);
    await publish(await stage(1, { hourlyRateCents: 17500 }));
    expect(
      (await loadEligibleService(db, 'one', definition.slug))?.rateCard,
    ).toMatchObject({ labour: { hourly: 175 } });
    expect(
      (await loadFlowByVersion(db, initial, old.rateCardVersion.id))?.rateCard,
    ).toMatchObject({ labour: { hourly: 100 } });
    sqlite.raw.exec(
      "UPDATE workspaces SET billing_status='past_due' WHERE id='one'",
    );
    expect(await listEligibleServices(db, 'one')).toEqual([]);
    expect(await loadEligibleService(db, 'one', definition.slug)).toBeNull();
  });
});
