import { describe, it, expect } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import worker from '../src/index.js';
import { fakeOwnerHub, ownerCookie, PRIMARY_OWNER } from './helpers/owner-hub.js';
import type { Env } from '../src/env.js';

/**
 * Brief F7 (pendingbusiness/T9): the app's waitlist POST route is retired. The
 * PendingBusiness waitlist runs only through the GreenPut signup (/api/lead on
 * the apex, stored in dl-leads), so a POST to the old path must answer 404 and
 * never write to the app's D1 waitlist table.
 */

// Spelled from parts so a grep for the literal path finds no caller here.
const WAITLIST_PATH = '/api/' + 'waitlist';

interface DbCall {
  sql: string;
}

/** Records every statement prepared against D1. */
function recordingDB(ownerRow?: {
  id: number;
  handle: string;
  role: string;
  email: string;
  display_name: string;
}) {
  const calls: DbCall[] = [];
  function prepare(sql: string) {
    calls.push({ sql });
    const stmt = {
      bind: () => stmt,
      first: async () => (ownerRow && /FROM\s+users/i.test(sql) ? ownerRow : null),
      all: async () => ({ results: [] }),
      run: async () => ({ success: true, meta: { changes: 1 } }),
    };
    return stmt;
  }
  return { db: { prepare } as unknown as D1Database, calls };
}

function env(db: D1Database): Env {
  return {
    DB: db,
    ASSETS: { fetch: async () => new Response('asset', { status: 404 }) } as unknown as Fetcher,
    OWNER_EMAIL: 'owner@example.com',
    OWNER: fakeOwnerHub(),
    RP_NAME: 'PendingBusiness',
    RP_ID: 'localhost',
    RP_ORIGIN: 'http://localhost:8787',
  };
}

const ctx: ExecutionContext = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
  props: {},
};

function post(path: string, cookie?: string): Request {
  return new Request('https://private.pendingbusiness.com' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify({ email: 'visitor@example.com', name: 'Visitor' }),
  });
}

const waitlistWrites = (calls: DbCall[]) =>
  calls.filter(c => /INSERT\s+INTO\s+waitlist/i.test(c.sql));

describe('retired waitlist POST route (brief F7)', () => {
  it('answers 401 for a signed-out visitor and writes nothing to D1', async () => {
    const { db, calls } = recordingDB();
    const res = await worker.fetch(post(WAITLIST_PATH) as never, env(db), ctx);
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('answers 404 for a signed-in owner and writes nothing to D1', async () => {
    const { db, calls } = recordingDB({
      id: 1,
      handle: 'wmd',
      role: 'admin',
      email: PRIMARY_OWNER,
      display_name: 'Owner',
    });
    const res = await worker.fetch(
      post(WAITLIST_PATH, ownerCookie(PRIMARY_OWNER)) as never,
      env(db),
      ctx,
    );
    expect(res.status).toBe(404);
    expect(calls.filter(c => /^\s*(INSERT|UPDATE|DELETE)\b/i.test(c.sql))).toEqual([]);
    expect(waitlistWrites(calls)).toEqual([]);
  });
});

describe('no live waitlist route or caller remains (brief F7)', () => {
  const workerRoot = resolve(__dirname, '..');
  const workspaceRoot = resolve(workerRoot, '..');
  const SKIP = new Set(['node_modules', 'dist', '.nx', 'coverage', '.wrangler']);
  const TEXT = /\.(ts|tsx|js|mjs|cjs|html|svelte|astro|json|md|css)$/;

  async function walk(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...(await walk(full)));
      else if (TEXT.test(entry.name)) out.push(full);
    }
    return out;
  }

  it('a grep for the waitlist API path finds nothing in the PendingBusiness app workspace', async () => {
    const needle = 'api/' + 'waitlist';
    const hits: string[] = [];
    for (const file of await walk(workspaceRoot)) {
      const text = await readFile(file, 'utf8');
      if (text.includes(needle)) hits.push(file.slice(workspaceRoot.length + 1));
    }
    expect(hits).toEqual([]);
  });

  it('the waitlist route module is gone', async () => {
    const routes = await readdir(resolve(workerRoot, 'src/routes'));
    expect(routes).not.toContain('waitlist.ts');
  });
});
