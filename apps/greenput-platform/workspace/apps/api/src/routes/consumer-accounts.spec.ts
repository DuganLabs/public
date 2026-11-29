import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import type { Env } from '../env';
import { portalRouter } from './customer-portal';

const SCHEMA_SQL = readFileSync(
  resolve(__dirname, '..', '..', '..', '..', 'schema.sql'),
  'utf8',
);

function createMemoryKv(): {
  readonly kv: KVNamespace;
  readonly map: Map<string, string>;
} {
  const map = new Map<string, string>();
  const kv = {
    get: async (key: string) => map.get(key) ?? null,
    put: async (key: string, value: string) => {
      map.set(key, value);
    },
    delete: async (key: string) => {
      map.delete(key);
    },
    list: async () => ({ keys: [], list_complete: true, cacheStatus: null }),
    getWithMetadata: async (key: string) => ({
      value: map.get(key) ?? null,
      metadata: null,
      cacheStatus: null,
    }),
  } as unknown as KVNamespace;
  return { kv, map };
}

async function seedProvider(
  env: Env,
  input: {
    readonly workspaceId: string;
    readonly name: string;
    readonly ownerId: string;
    readonly ownerEmail: string;
  },
): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO workspaces (id, name, trade, created_at) VALUES (?, ?, 'Electrical', ?)`,
  )
    .bind(input.workspaceId, input.name, now)
    .run();
  await env.DB.prepare(
    `INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash, created_at, updated_at)
     VALUES (?, ?, 'Owner', 'Tech', ?, 'owner', '', ?, ?)`,
  )
    .bind(input.ownerId, input.workspaceId, input.ownerEmail, now, now)
    .run();
}

function extractPortalCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/gp_portal=([^;]+)/);
  if (!match?.[1]) {
    throw new Error(`Expected gp_portal cookie, got: ${setCookie}`);
  }
  return `gp_portal=${match[1]}`;
}

describe('global consumer accounts & multi-provider portal isolation', () => {
  let d1: SqliteD1;
  let kvStore: { readonly kv: KVNamespace; readonly map: Map<string, string> };
  let env: Env;

  beforeEach(async () => {
    d1 = createSqliteD1({ sql: [SCHEMA_SQL] });
    kvStore = createMemoryKv();
    env = {
      DB: d1.db,
      SESSIONS: kvStore.kv,
      ENVIRONMENT: 'development',
    } as unknown as Env;

    await seedProvider(env, {
      workspaceId: 'ws-alpha',
      name: 'Alpha Electric',
      ownerId: 'u-alpha',
      ownerEmail: 'alpha@example.com',
    });
    await seedProvider(env, {
      workspaceId: 'ws-beta',
      name: 'Beta Plumbing',
      ownerId: 'u-beta',
      ownerEmail: 'beta@example.com',
    });
  });

  it('creates a standalone global consumer without a provider and rejects duplicate email with 409', async () => {
    const signupReq = new Request('http://localhost:8787/api/portal/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        firstName: 'Jordan',
        lastName: 'Taylor',
        email: 'jordan@example.com',
      }),
    });
    const res1 = await portalRouter.fetch(signupReq, env);
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as {
      data: {
        consumer: { id: string; email: string };
        providers: unknown[];
        roomId?: string;
      };
    };
    expect(body1.data.consumer.email).toBe('jordan@example.com');
    expect(body1.data.providers).toEqual([]);
    expect(body1.data.roomId).toBeUndefined();
    const cookie = extractPortalCookie(res1);
    expect(cookie).toContain('gp_portal=');

    // Duplicate signup attempt for the same email MUST return 409 DUPLICATE (no takeover)
    const dupReq = new Request('http://localhost:8787/api/portal/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        firstName: 'Attacker',
        lastName: 'User',
        email: 'JORDAN@example.com',
        workspaceId: 'ws-alpha',
      }),
    });
    const res2 = await portalRouter.fetch(dupReq, env);
    expect(res2.status).toBe(409);
    const body2 = (await res2.json()) as { error: { code: string } };
    expect(body2.error.code).toBe('DUPLICATE');
  });

  it('allows one global consumer to connect to multiple providers, list all rooms, and isolate rooms across consumers', async () => {
    // 1. Consumer A signs up standalone
    const resA = await portalRouter.fetch(
      new Request('http://localhost:8787/api/portal/signup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          firstName: 'Jordan',
          lastName: 'Taylor',
          email: 'jordan@example.com',
        }),
      }),
      env,
    );
    expect(resA.status).toBe(201);
    const cookieA = extractPortalCookie(resA);

    // 2. Connect Consumer A to ws-alpha and ws-beta
    const connAlpha = await portalRouter.fetch(
      new Request(
        'http://localhost:8787/api/portal/providers/ws-alpha/connect',
        { method: 'POST', headers: { cookie: cookieA } },
      ),
      env,
    );
    expect(connAlpha.status).toBe(200);
    const alphaJson = (await connAlpha.json()) as {
      data: { provider: { name: string }; roomId: string };
    };
    expect(alphaJson.data.provider.name).toBe('Alpha Electric');

    const connBeta = await portalRouter.fetch(
      new Request(
        'http://localhost:8787/api/portal/providers/ws-beta/connect',
        { method: 'POST', headers: { cookie: cookieA } },
      ),
      env,
    );
    expect(connBeta.status).toBe(200);
    const betaJson = (await connBeta.json()) as {
      data: { provider: { name: string }; roomId: string };
    };
    expect(betaJson.data.provider.name).toBe('Beta Plumbing');
    expect(betaJson.data.roomId).not.toBe(alphaJson.data.roomId);

    // 3. Listing rooms for Consumer A returns BOTH provider rooms
    const roomsRes = await portalRouter.fetch(
      new Request('http://localhost:8787/api/portal/rooms', {
        headers: { cookie: cookieA },
      }),
      env,
    );
    expect(roomsRes.status).toBe(200);
    const roomsJson = (await roomsRes.json()) as {
      data: Array<{ id: string; workspaceId: string; providerName: string }>;
    };
    expect(roomsJson.data).toHaveLength(2);
    expect(roomsJson.data.map((r) => r.workspaceId).sort()).toEqual([
      'ws-alpha',
      'ws-beta',
    ]);

    // 4. Consumer B signs up and tries to read Consumer A's room -> 404 Not Found (isolated)
    const resB = await portalRouter.fetch(
      new Request('http://localhost:8787/api/portal/signup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          firstName: 'Sam',
          lastName: 'Other',
          email: 'sam@example.com',
          workspaceId: 'ws-alpha',
        }),
      }),
      env,
    );
    expect(resB.status).toBe(201);
    const cookieB = extractPortalCookie(resB);

    const crossSync = await portalRouter.fetch(
      new Request(
        `http://localhost:8787/api/portal/comms/sync?after=0&roomId=${encodeURIComponent(alphaJson.data.roomId)}`,
        { headers: { cookie: cookieB } },
      ),
      env,
    );
    expect(crossSync.status).toBe(404);
  });
});
