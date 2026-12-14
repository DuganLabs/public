import { creditLine } from '@duganlabs/basenative';

// Footer credit on every DuganLabs site (ADR 0008, decision 3).
export const CREDIT_TEXT = 'Built on BaseNative, Grown on GreenPut';
export const CREDIT_LINKS = Object.freeze({ BaseNative: 'https://basenative.com', GreenPut: 'https://greenput.com' });

/** The credit as trusted HTML (<small class="attrib">), built with BaseNative primitives. */
export const footerCredit = () => creditLine({ text: CREDIT_TEXT, links: CREDIT_LINKS });

export const BADGE_APEX = 'greenput.com';
const utm = (base, domain) => base + '/?utm_source=' + encodeURIComponent(domain) + '&utm_medium=badge&utm_campaign=built-on-greenput';

/**
 * The "Built on BaseNative, Grown on GreenPut" footer badge as data for BaseNative's footer (brief F23). Every tenant gets it,
 * links carry a UTM tag naming the source site, and the greenput.com apex shows none. Not switchable per app (needs an ADR).
 */
export function footerBadge(domain) {
  if (typeof domain !== 'string' || !domain) throw new Error('footerBadge: domain required');
  if (domain === BADGE_APEX) return null;
  // Approved wording (Warren, Dec 13, 2026): exactly CREDIT_TEXT. Links keep the UTM tag naming the source site.
  return Object.freeze({ text: CREDIT_TEXT, links: Object.freeze({ BaseNative: utm('https://basenative.com', domain), GreenPut: utm('https://greenput.com', domain) }), label: 'GreenPut', href: utm('https://greenput.com', domain), withLabel: 'BaseNative', withHref: utm('https://basenative.com', domain) });
}
