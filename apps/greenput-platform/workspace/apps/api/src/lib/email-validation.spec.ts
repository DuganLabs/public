import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteD1 } from '@greenput/shared/testing';
import type { Env } from '../env';
import {
  sendEmailVerification,
  validateEmailAddress,
  verifyEmailToken,
} from './email-validation';

const SCHEMA = readFileSync(
  resolve(__dirname, '..', '..', '..', '..', 'schema.sql'),
  'utf8',
);

describe('email validation & verification', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline test'));
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    const offline = vi.mocked(fetch).mock.calls.length === 0;
    const silent = [console.log, console.error, console.warn].every(
      (log) => vi.mocked(log).mock.calls.length === 0,
    );
    vi.restoreAllMocks();
    expect(offline).toBe(true);
    expect(silent).toBe(true);
  });

  it('validates normal addresses and rejects malformed or disposable domains', () => {
    expect(validateEmailAddress('  Alice@GreenPut.com ')).toEqual({
      valid: true,
      email: 'alice@greenput.com',
    });
    expect(validateEmailAddress('not-an-email').valid).toBe(false);
    expect(validateEmailAddress('alice..bob@greenput.com').valid).toBe(false);
    expect(validateEmailAddress('alice@mailinator.com').valid).toBe(false);
    expect(validateEmailAddress('alice@yopmail.com').valid).toBe(false);
  });

  it.each(['production', 'staging', 'unknown', undefined])(
    'does not create or send address verification outside development (%s)',
    async (environment) => {
      const prepare = vi.fn();
      const send = vi.fn();
      const env = {
        DB: { prepare },
        ENVIRONMENT: environment,
        EMAIL_FROM: 'sender@example.com',
        EMAIL: { send },
      } as unknown as Env;
      const result = await sendEmailVerification(env, {
        subjectType: 'user',
        subjectId: 'u-1',
        email: 'fixture@example.com',
      });

      expect(result).toEqual({ sent: false });
      expect(prepare.mock.calls.length).toBe(0);
      expect(send.mock.calls.length).toBe(0);
    },
  );

  it('creates a local preview without reporting a send, and verifies a single-use token', async () => {
    const d1 = createSqliteD1({ sql: [SCHEMA] });
    const send = vi.fn();
    const env = {
      DB: d1.db,
      EMAIL_FROM: 'sender@example.com',
      EMAIL: { send },
      ENVIRONMENT: 'development',
    } as unknown as Env;

    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO workspaces (id, name, trade, created_at) VALUES ('ws-1', 'Test Co', 'HVAC', ?)`,
    )
      .bind(now)
      .run();
    await env.DB.prepare(
      `INSERT INTO users (id, workspace_id, first_name, last_name, email, role, password_hash, created_at, updated_at)
       VALUES ('u-1', 'ws-1', 'Alice', 'Reed', 'alice@greenput.com', 'owner', '', ?, ?)`,
    )
      .bind(now, now)
      .run();

    const sent = await sendEmailVerification(env, {
      subjectType: 'user',
      subjectId: 'u-1',
      email: 'alice@greenput.com',
      firstName: 'Alice',
    });
    expect(sent.sent).toBe(false);
    expect(send.mock.calls.length).toBe(0);
    expect(sent.devVerifyUrl).toMatch(/^\/verify-email\?token=/);

    const token = new URL(
      `http://localhost${sent.devVerifyUrl}`,
    ).searchParams.get('token');
    if (!token) throw new Error('Missing local preview token');
    // Holding new issuance must not invalidate already issued tokens.
    const hosted = { ...env, ENVIRONMENT: 'production' };
    const verified = await verifyEmailToken(hosted, token);
    expect(verified).toEqual({
      ok: true,
      email: 'alice@greenput.com',
      subjectType: 'user',
    });

    const userRow = await env.DB.prepare(
      'SELECT email_verified_at FROM users WHERE id = ?',
    )
      .bind('u-1')
      .first<{ email_verified_at: string | null }>();
    expect(userRow?.email_verified_at).toBeTruthy();

    // Token is single-use: replaying it must fail
    const replay = await verifyEmailToken(hosted, token);
    expect(replay.ok).toBe(false);
  });
});
