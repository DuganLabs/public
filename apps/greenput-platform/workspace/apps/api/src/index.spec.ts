import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { join } from 'node:path';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import worker from './index';
import { issueInvitation } from './lib/invitations';
import { clearRateLimitStore } from './middleware/rate-limit';

const SCHEMA = join(__dirname, '..', '..', '..', 'schema.sql');

/** Long enough to clear ADMIN_SETUP_TOKEN_MIN_LENGTH. */
const SETUP_TOKEN = 'setup-token-that-is-long-enough-to-be-a-secret';

/**
 * End-to-end tests through the Worker's real entry point, so the thing under
 * test is the ORDER routes are registered in and the middleware actually
 * attached to each mount — neither of which a sub-router spec can see. The
 * database is real SQLite over schema.sql; only KV is a stub.
 */
let sqlite: SqliteD1;
let kv: Map<string, string>;

interface TestEnv {
  DB: unknown;
  SESSIONS: unknown;
  ENVIRONMENT: string;
  ADMIN_SETUP_TOKEN?: string;
  SERVICE_AUTHORING_WORKSPACE_ID?: string;
}

function makeEnv(overrides: Partial<TestEnv> = {}) {
  sqlite = createSqliteD1({ files: [SCHEMA] });
  kv = new Map<string, string>();
  return {
    DB: sqlite.db,
    SESSIONS: {
      get: (key: string) => Promise.resolve(kv.get(key) ?? null),
      put: (key: string, value: string) => {
        kv.set(key, value);
        return Promise.resolve();
      },
      delete: (key: string) => {
        kv.delete(key);
        return Promise.resolve();
      },
      list: () => Promise.resolve({ keys: [], list_complete: true }),
    },
    ENVIRONMENT: 'staging',
    ...overrides,
  };
}

const ctx = {
  waitUntil: vi.fn(),
  passThroughOnException: vi.fn(),
} as unknown as ExecutionContext;

/**
 * Rate limits are keyed by client IP, and the store is module-level, so every
 * request gets an explicit IP and each test its own.
 */
let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `203.0.113.${ipCounter % 250}`;
}

function call(
  path: string,
  init: RequestInit & { ip?: string } = {},
  env: ReturnType<typeof makeEnv> = currentEnv,
) {
  const headers = new Headers(init.headers);
  headers.set('CF-Connecting-IP', init.ip ?? ip);
  return worker.fetch(
    new Request(`https://greenput-api-staging.greenput.workers.dev${path}`, {
      ...init,
      headers,
    }),
    env as never,
    ctx,
  );
}

let currentEnv: ReturnType<typeof makeEnv>;
let ip: string;

beforeEach(() => {
  clearRateLimitStore();
  ip = nextIp();
  currentEnv = makeEnv();
});

afterEach(() => {
  sqlite.close();
});

describe('private service authoring through the Worker', () => {
  it('requires explicit workspace opt-in and rechecks the operator after Settings loads', async () => {
    sqlite.raw.exec(`
      INSERT INTO workspaces (id,name,billing_status) VALUES ('site','Sample','active');
      INSERT INTO users (id,workspace_id,first_name,last_name,email,role,password_hash,email_verified_at)
        VALUES ('operator','site','Test','Owner','operator@example.com','owner','',datetime('now'));
      INSERT INTO consumer_data_businesses (workspace_id,tenant_id,contractor_id,source,access_limit_per_minute)
        VALUES ('site',1,1,'hipowerinc',3);
    `);
    const now = Date.now();
    kv.set(
      'session:fixture',
      JSON.stringify({
        id: 'operator',
        workspaceId: 'site',
        role: 'owner',
        email: 'operator@example.com',
        firstName: 'Test',
        lastName: 'Owner',
        createdAt: now,
        expiresAt: now + 3600000,
      }),
    );
    const headers = { cookie: 'gp_session=fixture' };
    const workspace = () => call('/api/workspace', { headers });
    const list = () => call('/api/services', { headers });
    const preview = (
      origin = 'https://greenput-api-staging.greenput.workers.dev',
    ) =>
      call('/api/services', {
        method: 'POST',
        headers: { ...headers, origin, 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'preview',
          definition: {
            slug: 'ev-charger-install',
            name: 'Sample',
            description: 'Synthetic visit',
            qualification: [
              {
                question: 'Is there access?',
                why: 'Access is required.',
                qualifiesWhen: 'yes',
              },
            ],
            durationMinutes: 75,
            hourlyRateCents: 24000,
            spreadPercent: 10,
          },
        }),
      });
    expect((await call('/api/services')).status).toBe(401);
    const previous = await (await workspace()).json();
    expect(previous).toMatchObject({ data: { id: 'site' } });
    expect(previous).not.toHaveProperty('capabilities');
    expect((await list()).status).toBe(404);
    currentEnv.SERVICE_AUTHORING_WORKSPACE_ID = 'another';
    expect(await (await workspace()).json()).toEqual(previous);
    expect((await preview()).status).toBe(404);
    currentEnv.SERVICE_AUTHORING_WORKSPACE_ID = 'site';
    const enabled = await workspace();
    expect(enabled.headers.get('cache-control')).toContain('no-store');
    expect(await enabled.json()).toEqual({
      ...(previous as object),
      capabilities: { serviceRevisions: true },
    });
    expect((await list()).status).toBe(200);
    expect(
      (await call('/api/services?workspace=site', { headers })).status,
    ).toBe(404);
    expect((await preview('https://example.com')).status).toBe(403);
    expect((await preview('https://app.greenput.site')).status).toBe(403);
    expect((await preview('https://app.greenput.com')).status).toBe(403);
    expect(await (await preview()).json()).toMatchObject({
      data: { appointmentMinutes: 90 },
    });
    sqlite.raw.exec("UPDATE users SET role='tech'");
    expect(await (await workspace()).json()).toEqual(previous);
    expect((await list()).status).toBe(403);
    expect((await preview()).status).toBe(403);
    sqlite.raw.exec(
      "UPDATE users SET role='owner'; UPDATE workspaces SET billing_status='past_due'",
    );
    expect((await preview()).status).toBe(402);
    expect(
      sqlite.raw
        .prepare('SELECT COUNT(*) AS n FROM workspace_service_revisions')
        .get(),
    ).toMatchObject({ n: 0 });
  });
});

