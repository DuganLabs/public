/**
 * A native tel field keeps its displayed value and submits it normally.
 * Call normalizePhoneNumber separately where a canonical value is required.
 * Keep this factory self-contained for pages that embed the same code in a
 * nonce-bearing script.
 */
function createPhoneInput() {
  // Method shorthand keeps function names local when a bundler preserves names.
  const behavior = {
    /** @param {string} value */
    parts(value) {
      const text = value.trim();
      if (!/^\+?[0-9 ()\u00a0\u202f.-]*$/.test(text)) return null;
      return { digits: text.replace(/\D/g, ''), international: text.startsWith('+') };
    },

    /** @param {string} value @param {{ country?: string }} [options] */
    normalizePhoneNumber(value, { country = 'US' } = {}) {
      const parsed = behavior.parts(value);
      if (!parsed) return null;
      const { digits, international } = parsed;
      if (international && !digits.startsWith('1')) {
        if (value.includes('(0)')) return null;
        return /^[2-9][0-9]{6,14}$/.test(digits) ? '+' + digits : null;
      }
      if (!international && country !== 'US') return null;
      const hasPrefix = international || (digits.length === 11 && digits.startsWith('1'));
      const national = hasPrefix ? digits.slice(1) : digits;
      return /^[2-9][0-9]{9}$/.test(national) ? '+1' + national : null;
    },

    /** @param {string} value @param {{ country?: string }} [options] */
    formatPhoneNumber(value, { country = 'US' } = {}) {
      const parsed = behavior.parts(value);
      if (country !== 'US' || !parsed) return value;
      const { digits, international } = parsed;
      if (international && !digits.startsWith('1')) return value;
      const hasPrefix = international || (digits.length === 11 && digits.startsWith('1'));
      const national = hasPrefix ? digits.slice(1) : digits;
      if (!national.length || national.length > 10) return value;
      const prefix = hasPrefix ? '+1 ' : '';
      const area = '(' + national.slice(0, 3);
      if (national.length <= 3) return prefix + area;
      const exchange = national.slice(3, 6);
      const line = national.slice(6);
      return prefix + area + ') ' + exchange + (line ? '-' + line : '');
    },

    /** @param {string} value @param {number} offset */
    digitCount(value, offset) {
      return (value.slice(0, offset).match(/[0-9]/g) ?? []).length;
    },

    /** @param {string} value @param {number} digits */
    digitOffset(value, digits) {
      if (!digits) return 0;
      const matches = [...value.matchAll(/[0-9]/g)];
      return (matches[digits - 1]?.index ?? value.length - 1) + 1;
    },

    /**
     * Enhance an explicitly opted-in tel control. It never dispatches events
     * or drops unsupported digits, extensions, or international numbers.
     * @param {HTMLInputElement} input
     * @param {{ country?: string, formatInitial?: boolean, onReset?: (value: string) => void }} [options]
     */
    bindPhoneInput(input, { country = 'US', formatInitial = true, onReset } = {}) {
      if (input.type !== 'tel' || country !== 'US') return () => {};
      let composing = false;
      /** @type {{ value: string, cursor: number } | null} */
      let beforeEdit = null;
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let resetTimer;

      const handlers = {
        /** @param {Event} event */
        beforeInput(event) {
          const edit = /** @type {InputEvent} */ (event);
          const cursor = input.selectionStart;
          // Limit individual keystrokes only. Preserve the full contents of
          // pasted/autofilled numbers so validation can reject excess digits.
          if (edit.inputType === 'insertText' && edit.cancelable && !composing && !edit.isComposing
            && !input.disabled && !input.readOnly && cursor !== null && input.selectionEnd !== null
            && /^[0-9]$/.test(edit.data ?? '')) {
            const next = behavior.parts(input.value.slice(0, cursor) + edit.data + input.value.slice(input.selectionEnd));
            if (next) {
              const limit = next.digits.startsWith('1') ? 11 : next.international ? 15 : 10;
              if (next.digits.length > limit && next.digits.length > behavior.digitCount(input.value, input.value.length)) {
                beforeEdit = null;
                edit.preventDefault();
                return;
              }
            }
          }
          beforeEdit = !composing && !edit.isComposing && cursor !== null
            && cursor === input.selectionEnd && /^deleteContent(?:Backward|Forward)$/.test(edit.inputType)
            ? { value: input.value, cursor }
            : null;
        },

        /** @param {Event} [event] */
        refresh(event) {
          const previous = beforeEdit;
          beforeEdit = null;
          const edit = /** @type {InputEvent | undefined} */ (event);
          if (input.type !== 'tel' || composing || edit?.isComposing || /^history/.test(edit?.inputType ?? '')) return;
          let value = input.value;
          let start = behavior.digitCount(value, input.selectionStart ?? value.length);
          let end = behavior.digitCount(value, input.selectionEnd ?? value.length);

          // When Delete or Backspace removes only a separator we inserted,
          // remove the neighboring digit instead of restoring that separator.
          if (previous && value !== previous.value
            && /^(?:\+1 )?\([0-9]{1,3}(?:\) [0-9]{1,3}(?:-[0-9]{1,4})?)?$/.test(previous.value)
            && behavior.digitCount(value, value.length) === behavior.digitCount(previous.value, previous.value.length)) {
            const caretDigit = behavior.digitCount(previous.value, previous.cursor);
            const backward = edit?.inputType === 'deleteContentBackward';
            const index = caretDigit - (backward ? 1 : 0);
            const matches = [...value.matchAll(/[0-9]/g)];
            const target = matches[index]?.index;
            const countryDigits = value.trimStart().startsWith('+1') ? 1 : 0;
            if (target !== undefined && index >= countryDigits) {
              value = value.slice(0, target) + value.slice(target + 1);
              start = end = index;
            }
          }

          const formatted = previous && value === '(' ? '' : behavior.formatPhoneNumber(value, { country });
          if (formatted === input.value) return;
          const direction = input.selectionDirection ?? 'none';
          input.value = formatted;
          input.setSelectionRange(behavior.digitOffset(formatted, start), behavior.digitOffset(formatted, end), direction);
        },

        startComposition() {
          composing = true;
          beforeEdit = null;
        },
        endComposition() {
          composing = false;
          handlers.refresh();
        },
        /** @param {Event} event */
        reset(event) {
          clearTimeout(resetTimer);
          // A trusted click can run microtasks before the native reset action.
          resetTimer = setTimeout(() => {
            if (event.defaultPrevented) return;
            composing = false;
            handlers.refresh();
            onReset?.(input.value);
          }, 0);
        },
      };

      // Capture before ordinary form listeners read the displayed value.
      input.addEventListener('beforeinput', handlers.beforeInput, true);
      input.addEventListener('input', handlers.refresh, true);
      input.addEventListener('compositionstart', handlers.startComposition, true);
      input.addEventListener('compositionend', handlers.endComposition, true);
      const form = input.form;
      form?.addEventListener('reset', handlers.reset);
      input.addEventListener('change', handlers.refresh);
      if (formatInitial) handlers.refresh();
      return () => {
        clearTimeout(resetTimer);
        form?.removeEventListener('reset', handlers.reset);
        input.removeEventListener('change', handlers.refresh);
        input.removeEventListener('beforeinput', handlers.beforeInput, true);
        input.removeEventListener('input', handlers.refresh, true);
        input.removeEventListener('compositionstart', handlers.startComposition, true);
        input.removeEventListener('compositionend', handlers.endComposition, true);
      };
    },
  };
  return behavior;
}

export const { bindPhoneInput, formatPhoneNumber, normalizePhoneNumber } = createPhoneInput();
export const phoneInputSource =
  'const {bindPhoneInput,formatPhoneNumber,normalizePhoneNumber}=(' + createPhoneInput.toString() + ')();';
