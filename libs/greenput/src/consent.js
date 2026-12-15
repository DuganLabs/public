// Consent for the email signup (Warren, Dec 14, 2026). Consent lives only in the signup checkbox, before any email is
// sent; the verification email is a plain code email and asks for no consent. Bump CONSENT_VERSION with any change to
// the wording below. dl-leads stores the version per lead and the exact rendered text, keyed by its SHA-256, in the
// append-only consent_texts table; every checkbox submit appends a consent_events row (migration 0008).
export const CONSENT_VERSION = 'v2';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/**
 * The checkbox statement for a site (without the privacy sentence, which the form renders with a link).
 * kind 'signup' is the apex email signup; 'lead' is the pilot request form.
 */
export function consentStatement(c, kind = 'signup') {
  const name = clean(c.name || c.domain);
  const domain = clean(c.domain);
  const what = kind === 'lead'
    ? 'Yes, ' + name + ' may email me from ' + domain + ' about my request'
    : c.todo
      ? 'Yes, email me news from ' + domain + ', including when it launches'
      : 'Yes, email me news and updates about ' + name + ' from ' + domain;
  return what + '. I can unsubscribe at any time with the link in every email.';
}

/** The sentence the form appends after the statement; "Privacy policy" links to /privacy. */
export const PRIVACY_SENTENCE = 'See our Privacy policy.';

/** The exact consent text a visitor sees next to the checkbox (the label plus the privacy sentence). */
export const renderedConsent = (c, kind = 'signup') => consentStatement(c, kind) + ' ' + PRIVACY_SENTENCE;

/** Both statements for createSite (BaseNative renders them; it never imports GreenPut). */
export const consentTexts = (c) => Object.freeze({ signup: consentStatement(c, 'signup'), lead: consentStatement(c, 'lead') });