describe('private enrollment policy at the Worker boundary', () => {
  it('refuses enrollment and auto-provisioning before storage or provider calls', async () => {
    const unexpected = vi.fn(() => {
      throw new Error('Enrollment must stop at the router');
    });
    const noStorage = {
      ...currentEnv,
      DB: { prepare: unexpected, batch: unexpected },
      SESSIONS: { get: unexpected, put: unexpected, delete: unexpected },
    };
    const external = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(unexpected);
    try {
      for (const [method, path] of [
        ['POST', '/api/auth/register'],
        ['POST', '/api/portal/signup'],
        ['POST', '/api/portal/magic-link'],
        ['GET', '/api/portal/verify'],
        ['GET', '/api/auth/oauth/google/start?accountType=consumer'],
        ['GET', '/api/auth/oauth/google/callback'],
        ['GET', '/api/auth/oauth/apple/start'],
        ['POST', '/api/auth/oauth/apple/callback'],
        ['GET', '/api/portal/providers'],
        ['POST', '/api/portal/providers/other/connect'],
      ] as const) {
        const res = await call(path, { method }, noStorage);
        expect(res.status, path).toBe(403);
        expect(await res.json()).toMatchObject({
          error: { code: 'INVITATION_REQUIRED' },
        });
        expect(res.headers.has('set-cookie')).toBe(false);
        expect(res.headers.has('location')).toBe(false);
      }
      expect(unexpected).not.toHaveBeenCalled();
    } finally {
      external.mockRestore();
    }
  });

  it('keeps existing provider links visible without permitting new self-links', async () => {
    sqlite.raw.exec(`
      INSERT INTO workspaces (id, name) VALUES ('linked', 'Repairs'), ('other', 'Other');
      INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash)
        VALUES ('owner', 'linked', 'Test', 'Operator', 'owner@example.com', 'owner', '');
      INSERT INTO customers (id, workspace_id, first_name, last_name, created_by)
        VALUES ('c', 'linked', 'Test', 'Customer', 'owner');
      INSERT INTO consumer_accounts (id, email, first_name, last_name)
        VALUES ('account', 'test@example.com', 'Test', 'Customer');
      INSERT INTO consumer_provider_links (id, consumer_id, workspace_id, customer_id)
        VALUES ('link', 'account', 'linked', 'c');
    `);
    kv.set(
      'portal:fixture',
      JSON.stringify({
        consumerId: 'account',
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Customer',
      }),
    );
    const headers = { cookie: 'gp_portal=fixture' };
    const result = await call('/api/portal/providers/other/connect', {
      method: 'POST',
      headers,
    });
    expect(result.status).toBe(403);
    const me = await call('/api/portal/me', { headers });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({
      data: { providers: [{ workspaceId: 'linked', customerId: 'c' }] },
    });
    expect(sqlite.rows('consumer_provider_links')).toHaveLength(1);
    const options = await call('/api/portal/webauthn/register/options', {
      method: 'POST',
      headers,
    });
    expect(options.status).toBe(200);
  });

  it('retains the existing one-use teammate invitation path', async () => {
    sqlite.raw.exec(`
      INSERT INTO workspaces (id, name) VALUES ('ws', 'Fixture');
      INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash)
        VALUES ('owner', 'ws', 'Test', 'Owner', 'owner@example.com', 'owner', ''),
               ('member', 'ws', 'Test', 'Member', 'member@example.com', 'tech', '');
    `);
    const { token } = await issueInvitation(currentEnv as never, {
      workspaceId: 'ws',
      userId: 'member',
      invitedBy: 'owner',
      now: new Date().toISOString(),
    });
    const path = '/api/auth/invite/' + token;
    expect((await call(path)).status).toBe(200);
    const accepted = await call(path + '/accept', { method: 'POST' });
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get('set-cookie')).toMatch(/^gp_session=/);
    expect(await accepted.json()).toMatchObject({
      data: { user: { id: 'member', workspaceId: 'ws', role: 'tech' } },
    });
    const options = await call('/api/auth/webauthn/register/options', {
      method: 'POST',
      headers: {
        cookie: accepted.headers.get('set-cookie')?.split(';')[0] ?? '',
      },
    });
    expect(options.status).toBe(200);
    const repeat = await call(path + '/accept', { method: 'POST' });
    expect(repeat.headers.has('set-cookie')).toBe(false);
    expect(repeat.ok).toBe(false);
  });

  it.each(['auth', 'portal'])(
    'preserves %s passkey entry and requires a session to add a passkey',
    async (area) => {
      const base = '/api/' + area + '/webauthn';
      const init = {
        method: 'POST',
        headers: { origin: 'https://app.greenput.site' },
      };
      const options = await call(base + '/login/options', init);
      expect(options.status).toBe(200);
      expect(await options.json()).toMatchObject({
        data: { rpId: 'greenput.site', challenge: expect.any(String) },
      });
      const enrollment = await call(base + '/register/options', init);
      expect(enrollment.status).toBe(401);
    },
  );
});

