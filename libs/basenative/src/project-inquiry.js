import { html } from './escape.js';
import { bnButton, bnField } from './components.js';
import { bnWorkspaceSection } from './workspace-section.js';

// A dedicated, host-pinned destination, separate from the email signup.
// There is no editable action, consent purpose or alternate submission path.
export function bnProjectInquiry({ action, title, csrf, version, digest, policy, siteKey, nonce }) {
  if (!/^\/inquiries\/[a-z0-9-]+$/.test(action) || !siteKey || !csrf || !nonce) throw new TypeError('Invalid inquiry');
  return bnWorkspaceSection(title, html`
    <p>Ask a professional question about this project. All fields are required. Leave out confidential details.</p>
    <form method="post" action="${action}" aria-label="Project inquiry">
      ${Object.entries({ csrf, version, digest, consent_version: policy.version })
        .map(([name, value]) => bnField({ name, type: 'hidden', value }))}
      ${bnField({
        id: 'inquiry-email', name: 'email', type: 'email', required: true, maxlength: 254,
        label: 'Email address', autocomplete: 'email', inputmode: 'email', autocorrect: 'off',
        autocapitalize: 'none', spellcheck: false, enterkeyhint: 'next',
      })}
      ${bnField({
        id: 'inquiry-question', name: 'question', multiline: true, rows: 5, required: true,
        label: 'Your question', maxlength: policy.questionLimit, hint: 'Up to ' + policy.questionLimit + ' characters.',
      })}
      ${bnField({
        id: 'inquiry-consent', name: 'consent', type: 'checkbox', value: 'yes', required: true,
        label: policy.statement,
      })}
      <p>No newsletter signup or account is created. No automatic email is sent. <a href="/privacy">Privacy policy</a></p>
      <noscript><p>Turn on JavaScript to complete the required bot check.</p></noscript>
      <div class="cf-turnstile" data-sitekey="${siteKey}" data-size="flexible" data-action="project_inquiry"></div>
      ${bnButton({ type: 'submit', label: 'Submit for review', variant: 'primary' })}
    </form>
    <script nonce="${nonce}" src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`);
}

