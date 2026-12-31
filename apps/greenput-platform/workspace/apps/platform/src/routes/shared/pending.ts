import { el } from '../../lib/dom.js';

/** Keep the original button and its focus target as its action changes state. */
export function bindPendingButton(
  button: HTMLButtonElement,
  pendingLabel: string,
  { iconOnly = false } = {},
) {
  const idle = button.textContent ?? '';
  const label = el('span', { 'data-bn-action-label': '' }, idle);
  const spinner = el(
    'span',
    { 'data-bn': 'spinner', 'data-size': 'sm', 'aria-hidden': 'true' },
    el('span'),
  );
  if (iconOnly) {
    const icon = button.firstElementChild;
    const accessibleName = button.getAttribute('aria-label') ?? '';
    return (busy: boolean): void => {
      button.disabled = busy;
      if (busy === button.hasAttribute('aria-busy')) return;
      if (busy) button.setAttribute('aria-busy', 'true');
      else button.removeAttribute('aria-busy');
      button.setAttribute('aria-label', busy ? pendingLabel : accessibleName);
      button.replaceChildren(...(busy ? [spinner] : icon ? [icon] : []));
    };
  }
  button.replaceChildren(label);
  button.setAttribute('data-bn-action-size', pendingLabel);
  return (busy: boolean): void => {
    button.disabled = busy;
    if (busy === button.hasAttribute('aria-busy')) return;
    button.setAttribute('data-bn-action-size', busy ? idle : pendingLabel);
    if (busy) {
      button.setAttribute('aria-busy', 'true');
      label.replaceChildren(spinner, pendingLabel);
    } else {
      button.removeAttribute('aria-busy');
      label.textContent = idle;
    }
  };
}
