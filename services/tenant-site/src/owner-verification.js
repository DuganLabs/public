import { envMailer, mailerReady } from '@duganlabs/greenput/mailer';
import { ownerVerificationMessage } from '@duganlabs/greenput/email-template';
import { suppressionCheckedMailer } from '@duganlabs/greenput/site';

// A private service for the API's reserved, single-use request only. This
// Worker independently pins the recipient and cannot accept message content.
export const OwnerVerification = {
  async fetch(request, env) {
    const denied = () => new Response(null, { status: 403 });
    if (request.method !== 'POST' || request.url !== 'https://owner.internal/verify' ||
        !env.OWNER_EMAIL_SCOPE || !mailerReady(env) || env.EMAIL_FROM !== 'hello@notify.greenput.com') return denied();
    try {
      const scope = JSON.parse(env.OWNER_EMAIL_SCOPE);
      const input = await request.json();
      const { approvalId, email, code } = input;
      if (Object.keys(input).sort().join() !== 'approvalId,code,email' ||
          typeof approvalId !== 'string' || !approvalId || approvalId !== scope.approvalId ||
          !Number.isSafeInteger(scope.expiresAt) || scope.expiresAt < Date.now() + 900000 ||
          typeof email !== 'string' || typeof code !== 'string') return denied();
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
      const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      if (hash !== scope.emailSha256) return denied();
      const result = await suppressionCheckedMailer(env, envMailer(env, 'GreenPut')).send({
        to: email, ...ownerVerificationMessage(code), kind: 'transactional',
      });
      if (!result.success || typeof result.messageId !== 'string' || !result.messageId.trim()) return denied();
      return new Response(null, { status: 204 });
    } catch {
      return denied();
    }
  },
};
