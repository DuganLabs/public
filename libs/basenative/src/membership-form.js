// BaseNative member-facing enrollment and review forms. The product decides
// what actions are authorized; this renderer does not know membership data.
import { html } from './escape.js';
import { bnButton, bnCard, bnField, bnGroupedList } from './components.js';
import { layout } from './render.js';

export function membershipForm(c, { nonce, title, description, path, forms = [], links = [], csrf, notice, rows = [], listHeading, code, picker = false }) {
  const hidden = (name, value) => bnField({type: 'hidden', name, value});
  const sections = forms.map(({action = path, command, proof, fields = [], button, variant}, n) => {
    if (proof ? !['https://play.t4bs.com/api/session/claim','https://account.t4bs.com/api/session/claim'].includes(action) : action !== path || !csrf || !command) throw new TypeError('Unexpected form destination');
    return html`<form method="post" class="auth-form" action="${action}" aria-label="${button}" autocomplete="off">
      ${proof ? hidden('proof', proof) : html`${hidden('csrf', csrf)}${hidden('command', command)}`}
      ${fields.map((field, i) => bnField({id: 'member-' + n + '-' + i, required: true, autocomplete: 'off', ...field}))}
      ${bnButton({type: 'submit', label: button, variant: variant ?? 'primary'})}
    </form>`;
  });
  const body = html`<main id="main" tabindex="-1" class="center">${bnCard({variant: 'default', title, titleLevel: 1, subtitle: description,
    content: html`${notice ? html`<p role="status">${notice}</p>` : ''}${typeof code === 'string' ? html`<p role="status"><code>${code.match(/.{1,8}/g).map((chunk,index) => html`${index ? html`<wbr>` : ''}${chunk}`)}</code></p>` : ''}${listHeading ? bnGroupedList({ heading: listHeading, ariaLabel: listHeading, items: rows }) : ''}${sections}${links.map(link => bnButton({href: link.href, label: link.label, variant: 'quiet'}))}`,
  })}</main>`;
  return layout(c, {nonce, title, description, path, body, noindex: true, picker});
}
