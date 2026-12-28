// BaseNative member-facing enrollment and review forms. The product decides
// what actions are authorized; this renderer does not know membership data.
import { html } from './escape.js';
import { bnButton, bnCard, bnField } from './components.js';
import { layout } from './render.js';

export function membershipForm(c, { nonce, title, description, path, forms = [], links = [], csrf, notice }) {
  const hidden = (name, value) => bnField({type: 'hidden', name, value});
  const sections = forms.map(({action = path, command, proof, fields = [], button, variant}, n) => {
    if (proof ? action !== 'https://play.t4bs.com/api/session/claim' : action !== path || !csrf || !command) throw new TypeError('Unexpected form destination');
    return html`<form method="post" class="auth-form" action="${action}" aria-label="${button}" autocomplete="off">
      ${proof ? hidden('proof', proof) : html`${hidden('csrf', csrf)}${hidden('command', command)}`}
      ${fields.map((field, i) => bnField({id: 'member-' + n + '-' + i, required: true, autocomplete: 'off', ...field}))}
      ${bnButton({type: 'submit', label: button, variant: variant ?? 'primary'})}
    </form>`;
  });
  const body = html`<main id="main" tabindex="-1" class="center">${bnCard({variant: 'default', title, titleLevel: 1, subtitle: description,
    content: html`${notice ? html`<p role="status">${notice}</p>` : ''}${sections}${links.map(link => bnButton({href: link.href, label: link.label, variant: 'quiet'}))}`,
  })}</main>`;
  return layout(c, {nonce, title, description, path, body, noindex: true});
}
