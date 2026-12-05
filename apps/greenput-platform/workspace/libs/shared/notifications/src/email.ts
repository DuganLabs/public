import type { NotificationEnv as Env } from './env';

export interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface EmailResult {
  success: boolean;
  error?: string;
  messageId?: string;
}

const SENDGRID_MAIL_SEND_URL = 'https://api.sendgrid.com/v3/mail/send';

/**
 * Send a transactional email exclusively via Twilio SendGrid v3 API.
 * Missing EMAIL_FROM or SENDGRID_API_KEY is a failure, not a successful send.
 * Callers must leave the notification unsent so it can be retried once Doppler
 * has pushed the keys. This function never invents credentials.
 */
export async function sendEmail(
  env: Env,
  payload: EmailPayload,
): Promise<EmailResult> {
  if (!env.EMAIL_FROM || !env.SENDGRID_API_KEY) {
    const missing = [
      !env.EMAIL_FROM ? 'EMAIL_FROM' : null,
      !env.SENDGRID_API_KEY ? 'SENDGRID_API_KEY' : null,
    ]
      .filter(Boolean)
      .join(', ');
    const error = `Email is not configured (missing: ${missing}).`;
    console.error(error, { to: payload.to, subject: payload.subject });
    return { success: false, error };
  }

  try {
    const content: Array<{ type: string; value: string }> = [];
    if (payload.text) {
      content.push({ type: 'text/plain', value: payload.text });
    }
    content.push({ type: 'text/html', value: payload.html });

    const response = await fetch(SENDGRID_MAIL_SEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.SENDGRID_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: payload.to }] }],
        from: { email: env.EMAIL_FROM, name: 'GreenPut' },
        subject: payload.subject,
        content,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      console.error('SendGrid send failed:', response.status, text);
      return {
        success: false,
        error: `SendGrid ${response.status}: ${text}`,
      };
    }

    const messageId = response.headers.get('x-message-id') ?? undefined;
    return { success: true, ...(messageId ? { messageId } : {}) };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown email error';
    console.error('Email send error:', message);
    return { success: false, error: message };
  }
}
