/**
 * Shared form-field wrapper: associates a visible `<label>` with its input
 * via `for`/`id` (or wraps the input in the label when no id is available)
 * so every control has an accessible name. Every route's `[data-bn-field]`
 * div should be built through this helper instead of pairing a bare
 * sibling `<label>` with an unrelated input.
 */

import { el } from '../../lib/dom.js';
import { bindPhoneInput } from '@greenput/shared/utils';

let uid = 0;

export const INVALID_PHONE_HELP =
  'Enter a complete phone number. For an international number, include + and the country code.';

export function field(
  label: string,
  input: HTMLElement,
  id?: string,
): HTMLElement {
  const inputId = id || input.id || `field-${(uid += 1)}`;
  input.id = inputId;
  if (input instanceof HTMLInputElement && input.type === 'tel') {
    if (!input.autocomplete) input.autocomplete = 'tel';
    bindPhoneInput(input);
  }
  return el(
    'div',
    { 'data-bn-field': '' },
    el('label', { for: inputId }, label),
    input,
  );
}

/** Focus an enhanced BaseNative field's interactive face, or its native fallback. */
export function focusField(input: HTMLElement | undefined): void {
  if (!input) return;
  const trigger =
    input.hasAttribute('data-bn-picker-control') &&
    input.parentElement?.querySelector<HTMLElement>(
      ':scope > button[data-bn-picker-trigger]',
    );
  (trigger || input).focus();
}
