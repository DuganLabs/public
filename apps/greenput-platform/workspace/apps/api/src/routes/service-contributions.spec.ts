import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import { loadFlattenedSeed } from '../../../../libs/shared/pricing/src/seed-loader';
import { clearRateLimitStore } from '../middleware/rate-limit';
import worker from '../index';

const root = resolve(__dirname, '../../../..');
const { machines, rateCard } = loadFlattenedSeed(
  resolve(root, 'seeds/pricing'),
);
const ev = machines.find((m) => m.slug === 'ev-charger-install');
if (!ev) throw Error('Missing EV fixture');
const questions = [
  {
    ask: 'Is there a detached garage?',
    why: 'Confirm the route.',
    yes: 2,
    no: 'continue',
    fallback: 'review',
  },
  {
    ask: 'Does the route need trenching?',
    why: 'Check the surface.',
    yes: 'review',
    no: 'continue',
    fallback: 'review',
  },
];
const draft = {
  action: 'submit',
  proposal: {
    slug: ev.slug,
    name: ev.name,
    kind: 'branch',
    baseVersionId: 'base',
    questions,
  },
  expectedRevision: 0,
};
const provider = '/api/services/contributions';
const library = '/api/admin/service-contributions';
const kv = new Map<string, string>();
let sqlite: SqliteD1;
function call(
  path: string,
  body?: unknown,
  workspace = path === library ? 'reviewer' : 'reed',
  publisher = 'editor',
) {
  return worker.fetch(
    new Request('https://api.greenput.com' + path, {
      headers: {
        cookie:
          'gp_session=' +
          workspace +
          (workspace === 'reviewer' ? '; gp_admin_session=admin' : ''),
        'content-type': 'application/json',
        origin: 'https://app.greenput.com',
      },
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    }),
    {
      DB: sqlite.db,
      ENVIRONMENT: 'production',
      SERVICE_LIBRARY_ADMIN_ID: publisher,
      SESSIONS: {
        get: async (k: string) => kv.get(k) ?? null,
        put: async (k: string, v: string) => kv.set(k, v),
      },
    } as never,
    { waitUntil: vi.fn() } as unknown as ExecutionContext,
  );
}
async function run(path: string, body?: unknown, workspace?: string) {
  const res = await call(path, body, workspace);
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toContain('no-store');
  return (await res.json()).data;
}
beforeEach(() => {
  clearRateLimitStore();
  sqlite = createSqliteD1({ files: [resolve(root, 'schema.sql')] });
  sqlite.raw.exec(`
    INSERT INTO admin_users(id,email) VALUES('editor','editor@example.com');
    INSERT INTO workspaces(id,name,billing_status) VALUES ('reed','Reed','active'),('fern','Fern','active'),('reviewer','Review','active');
    INSERT INTO users(id,workspace_id,email,first_name,last_name,role,password_hash,email_verified_at)
    VALUES('reed','reed','reed@example.com','Test','Member','owner','',datetime('now')),
          ('fern','fern','fern@example.com','Test','Member','admin','',datetime('now'));
    INSERT INTO consumer_data_businesses(workspace_id,tenant_id,contractor_id,source,access_limit_per_minute)
    VALUES('reed',1,1,'reed',10),('fern',2,2,'fern',10);
    INSERT INTO pricing_fsms(id,slug,name,vertical,current_version_id) VALUES ('ev','ev-charger-install','EV','ev_charger','base');
    INSERT INTO rate_cards(id,name) VALUES ('default','Default');`);
  sqlite.raw
    .prepare(
      "INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status) VALUES('base','ev',1,?,'published')",
    )
    .run(JSON.stringify(ev));
  sqlite.raw
    .prepare(
      "INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status) VALUES('default','default',1,?,'published')",
    )
    .run(JSON.stringify(rateCard));
  for (const id of ['reed', 'fern', 'reviewer'])
    kv.set(
      'session:' + id,
      JSON.stringify({
        id,
        role: id === 'fern' ? 'admin' : 'owner',
        workspaceId: id,
        createdAt: Date.now(),
        expiresAt: Date.now() + 3600000,
      }),
    );
  kv.set(
    'admin_session:admin',
    JSON.stringify({
      isAdmin: true,
      adminId: 'editor',
      portal: {
        binding: createHash('sha256')
          .update('gp_session=reviewer')
          .digest('base64url'),
        expiresAt: Date.now() + 600000,
      },
    }),
  );
});
afterEach(() => {
  kv.clear();
  sqlite.close();
});
const publish = (id: string) => ({
  action: 'publish',
  id,
  confirmSharedRelease: true,
});
describe('service contributions through the Worker', () => {
  it('simulates all branches, requires explicit review and rolls back only the subscription catalog', async () => {
    const preview = await run(provider, { ...draft, action: 'preview' });
    expect(preview.fixtures).toHaveLength(5);
    expect((await run(library)).submissions).toEqual([]);
    const { id } = await run(provider, draft);
    expect((await run(provider, undefined, 'fern')).submissions).toEqual([]);
    expect((await call(provider, draft)).status).toBe(409);
    expect((await call(library, publish(id), 'fern')).status).toBe(401);
    expect((await call(library, publish(id), 'reviewer', 'other')).status).toBe(
      403,
    );
    expect((await call(library, { action: 'approve', id })).status).toBe(409);
    expect((await run(library, { action: 'simulate', id })).fixtures).toEqual(
      preview.fixtures,
    );
    expect((await call(library, publish(id))).status).toBe(409);
    await run(library, { action: 'approve', id });
    expect((await call(library, { action: 'publish', id })).status).toBe(400);
    const { releaseId, versionId } = await run(library, publish(id));
    expect((await run('/api/intake/vertical')).services[0].fsmVersionId).toBe(
      versionId,
    );
    expect((await run(provider)).submissions[0]).toMatchObject({
      status: 'published',
      version: 2,
      canRollback: false,
    });
    expect(
      sqlite.raw.prepare('SELECT current_version_id FROM pricing_fsms').get(),
    ).toMatchObject({ current_version_id: 'base' });
    const undo = { ...publish(id), action: 'rollback', releaseId };
    await run(library, undo);
    expect((await call(library, undo)).status).toBe(409);
    expect((await run('/api/intake/vertical')).services[0].fsmVersionId).toBe(
      'base',
    );
    expect((await run(provider)).submissions[0].status).toBe('rolled-back');
    expect(
      sqlite.raw
        .prepare('SELECT status FROM pricing_fsm_versions WHERE id=?')
        .get(versionId),
    ).toMatchObject({ status: 'published' });
  });
  it('creates a distinct catalog entry, supersedes old drafts and withdraws a first release', async () => {
    const request = {
      ...draft,
      proposal: {
        ...draft.proposal,
        kind: 'service',
        slug: 'garage-charger',
        name: 'Garage charger',
      },
    };
    const old = await run(provider, request);
    const { id } = await run(provider, { ...request, expectedRevision: 1 });
    expect(
      (await call(library, { id: old.id, action: 'simulate' })).status,
    ).toBe(409);
    await run(library, { id, action: 'simulate' });
    await run(library, { id, action: 'approve' });
    const { releaseId } = await run(library, publish(id));
    expect((await run(provider)).services).toHaveLength(2);
    await run(library, { ...publish(id), action: 'rollback', releaseId });
    expect((await run(provider)).services).toHaveLength(1);
    expect(
      sqlite.raw
        .prepare('SELECT count(*) AS n FROM vertical_service_subscriptions')
        .get(),
    ).toMatchObject({ n: 0 });
  });
  it('rejects scripts, unsupported fields and missing verification', async () => {
    for (const q of [
      { ...questions[0], ask: '<script>' },
      { ...questions[0], predicate: 'script' },
      { ...questions[0], fallback: undefined },
    ])
      expect(
        (
          await call(provider, {
            ...draft,
            proposal: { ...draft.proposal, questions: [q] },
          })
        ).status,
      ).toBe(400);
    sqlite.raw.exec("UPDATE users SET email_verified_at=NULL WHERE id='reed'");
    expect((await call(provider, draft)).status).toBe(403);
  });
  it('excludes the reviewer’s own workspace and blocks a stale base after a competing publication', async () => {
    const first = await run(provider, draft);
    const second = await run(provider, draft, 'fern');
    sqlite.raw.exec(
      "UPDATE admin_users SET email='reed@example.com' WHERE id='editor'",
    );
    expect(
      (await run(library)).submissions.map((item: { id: string }) => item.id),
    ).toEqual([second.id]);
    expect(
      (await call(library, { action: 'simulate', id: first.id })).status,
    ).toBe(404);
    sqlite.raw.exec(
      "UPDATE admin_users SET email='editor@example.com' WHERE id='editor'",
    );
    for (const { id } of [first, second]) {
      await run(library, { id, action: 'simulate' });
      await run(library, { id, action: 'approve' });
    }
    await run(library, publish(first.id));
    expect((await call(library, publish(second.id))).status).toBe(409);
    expect(sqlite.rows('vertical_service_releases')).toHaveLength(1);
  });
});
