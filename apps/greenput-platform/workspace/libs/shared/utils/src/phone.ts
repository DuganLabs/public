import {
  bindPhoneInput,
  formatPhoneNumber,
  normalizePhoneNumber,
  phoneInputSource,
} from '../../../../../../../libs/basenative/src/phone-input.js';

export { bindPhoneInput, phoneInputSource };

/**
 * Strip non-digits from a phone string. Prepend +1 if it's a US 10-digit number.
 */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');

  if (digits.length === 0) {
    return '';
  }

  // Already has country code (11 digits starting with 1)
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+${digits}`;
  }

  // US 10-digit number
  if (digits.length === 10) {
    return `+1${digits}`;
  }

  // Return digits as-is for non-standard lengths
  return digits;
}

/** The canonical destination used by both the UI and the recovery Worker. */
export const toE164 = normalizePhoneNumber;

/** An empty contact field may be saved without a phone number. */
export function optionalE164(raw: string): string | null {
  return raw.trim() ? toE164(raw) : '';
}

/** Onboarding currently verifies only NANP numbers with a valid area and exchange. */
export function normalizeUsMobile(raw: string): string | null {
  const phone = toE164(raw);
  return phone && /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone) ? phone : null;
}

/**
 * Mask a phone number down to what is safe to show its owner: the last four
 * digits — enough to recognise a number you already know, not enough to dial
 * one you do not. Recovery numbers are never returned in full by the API.
 *
 *   maskPhone('+19495550187') → '••• ••• 0187'
 */
export function maskPhone(phone: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 4) return '•••';
  return `••• ••• ${digits.slice(-4)}`;
}

/** Format valid phone values for display, preserving legacy strings verbatim. */
export function formatPhone(phone: string): string {
  const canonical = normalizePhoneNumber(phone);
  return canonical?.startsWith('+1')
    ? formatPhoneNumber(canonical.slice(2))
    : phone;
}
