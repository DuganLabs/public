/**
 * `<gp-phone-verify>` — Onboarding U.S. mobile phone verification Web Component.
 *
 * Compliance & UX invariants:
 * - Renders an **unchecked-by-default** `<input type="checkbox">` for SMS OTP
 *   consent, strictly separate from general Terms of Service acceptance, with
 *   explicit Twilio Verify one-time verification consent copy and links to
 *   `/privacy` and `/terms`.
 * - Single numeric `<input type="text" inputmode="numeric" autocomplete="one-time-code">`
 *   with format hint visually above the field (`aria-describedby`), plus
 *   WebOTP (`OTPCredential`) progressive enhancement managed by an
 *   `AbortController` and `form.requestSubmit()`.
 * - Dispatches `gp-phone-verified` with `{ phone, verifiedAt }` once Twilio
 *   Verify approves the 6-digit code so onboarding can trigger WebAuthn
 *   Conditional Create.
 */

import type { ApiClient } from '@basenative/fetch';
import { adoptSheet, defineSheet } from '../styles/sheet.js';

const PHONE_VERIFY_SHEET = defineSheet(`
@layer components {
  gp-phone-verify {
    display: grid;
    gap: var(--gp-space-3);
    padding: var(--gp-space-4);
    border: 1px solid var(--gp-rule);
    border-radius: var(--gp-radius-md);
    background: var(--gp-surface-sunk);
  }
  gp-phone-verify fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    display: grid;
    gap: var(--gp-space-3);
  }
  gp-phone-verify legend {
    font-weight: var(--gp-weight-bold);
    font-size: var(--gp-text-base);
    color: var(--gp-text-strong);
    padding: 0;
    margin-block-end: var(--gp-space-1);
  }
  gp-phone-verify form {
    display: grid;
    gap: var(--gp-space-3);
  }
  gp-phone-verify [data-gp-field] {
    display: grid;
    gap: var(--gp-space-1);
  }
  gp-phone-verify [data-gp-consent] {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: start;
    gap: var(--gp-space-2);
    font-size: var(--gp-text-sm);
    line-height: 1.45;
    color: var(--gp-text);
    cursor: pointer;
  }
  gp-phone-verify [data-gp-consent] input[type='checkbox'] {
    margin-block-start: 0.2rem;
    inline-size: 1.125rem;
    block-size: 1.125rem;
    accent-color: var(--gp-primary);
  }
  gp-phone-verify [data-gp-hint] {
    margin: 0;
    font-size: var(--gp-text-sm);
    color: var(--gp-text-muted);
  }
  gp-phone-verify [data-gp-status] {
    margin: 0;
    font-size: var(--gp-text-sm);
    padding: var(--gp-space-2) var(--gp-space-3);
    border-radius: var(--gp-radius-sm);
  }
  gp-phone-verify [data-gp-status][data-tone='error'] {
    background: var(--gp-dead-bg);
    color: var(--gp-dead-ink);
  }
  gp-phone-verify [data-gp-status][data-tone='ok'] {
    background: var(--gp-good-bg);
    color: var(--gp-success);
  }
  gp-phone-verify [hidden] {
    display: none;
  }
}
`);

export interface PhoneVerifiedDetail {
  readonly phone: string;
  readonly verifiedAt: string;
}

declare global {
  interface HTMLElementEventMap {
    'gp-phone-verified': CustomEvent<PhoneVerifiedDetail>;
  }
}

interface StartVerifyResponse {
  readonly data: {
    readonly status: string;
    readonly phone: string;
  };
}

interface CheckVerifyResponse {
  readonly data: {
    readonly verified: boolean;
    readonly phone: string;
    readonly verifiedAt: string;
  };
}

interface OtpCredentialResult extends Credential {
  readonly code?: string;
}

/** Normalize a 10-digit U.S. mobile number (or 11-digit leading 1) to E.164. */
export function normalizeUsMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const ten =
    digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(ten)) return null;
  return `+1${ten}`;
}

export class GpPhoneVerifyElement extends HTMLElement {
  private _api: ApiClient | null = null;
  private _privacyHref = 'https://greenput.com/privacy';
  private _termsHref = 'https://greenput.com/terms';
  private _rendered = false;
  private _phase: 'phone' | 'code' | 'verified' = 'phone';
  private _pendingPhone = '';
  private _otpAbort: AbortController | null = null;

  private _phoneForm: HTMLFormElement | null = null;
  private _phoneInput: HTMLInputElement | null = null;
  private _termsCheckbox: HTMLInputElement | null = null;
  private _smsCheckbox: HTMLInputElement | null = null;
  private _sendButton: HTMLButtonElement | null = null;

