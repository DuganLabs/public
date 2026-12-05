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
const SENDER_NAME = 'GreenPut';

/**
 * Send a transactional email. Preferred path: the Cloudflare Email Sending
 * `send_email` Workers binding (`env.EMAIL`), which needs no API key; the
 * `from` address (EMAIL_FROM, a plain var) must be on a domain onboarded to
 * Email Sending. Fallback, kept because it costs nothing: Twilio SendGrid v3
 * when only SENDGRID_API_KEY is set. Missing EMAIL_FROM, or neither the binding
 * nor SENDGRID_API_KEY, is a failure, not a successful send. Callers must leave
 * the notification unsent so it can be retried once the config exists. This
 * function never invents credentials.
 */
export async function sendEmail(
  env: Env,
  payload: EmailPayload,
): Promise<EmailResult> {
  if (!env.EMAIL_FROM || (!env.EMAIL && !env.SENDGRID_API_KEY)) {
    const missing = [
      !env.EMAIL_FROM ? 'EMAIL_FROM' : null,
      !env.EMAIL && !env.SENDGRID_API_KEY
        ? 'EMAIL binding or SENDGRID_API_KEY'
        : null,
    ]
      .filter(Boolean)
      .join(', ');
    const error = `Email is not configured (missing: ${missing}).`;
    console.error(error, { to: payload.to, subject: payload.subject });
    return { success: false, error };
  }

  if (env.EMAIL) return sendViaCloudflare(env.EMAIL, env.EMAIL_FROM, payload);
  // The guard above leaves SENDGRID_API_KEY set on this path.
  return sendViaSendGrid(env.EMAIL_FROM, env.SENDGRID_API_KEY ?? '', payload);
}

async function sendViaCloudflare(
  binding: SendEmail,
  from: string,
  payload: EmailPayload,
): Promise<EmailResult> {
  try {
    const result = await binding.send({
      to: payload.to,
      from: { email: from, name: SENDER_NAME },
      subject: payload.subject,
      html: payload.html,
      text: payload.text ?? htmlToText(payload.html),
    });
    return { success: true, messageId: result.messageId };
  } catch (err: unknown) {
    const code =
      err instanceof Error && 'code' in err && typeof err.code === 'string'
        ? err.code
        : undefined;
    const message = err instanceof Error ? err.message : 'Unknown email error';
    console.error('Cloudflare email send failed:', code ?? '', message);
    return {
      success: false,
      error: code ? `Cloudflare ${code}: ${message}` : message,
    };
  }
}

/** Plain-text alternative so clients and spam filters get both parts. */
function htmlToText(html: string): string {
  return html
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/tr)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function sendViaSendGrid(
  from: string,
  apiKey: string,
  payload: EmailPayload,
): Promise<EmailResult> {
  try {
    const content: Array<{ type: string; value: string }> = [];
    if (payload.text) {
      content.push({ type: 'text/plain', value: payload.text });
    }
    content.push({ type: 'text/html', value: payload.html });

    const response = await fetch(SENDGRID_MAIL_SEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: payload.to }] }],
        from: { email: from, name: SENDER_NAME },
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