function setupBody(email = 'admin@greenput.com') {
  return JSON.stringify({ email, displayName: 'Admin' });
}

describe('POST /api/admin/auth/setup through the Worker entry point', () => {
  it('404s on a Worker with no ADMIN_SETUP_TOKEN, and creates nothing', async () => {
    // This is the reported hole: staging answered 201 + a platform-admin
    // cookie to this exact unauthenticated request.
    const res = await call('/api/admin/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: setupBody(),
    });

    expect(res.status).toBe(404);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(sqlite.rows('admin_users')).toHaveLength(0);
    expect(kv.size).toBe(0);
  });

  it('404s on a wrong token', async () => {
    currentEnv = makeEnv({ ADMIN_SETUP_TOKEN: SETUP_TOKEN });
    const res = await call('/api/admin/auth/setup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Setup-Token': 'not-the-token-but-long-enough-to-look-like-it',
      },
      body: setupBody(),
    });

    expect(res.status).toBe(404);
    expect(sqlite.rows('admin_users')).toHaveLength(0);
  });

  it('bootstraps exactly once for an operator holding the token', async () => {
    currentEnv = makeEnv({ ADMIN_SETUP_TOKEN: SETUP_TOKEN });
    const headers = {
      'Content-Type': 'application/json',
      'X-Admin-Setup-Token': SETUP_TOKEN,
    };

    const first = await call('/api/admin/auth/setup', {
      method: 'POST',
      headers,
      body: setupBody(),
    });
    expect(first.status).toBe(201);
    expect(first.headers.get('set-cookie')).toContain('gp_admin_session=');

    const second = await call('/api/admin/auth/setup', {
      method: 'POST',
      headers,
      body: setupBody('someone-else@greenput.com'),
    });
    expect(second.status).toBe(403);
    expect(sqlite.rows('admin_users')).toHaveLength(1);
  });

  it('is rate limited, unlike before, at the credential budget', async () => {
    const body = setupBody();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await call('/api/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      statuses.push(res.status);
    }

    expect(statuses.slice(0, 5)).toEqual([404, 404, 404, 404, 404]);
    expect(statuses[5]).toBe(429);
  });
});

