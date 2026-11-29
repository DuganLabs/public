import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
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

  it('creates a single-use SHA-256 verification token and marks users.email_verified_at', async () => {
    const d1 = createSqliteD1({ sql: [SCHEMA] });
    const env = {
      DB: d1.db,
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
    expect(sent.sent).toBe(true);
    expect(sent.devVerifyUrl).toMatch(/^\/verify-email\?token=/);

    const token = new URL(
      `http://localhost${sent.devVerifyUrl}`,
    ).searchParams.get('token')!;
    const verified = await verifyEmailToken(env, token);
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
    const replay = await verifyEmailToken(env, token);
    expect(replay.ok).toBe(false);
  });
});
