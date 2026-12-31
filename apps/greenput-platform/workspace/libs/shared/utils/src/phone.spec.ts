import { describe, it, expect } from 'vitest';
import { normalizePhone, formatPhone, toE164, maskPhone } from './phone';

describe('normalizePhone', () => {
  it('strips non-digit characters', () => {
    expect(normalizePhone('(555) 123-4567')).toBe('+15551234567');
  });

  it('prepends +1 for 10-digit US numbers', () => {
    expect(normalizePhone('5551234567')).toBe('+15551234567');
  });

  it('handles 11-digit numbers starting with 1', () => {
    expect(normalizePhone('15551234567')).toBe('+15551234567');
  });

  it('handles +1 prefix already present', () => {
    expect(normalizePhone('+15551234567')).toBe('+15551234567');
  });

  it('returns empty string for empty input', () => {
    expect(normalizePhone('')).toBe('');
  });

  it('returns empty string for non-digit input', () => {
    expect(normalizePhone('abc')).toBe('');
  });

  it('returns digits as-is for non-standard lengths', () => {
    expect(normalizePhone('12345')).toBe('12345');
  });

  it('returns digits as-is for international numbers', () => {
    expect(normalizePhone('+44 20 7946 0958')).toBe('442079460958');
  });

  it('strips dashes and formats as US number', () => {
    expect(normalizePhone('555-123-4567')).toBe('+15551234567');
  });

  it('strips dots and formats as US number', () => {
    expect(normalizePhone('555.123.4567')).toBe('+15551234567');
  });

  it('returns empty string for whitespace-only input', () => {
    expect(normalizePhone('   ')).toBe('');
  });

  it('handles toll-free numbers', () => {
    expect(normalizePhone('(800) 555-0100')).toBe('+18005550100');
  });

  it('handles 9-digit non-standard number as-is', () => {
    expect(normalizePhone('123456789')).toBe('123456789');
  });

  it('handles 12-digit non-standard number as-is', () => {
    expect(normalizePhone('123456789012')).toBe('123456789012');
  });
});

describe('formatPhone', () => {
  it('formats a normalized US number with +1', () => {
    expect(formatPhone('+15551234567')).toBe('(555) 123-4567');
  });

  it('formats a 10-digit US number', () => {
    expect(formatPhone('5551234567')).toBe('(555) 123-4567');
  });

  it('formats an 11-digit number starting with 1', () => {
    expect(formatPhone('15551234567')).toBe('(555) 123-4567');
  });

  it('returns input as-is for non-US numbers', () => {
    expect(formatPhone('+442079460958')).toBe('+442079460958');
  });

  it('returns input as-is for short numbers', () => {
    expect(formatPhone('12345')).toBe('12345');
  });

  it('returns input as-is for 9-digit numbers', () => {
    expect(formatPhone('123456789')).toBe('123456789');
  });

  // Restored: these four were deleted alongside the toE164 rewrite, which does
  // not touch formatPhone. All four pass against the new code — they went out
  // with the tide, not because they broke — and they are the only coverage of
  // formatPhone's dash, dot, paren and empty inputs.
  it('returns empty string for empty input', () => {
    expect(formatPhone('')).toBe('');
  });

  it('formats dashes-formatted number', () => {
    expect(formatPhone('555-123-4567')).toBe('(555) 123-4567');
  });

  it('formats already-parenthesized number idempotently', () => {
    expect(formatPhone('(555) 123-4567')).toBe('(555) 123-4567');
  });

  it('formats dots-formatted number', () => {
    expect(formatPhone('555.123.4567')).toBe('(555) 123-4567');
  });
});

describe('GreenPut destination normalization', () => {
  it.each([
    ['(555) 123-4567', '+15551234567'],
    ['1.949.555.0187', '+19495550187'],
    ['+1 (949) 555-0187', '+19495550187'],
    ['+44 20 7946 0958', '+442079460958'],
    ['+47 00 00 00 00', '+4700000000'],
    ['+290 22158', '+29022158'],
  ])('uses an exact, idempotent destination for %s', (input, expected) => {
    const destination = toE164(input);
    expect(destination).toBe(expected);
    expect(toE164(expected)).toBe(expected);
  });

  it.each([
    '',
    '12345',
    '020 7946 0958',
    '0044 20 7946 0958',
    '011 44 20 7946 0958',
    '+44 (0)20 7946 0958',
    '9495550187 x4',
    '+1234567890123456',
    '+44 2079460958 +1',
    '555-0199',
    '+1 149 555 0187',
  ])('refuses ambiguous, incomplete or excess input %j', (input) => {
    expect(toE164(input)).toBeNull();
  });

  it('never presents a plus-prefixed international number as NANP', () => {
    expect(formatPhone('+47 00 00 00 00')).toBe('+47 00 00 00 00');
    expect(toE164('4700000000')).toBe('+14700000000');
    expect(toE164('+4700000000')).toBe('+4700000000');
  });
});

describe('maskPhone', () => {
  it('reveals only the last four digits', () => {
    expect(maskPhone('+19495550187')).toContain('0187');
  });

  it('does not leak any other digit of the number', () => {
    const masked = maskPhone('+19495550187');
    expect(masked.replace(/\D/g, '')).toBe('0187');
  });

  it('never returns the number it was given', () => {
    expect(maskPhone('+19495550187')).not.toBe('+19495550187');
  });

  it('degrades safely on input too short to mask', () => {
    expect(maskPhone('12').replace(/\D/g, '')).toBe('');
    expect(maskPhone('').replace(/\D/g, '')).toBe('');
  });
});
