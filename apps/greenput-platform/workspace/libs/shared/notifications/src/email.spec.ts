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

describe('sendEmail (Cloudflare Email Sending binding)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function makeBinding(
    impl: (message: unknown) => Promise<{ messageId: string }>,
  ) {
    const send = vi.fn(impl);
    return { binding: { send } as unknown as SendEmail, send };
  }

  it('sends through the EMAIL binding with no API key and returns the message id', async () => {
    const { binding, send } = makeBinding(async () => ({
      messageId: '<cf-msg-001@notify.greenput.com>',
    }));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const env = makeEnv({
      EMAIL: binding,
      EMAIL_FROM: 'leads@notify.greenput.com',
    });

    const result = await sendEmail(env, {
      to: 'owner@example.com',
      subject: 'New lead',
      html: '<p>Ada <b>wrote</b> in.</p><p>Reply soon.</p>',
    });

    expect(result).toEqual({
      success: true,
      messageId: '<cf-msg-001@notify.greenput.com>',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      to: 'owner@example.com',
      from: { email: 'leads@notify.greenput.com', name: 'GreenPut' },
      subject: 'New lead',
      html: '<p>Ada <b>wrote</b> in.</p><p>Reply soon.</p>',
      text: 'Ada wrote in.\nReply soon.',
    });
  });

  it('keeps a caller-supplied plain-text part', async () => {
    const { binding, send } = makeBinding(async () => ({ messageId: 'm' }));
    const env = makeEnv({
      EMAIL: binding,
      EMAIL_FROM: 'leads@notify.greenput.com',
    });

    await sendEmail(env, {
      to: 'a@example.com',
      subject: 'S',
      html: '<p>H</p>',
      text: 'plain',
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'plain' }),
    );
  });

  it('prefers the binding over SendGrid when both are configured', async () => {
    const { binding, send } = makeBinding(async () => ({ messageId: 'm' }));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const env = makeEnv({
      EMAIL: binding,
      EMAIL_FROM: 'leads@notify.greenput.com',
      SENDGRID_API_KEY: TEST_SENDGRID_KEY,
    });

    const result = await sendEmail(env, {
      to: 'a@example.com',
      subject: 'S',
      html: '<p>H</p>',
    });

    expect(result.success).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fails, without calling the binding, when EMAIL_FROM is missing', async () => {
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const { binding, send } = makeBinding(async () => ({ messageId: 'm' }));
    const env = makeEnv({ EMAIL: binding });

    const result = await sendEmail(env, {
      to: 'a@example.com',
      subject: 'S',
      html: '<p>H</p>',
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/EMAIL_FROM/);
    expect(send).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('reports the Cloudflare error code when the binding rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const err = Object.assign(new Error('domain not onboarded'), {
      code: 'E_SENDER_DOMAIN_NOT_AVAILABLE',
    });
    const { binding } = makeBinding(async () => {
      throw err;
    });
    const env = makeEnv({
      EMAIL: binding,
      EMAIL_FROM: 'leads@notify.greenput.com',
    });

    const result = await sendEmail(env, {
      to: 'a@example.com',
      subject: 'S',
      html: '<p>H</p>',
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      'Cloudflare E_SENDER_DOMAIN_NOT_AVAILABLE: domain not onboarded',
    );
  });

  it('handles a binding error with no code and a non-Error throw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const env = makeEnv({ EMAIL_FROM: 'leads@notify.greenput.com' });

    const typeErr = makeBinding(async () => {
      throw new TypeError('bad message');
    });
    const a = await sendEmail(
      { ...env, EMAIL: typeErr.binding },
      { to: 'a@example.com', subject: 'S', html: '<p>H</p>' },
    );
    expect(a).toEqual({ success: false, error: 'bad message' });

    const strErr = makeBinding(async () => {
      throw 'boom';
    });
    const b = await sendEmail(
      { ...env, EMAIL: strErr.binding },
      { to: 'a@example.com', subject: 'S', html: '<p>H</p>' },
    );
    expect(b).toEqual({ success: false, error: 'Unknown email error' });
  });

  it('names the missing piece when neither the binding nor SendGrid is configured', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const env = makeEnv({ EMAIL_FROM: 'leads@notify.greenput.com' });

    const result = await sendEmail(env, {
      to: 'a@example.com',
      subject: 'S',
      html: '<p>H</p>',
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/EMAIL binding or SENDGRID_API_KEY/);
  });
});
