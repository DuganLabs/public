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
 * Falls back to console.log when SENDGRID_API_KEY or EMAIL_FROM is not configured.
 */
export async function sendEmail(
  env: Env,
  payload: EmailPayload,
): Promise<EmailResult> {
  if (!env.EMAIL_FROM || !env.SENDGRID_API_KEY) {
    console.log(
      `[EMAIL-DEV] To: ${payload.to} | Subject: ${payload.subject}\n${payload.html}`,
    );
    return { success: true };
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
