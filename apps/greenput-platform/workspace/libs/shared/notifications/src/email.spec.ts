import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sendEmail } from './email';
import type { NotificationEnv as Env } from './env';

const TEST_SENDGRID_KEY = ['SG', 'fixture', 'key'].join('.');

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    ...overrides,
  };
}

describe('sendEmail (Twilio SendGrid)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('fails when SENDGRID_API_KEY or EMAIL_FROM is not set and does not report a send', async () => {
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const env = makeEnv({ EMAIL_FROM: 'noreply@greenput.com' });

    const result = await sendEmail(env, {
      to: 'test@example.com',
      subject: 'Test',
      html: '<p>Hello</p>',
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/SENDGRID_API_KEY/);
    expect(errorSpy).toHaveBeenCalled();
  });

  it('calls Twilio SendGrid v3 mail/send API with Bearer auth when configured', async () => {
    const env = makeEnv({
      EMAIL_FROM: 'noreply@greenput.com',
      SENDGRID_API_KEY: TEST_SENDGRID_KEY,
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, {
        status: 202,
        headers: { 'x-message-id': 'sg-msg-001' },
      }),
    );

    const result = await sendEmail(env, {
      to: 'user@example.com',
      subject: 'Hello',
      text: 'World',
      html: '<p>World</p>',
    });

    expect(result.success).toBe(true);
    expect(result.messageId).toBe('sg-msg-001');
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.sendgrid.com/v3/mail/send',
      expect.objectContaining({ method: 'POST' }),
    );

    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe(`Bearer ${TEST_SENDGRID_KEY}`);
    expect(headers['Content-Type']).toBe('application/json');

    const callBody = JSON.parse(init.body as string);
    expect(callBody.from).toEqual({
      email: 'noreply@greenput.com',
      name: 'GreenPut',
    });
    expect(callBody.personalizations[0].to[0].email).toBe('user@example.com');
    expect(callBody.subject).toBe('Hello');
    expect(callBody.content).toEqual([
      { type: 'text/plain', value: 'World' },
      { type: 'text/html', value: '<p>World</p>' },
    ]);
  });

  it('returns error when SendGrid responds with failure', async () => {
    const env = makeEnv({
      EMAIL_FROM: 'noreply@greenput.com',
      SENDGRID_API_KEY: TEST_SENDGRID_KEY,
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('Bad request', { status: 400 }),
    );

    const result = await sendEmail(env, {
      to: 'user@example.com',
      subject: 'Test',
      html: '<p>Fail</p>',
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('SendGrid 400');
  });

  it('handles fetch exceptions gracefully', async () => {
    const env = makeEnv({
      EMAIL_FROM: 'noreply@greenput.com',
      SENDGRID_API_KEY: TEST_SENDGRID_KEY,
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network down'));

    const result = await sendEmail(env, {
      to: 'user@example.com',
      subject: 'Test',
      html: '<p>Fail</p>',
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('Network down');
  });

  it('non-Error exception uses unknown error message', async () => {
    const env = makeEnv({
      EMAIL_FROM: 'noreply@greenput.com',
      SENDGRID_API_KEY: TEST_SENDGRID_KEY,
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue('string error');

    const result = await sendEmail(env, {
      to: 'u@e.com',
      subject: 'S',
      html: '<p>X</p>',
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('Unknown email error');
  });
});
