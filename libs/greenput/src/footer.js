import { creditLine } from '@duganlabs/basenative';

// Footer credit on every DuganLabs site (ADR 0008, decision 3).
export const CREDIT_TEXT = 'Built on BaseNative, Grown on GreenPut';
export const CREDIT_LINKS = Object.freeze({ BaseNative: 'https://basenative.com', GreenPut: 'https://greenput.com' });

/** The credit as trusted HTML (<small class="attrib">), built with BaseNative primitives. */
export const footerCredit = () => creditLine({ text: CREDIT_TEXT, links: CREDIT_LINKS });
