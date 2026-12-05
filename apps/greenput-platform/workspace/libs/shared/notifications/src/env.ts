/// <reference types="@cloudflare/workers-types" />

/**
 * The slice of a Worker's bindings the notification lib needs. Any Worker
 * with a D1 binding can dispatch (apps/api and apps/marketing both do).
 * EMAIL_FROM, the EMAIL binding and the TWILIO_* secrets are optional. Email
 * needs EMAIL_FROM plus the EMAIL binding (or SENDGRID_API_KEY); without it a
 * send fails and is logged as failed, never as sent.
 */
export interface NotificationEnv {
  DB: D1Database;
  EMAIL_FROM?: string;
  /**
   * Cloudflare Email Sending `send_email` binding (no API key). Declared in
   * wrangler.toml as [[send_email]] name = "EMAIL". Preferred over SendGrid.
   */
  EMAIL?: SendEmail;
  SENDGRID_API_KEY?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_API_KEY_SID?: string;
  TWILIO_API_KEY_SECRET?: string;
  TWILIO_VERIFY_SERVICE_SID?: string;
  TWILIO_FROM_NUMBER?: string;
}