  private _otpForm: HTMLFormElement | null = null;
  private _otpInput: HTMLInputElement | null = null;
  private _verifyButton: HTMLButtonElement | null = null;
  private _changePhoneButton: HTMLButtonElement | null = null;

  private _statusOutput: HTMLOutputElement | null = null;

  set api(client: ApiClient | null) {
    this._api = client;
  }

  get api(): ApiClient | null {
    return this._api;
  }

  connectedCallback(): void {
    adoptSheet(PHONE_VERIFY_SHEET);
    const privacyAttr = this.getAttribute('privacy-href');
    if (privacyAttr) this._privacyHref = privacyAttr;
    const termsAttr = this.getAttribute('terms-href');
    if (termsAttr) this._termsHref = termsAttr;

    if (!this._rendered) {
      this._render();
      this._rendered = true;
    }
    this._syncState();
  }

  disconnectedCallback(): void {
    this._abortWebOtp();
  }

  private _abortWebOtp(): void {
    if (this._otpAbort) {
      this._otpAbort.abort();
      this._otpAbort = null;
    }
  }

  private _render(): void {
    const section = document.createElement('section');
    section.setAttribute('aria-labelledby', 'gp-phone-verify-heading');

    const heading = document.createElement('h3');
    heading.id = 'gp-phone-verify-heading';
    heading.textContent = 'Verify your U.S. mobile number';

    const intro = document.createElement('p');
    intro.dataset['gpHint'] = '';
    intro.textContent =
      'One unique U.S. mobile number per account prevents duplicate or automated signups. SMS is used strictly for this one-time verification code.';

    // ── Step A: Phone & explicit SMS OTP opt-in form ─────────────────────
    const phoneForm = document.createElement('form');
    phoneForm.noValidate = true;
    phoneForm.dataset['testid'] = 'phone-verify-start-form';

    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'Phone number and SMS verification consent';

    const phoneWrap = document.createElement('label');
    phoneWrap.dataset['gpField'] = '';
    phoneWrap.htmlFor = 'gp-verify-phone';
    phoneWrap.textContent = 'U.S. mobile number';

    const phoneHint = document.createElement('p');
    phoneHint.id = 'gp-verify-phone-hint';
    phoneHint.dataset['gpHint'] = '';
    phoneHint.textContent =
      'Enter a 10-digit U.S. mobile number (e.g., (949) 555-0199).';

    const phoneInput = document.createElement('input');
    phoneInput.id = 'gp-verify-phone';
    phoneInput.name = 'phone';
    phoneInput.type = 'tel';
    phoneInput.inputMode = 'tel';
    phoneInput.autocomplete = 'tel-national';
    phoneInput.placeholder = '(949) 555-0199';
    phoneInput.required = true;
    phoneInput.setAttribute('aria-describedby', 'gp-verify-phone-hint');
    phoneInput.setAttribute('data-bn-input', '');
    phoneInput.dataset['testid'] = 'onboarding-verify-phone';
    phoneWrap.append(phoneHint, phoneInput);

    // Checkbox 1: General Terms acceptance (separate from SMS OTP consent)
    const termsLabel = document.createElement('label');
    termsLabel.dataset['gpConsent'] = '';
    const termsCheckbox = document.createElement('input');
    termsCheckbox.type = 'checkbox';
    termsCheckbox.name = 'termsAccepted';
    termsCheckbox.checked = false;
    termsCheckbox.dataset['testid'] = 'onboarding-terms-checkbox';
    const termsCopy = document.createElement('p');
    termsCopy.style.margin = '0';
    termsCopy.append(
      'I agree to the GreenPut ',
      this._makeLink(this._termsHref, 'Terms of Service'),
      ' and ',
      this._makeLink(this._privacyHref, 'Privacy Policy'),
      '.',
    );
    termsLabel.append(termsCheckbox, termsCopy);

    // Checkbox 2: Unchecked-by-default SMS OTP opt-in consent (strictly separate)
    const smsLabel = document.createElement('label');
    smsLabel.dataset['gpConsent'] = '';
    const smsCheckbox = document.createElement('input');
    smsCheckbox.type = 'checkbox';
    smsCheckbox.name = 'smsOtpConsent';
    smsCheckbox.checked = false;
    smsCheckbox.required = true;
    smsCheckbox.dataset['testid'] = 'onboarding-sms-otp-consent';
    const smsCopy = document.createElement('p');
    smsCopy.style.margin = '0';
    smsCopy.append(
      'I consent to receive a one-time SMS verification code from GreenPut at this mobile number to verify my account. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not a condition of purchase. Review our ',
      this._makeLink(this._privacyHref, 'Privacy Policy'),
      ' and ',
      this._makeLink(this._termsHref, 'Terms of Service'),
      '.',
    );
    smsLabel.append(smsCheckbox, smsCopy);

    const sendButton = document.createElement('button');
    sendButton.type = 'submit';
    sendButton.setAttribute('data-bn-button', '');
    sendButton.setAttribute('data-bn-variant', 'secondary');
    sendButton.dataset['testid'] = 'onboarding-send-otp';
    sendButton.textContent = 'Send verification code';

    fieldset.append(legend, phoneWrap, termsLabel, smsLabel, sendButton);
    phoneForm.append(fieldset);

    // ── Step B: 6-digit SMS OTP check form (MWG sms-otp-form compliant) ──
    const otpForm = document.createElement('form');
    otpForm.hidden = true;
    otpForm.dataset['testid'] = 'phone-verify-check-form';

    const otpFieldset = document.createElement('fieldset');
    const otpLegend = document.createElement('legend');
    otpLegend.textContent = 'Enter your 6-digit verification code';

    // Format hint visually ABOVE the input, linked via aria-describedby.
    const otpHint = document.createElement('p');
    otpHint.id = 'gp-otp-format-hint';
    otpHint.dataset['gpHint'] = '';
    otpHint.textContent =
      'Enter the 6-digit code sent via SMS. Codes expire after 10 minutes.';

    const otpLabel = document.createElement('label');
    otpLabel.dataset['gpField'] = '';
    otpLabel.htmlFor = 'gp-verify-otp-code';
    otpLabel.textContent = 'Verification code';

    const otpInput = document.createElement('input');
    otpInput.id = 'gp-verify-otp-code';
    otpInput.name = 'otp';
    otpInput.type = 'text';
    otpInput.inputMode = 'numeric';
    otpInput.autocomplete = 'one-time-code';
    otpInput.pattern = '\\d{6}';
    otpInput.maxLength = 6;
    otpInput.required = true;
    otpInput.setAttribute('aria-describedby', 'gp-otp-format-hint');
    otpInput.setAttribute('data-bn-input', '');
    otpInput.dataset['testid'] = 'onboarding-otp-code';
    otpLabel.append(otpInput);

    const verifyButton = document.createElement('button');
    verifyButton.type = 'submit';
    verifyButton.setAttribute('data-bn-button', '');
    verifyButton.setAttribute('data-bn-variant', 'primary');
    verifyButton.dataset['testid'] = 'onboarding-verify-otp';
    verifyButton.textContent = 'Verify phone number';

    const changePhoneButton = document.createElement('button');
    changePhoneButton.type = 'button';
    changePhoneButton.setAttribute('data-bn-button', '');
    changePhoneButton.setAttribute('data-bn-variant', 'secondary');
    changePhoneButton.dataset['testid'] = 'onboarding-change-phone';
    changePhoneButton.textContent = 'Use a different number';

    otpFieldset.append(
      otpLegend,
      otpHint,
      otpLabel,
      verifyButton,
      changePhoneButton,
    );
    otpForm.append(otpFieldset);

    const statusOutput = document.createElement('output');
    statusOutput.dataset['gpStatus'] = '';
    statusOutput.dataset['testid'] = 'onboarding-phone-status';
    statusOutput.setAttribute('role', 'status');
    statusOutput.hidden = true;

    section.append(heading, intro, phoneForm, otpForm, statusOutput);
    this.replaceChildren(section);

    this._phoneForm = phoneForm;
    this._phoneInput = phoneInput;
    this._termsCheckbox = termsCheckbox;
    this._smsCheckbox = smsCheckbox;
    this._sendButton = sendButton;
    this._otpForm = otpForm;
    this._otpInput = otpInput;
    this._verifyButton = verifyButton;
    this._changePhoneButton = changePhoneButton;
    this._statusOutput = statusOutput;

    const onInputChange = (): void => this._syncState();
    phoneInput.addEventListener('input', onInputChange);
    termsCheckbox.addEventListener('change', onInputChange);
    smsCheckbox.addEventListener('change', onInputChange);
    otpInput.addEventListener('input', () => {
      otpInput.value = otpInput.value.replace(/\D/g, '').slice(0, 6);
      this._syncState();
    });

    phoneForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void this._handleStart();
    });

    otpForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this._abortWebOtp();
      void this._handleCheck();
    });

    changePhoneButton.addEventListener('click', () => {
      this._abortWebOtp();
      this._phase = 'phone';
      this._setStatus(null);
      this._syncState();
      this._phoneInput?.focus();
    });
  }

  private _makeLink(href: string, label: string): HTMLAnchorElement {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = label;
    return a;
  }

  private _setStatus(
    message: string | null,
    tone: 'ok' | 'error' = 'ok',
  ): void {
    const out = this._statusOutput;
    if (!out) return;
    if (!message) {
      out.textContent = '';
      out.hidden = true;
      delete out.dataset['tone'];
      return;
    }
    out.textContent = message;
    out.dataset['tone'] = tone;
    out.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    out.hidden = false;
  }

  private _syncState(): void {
    if (
      !this._phoneForm ||
      !this._otpForm ||
      !this._sendButton ||
      !this._verifyButton ||
      !this._phoneInput ||
      !this._smsCheckbox ||
      !this._otpInput
    ) {
      return;
    }

    this._phoneForm.hidden = this._phase !== 'phone';
    this._otpForm.hidden = this._phase !== 'code';

    const normalized = normalizeUsMobile(this._phoneInput.value);
    this._sendButton.disabled = !(
      normalized !== null && this._smsCheckbox.checked
    );
    this._verifyButton.disabled = !/^\d{6}$/.test(this._otpInput.value);
  }

  private _startWebOtp(): void {
    if (
      typeof window === 'undefined' ||
      !('OTPCredential' in window) ||
      !navigator.credentials
    ) {
      return;
    }
    this._abortWebOtp();
    const ac = new AbortController();
    this._otpAbort = ac;

    const getOptions: CredentialRequestOptions & {
      otp: { transport: string[] };
    } = {
      otp: { transport: ['sms'] },
      signal: ac.signal,
    };

    navigator.credentials
      .get(getOptions)
      .then((cred) => {
        const otp = cred as OtpCredentialResult | null;
        if (otp?.code && this._otpInput && this._otpForm) {
          this._otpInput.value = otp.code.replace(/\D/g, '').slice(0, 6);
          this._syncState();
          this._otpForm.requestSubmit();
        }
      })
      .catch(() => {
        // Silent fallback: user enters the 6-digit code manually.
      });
  }

  private async _handleStart(): Promise<void> {
    if (
      !this._api ||
      !this._phoneInput ||
      !this._smsCheckbox ||
      !this._sendButton
    ) {
      return;
    }
    const phone = normalizeUsMobile(this._phoneInput.value);
    if (!phone) {
      this._setStatus('Enter a valid 10-digit U.S. mobile number.', 'error');
      return;
    }
    if (!this._smsCheckbox.checked) {
      this._setStatus(
        'Please check the SMS verification consent box before requesting a code.',
        'error',
      );
      return;
    }

    this._sendButton.disabled = true;
    this._setStatus(null);
    try {
      const res = await this._api.post<StartVerifyResponse>(
        '/api/auth/otp/verify/start',
        {
          phone,
          smsOtpConsent: true,
          termsAccepted: this._termsCheckbox?.checked ?? false,
        },
      );
      this._pendingPhone = res.data.phone ?? phone;
      this._phase = 'code';
      this._setStatus(`Verification code sent to ${this._pendingPhone}.`, 'ok');
      this._syncState();
      this._otpInput?.focus();
      this._startWebOtp();
    } catch (err) {
      this._setStatus(
        err instanceof Error && err.message
          ? err.message
          : 'Could not send verification code. Please try again.',
        'error',
      );
    } finally {
      this._syncState();
    }
  }

  private async _handleCheck(): Promise<void> {
    if (!this._api || !this._otpInput || !this._verifyButton) return;
    const code = this._otpInput.value.trim();
    if (!/^\d{6}$/.test(code)) {
      this._setStatus('Enter the 6-digit numeric verification code.', 'error');
      return;
    }

    this._verifyButton.disabled = true;
    this._setStatus(null);
    try {
      const res = await this._api.post<CheckVerifyResponse>(
        '/api/auth/otp/verify/check',
        {
          phone: this._pendingPhone,
          code,
        },
      );
      this._phase = 'verified';
      this._setStatus(`Mobile number ${res.data.phone} verified.`, 'ok');
      this._syncState();
      this.dispatchEvent(
        new CustomEvent<PhoneVerifiedDetail>('gp-phone-verified', {
          bubbles: true,
          detail: {
            phone: res.data.phone,
            verifiedAt: res.data.verifiedAt,
          },
        }),
      );
    } catch (err) {
      this._setStatus(
        err instanceof Error && err.message
          ? err.message
          : 'Verification code was not accepted. Check the digits and try again.',
        'error',
      );
    } finally {
      this._syncState();
    }
  }
}

export function registerPhoneVerifyElement(): void {
  if (
    typeof customElements !== 'undefined' &&
    !customElements.get('gp-phone-verify')
  ) {
    customElements.define('gp-phone-verify', GpPhoneVerifyElement);
  }
}