describe('admin auth mount ordering', () => {
  async function signIn() {
    const token = 'admin-session-token';
    await currentEnv.SESSIONS.put(
      `admin_session:${token}`,
      JSON.stringify({
        isAdmin: true,
        adminId: 'admin-1',
        email: 'admin@greenput.com',
      }),
    );
    return `gp_admin_session=${token}`;
  }

  it('runs requireAdmin on /api/admin/auth/me instead of being shadowed', async () => {
    // Registered AFTER the /api/admin/auth/* catch-all, requireAdmin never
    // ran and /auth/me answered 401 to a signed-in admin.
    const cookie = await signIn();
    const res = await call('/api/admin/auth/me', { headers: { cookie } });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { user: { email: string } } };
    expect(body.data.user.email).toBe('admin@greenput.com');
  });

  it('keeps the portal projection behind the admin gate and a distinct step-up', async () => {
    expect(
      (
        await call('/api/admin/portal', {
          headers: { cookie: 'gp_session=business' },
        })
      ).status,
    ).toBe(401);
    expect(
      (await call('/api/admin/portal', { headers: { cookie: await signIn() } }))
        .status,
    ).toBe(403);
  });

  it('still refuses /api/admin/auth/me without a session', async () => {
    const res = await call('/api/admin/auth/me');
    expect(res.status).toBe(401);
  });

  it('serves /api/admin/auth/status off the general budget', async () => {
    // Six of these used to be impossible to distinguish from six sign-in
    // attempts. They must not spend the credential budget.
    for (let i = 0; i < 6; i += 1) {
      const res = await call('/api/admin/auth/status');
      expect(res.status).toBe(200);
    }

    // …and the setup route's own budget is still intact afterwards.
    const res = await call('/api/admin/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: setupBody(),
    });
    expect(res.status).toBe(404);
  });

  it('reports configured once an admin row exists', async () => {
    sqlite.raw
      .prepare('INSERT INTO admin_users (id, email) VALUES (?, ?)')
      .run('admin-1', 'admin@greenput.com');

    const res = await call('/api/admin/auth/status');
    const body = (await res.json()) as { data: { configured: boolean } };
    expect(body.data.configured).toBe(true);
  });

  it('still requires an admin session for the rest of /api/admin/*', async () => {
    const metrics = await call('/api/admin/metrics');
    expect(metrics.status).toBe(401);

    const del = await call('/api/admin/workspaces/ws-1', { method: 'DELETE' });
    expect(del.status).toBe(401);
  });

  describe('admin user projections against schema.sql', () => {
    beforeEach(() => {
      sqlite.raw.exec(`
        INSERT INTO workspaces (id, name) VALUES ('ws-a', 'Example Repairs'), ('ws-b', 'Other Fixture');
        INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash, last_seen_at, created_at)
        VALUES ('user-a', 'ws-a', 'Example', 'Operator', 'operator@example.com', 'owner', '', '2026-01-02', '2026-01-01'),
               ('user-b', 'ws-b', 'Other', 'Fixture', 'other@example.com', 'tech', '', NULL, '2026-01-03');
      `);
    });

    it('returns only members of the requested workspace with their timestamps', async () => {
      const res = await call('/api/admin/workspaces/ws-a', {
        headers: { cookie: await signIn() },
      });
      expect(res.status).toBe(200);
      const { data } = (await res.json()) as {
        data: { id: string; users: unknown[] };
      };
      expect(data.id).toBe('ws-a');
      expect(data.users).toEqual([
        {
          id: 'user-a',
          first_name: 'Example',
          last_name: 'Operator',
          email: 'operator@example.com',
          role: 'owner',
          last_seen_at: '2026-01-02',
          created_at: '2026-01-01',
        },
      ]);
    });

    it('filters users with workspace names, nullable last seen and matching totals', async () => {
      const res = await call('/api/admin/users?q=Fixture&perPage=5', {
        headers: { cookie: await signIn() },
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        data: [
          {
            id: 'user-b',
            first_name: 'Other',
            last_name: 'Fixture',
            email: 'other@example.com',
            role: 'tech',
            last_seen_at: null,
            created_at: '2026-01-03',
            workspace_name: 'Other Fixture',
          },
        ],
        meta: { total: 1, page: 1, perPage: 5 },
      });
    });
  });

  it('lets an admin reach /api/admin/* with a session', async () => {
    const cookie = await signIn();
    const res = await call('/api/admin/metrics', { headers: { cookie } });
    expect(res.status).toBe(200);
  });
});

describe('public brand assets — moved to apps/brand-assets (GP-108)', () => {
  // /api/public/brand/* used to serve the share card from this Worker. The
  // rasterizer is 2.4 MB of WASM and this Worker serves every authenticated
  // request, so it now lives at brand.greenput.com. Nothing here may answer
  // the old path with a card, a brand-route refusal, or anything a crawler
  // would mistake for an image — it falls through to the ordinary guards.
  it('no longer answers the old share-card path', async () => {
    const res = await call('/api/public/brand/demo/deadbeef/card.png');
    expect([401, 404]).toContain(res.status);
    expect(res.headers.get('Content-Type')).not.toBe('image/png');
    const body = (await res.json()) as { error?: { message?: string } };
    expect(body.error?.message).not.toBe('Invalid asset version');
  });
});

describe('the chat WebSocket upgrade is behind the session (GP-055)', () => {
  it('answers 401 with no cookie, before any room or Durable Object is looked at', async () => {
    const res = await call('/api/chat/rooms/any-room/ws', {
      headers: { Upgrade: 'websocket' },
    });
    expect(res.status).toBe(401);
  });
});
