import { COMPOSITE_REGISTRY } from './builder.js';
// These are plain component inputs. Only explicitly listed presets can
// produce interactive previews. No page data or browser input becomes props.
const keyboard = { question: 'Can I use a keyboard?', answer: 'Press Enter or Space to toggle this section.' };
const disclosure = { question: 'Can two answers stay open?', answer: 'Yes. Each question has its own disclosure.' };
const outline = { title: 'Semantic HTML', body: 'Use native elements for interaction.' };
const labels = { title: 'Visible labels', body: 'Name each field next to its control.' };
const rows = [['Draft', 'Review'], ['Ready', 'Publish']];
const entry = { title: 'Build a page', summary: 'Start with a template and a section.', href: 'https://docs.basenative.com/#tutorial' };
const service = { title: 'Example service', description: 'An example description.' };

// A preset is a complete replacement for props. This keeps the JSON example
// identical to the object passed to the registry's renderer.
const preset = (key, label, props) => ({ key, label, props });
const authoredPlayground = {
  'status-indicator': [
    preset('saved', 'Success', { label: 'Changes saved', detail: 'Your draft is ready to preview.', state: 'ok' }),
    preset('waiting', 'In progress', { label: 'Saving changes', detail: 'Keep this page open.', state: 'info' }),
    preset('failed', 'Error', { label: 'Save failed', detail: 'Check your connection and try again.', state: 'err' }),
  ],
  'faq-accordion': [
    preset('single', 'One question', { items: [keyboard] }),
    preset('multiple', 'Two questions', { items: [keyboard, disclosure] }),
  ],
  'points-grid': [
    preset('single', 'One card', { items: [outline] }),
    preset('pair', 'Two cards', { items: [outline, labels] }),
  ],
  'article-list': [
    preset('plain', 'Summary', { items: [entry] }),
    preset('dated', 'With date and place', { items: [{ ...entry, subjectDate: '2099-01-25', place: 'Example hall' }] }),
  ],
  'admin-table-toolbar': [
    preset('populated', 'Two rows', { title: 'Review queue', columns: ['Status', 'Next step'], rows }),
    preset('empty', 'No rows', { title: 'Review queue', countLabel: 'No items', columns: ['Status', 'Next step'], rows: [] }),
  ],
  'service-list': [
    preset('basic', 'Name and description', { services: [service] }),
    preset('duration', 'With duration', { services: [{ ...service, duration: '30 minutes' }] }),
  ],
};

export const playground = Object.freeze(Object.fromEntries(Object.entries(authoredPlayground)
  .filter(([name]) => Object.hasOwn(COMPOSITE_REGISTRY, name))));

const codeOnly = {
  article: { title: 'Example article', category: 'Guide', author: 'Example author',
    summary: 'A short introduction.', paragraphs: ['Write each paragraph as a separate string.'] },
  hero: { headline: 'Build a page', subheadline: 'Choose a template and add sections.' },
  'lead-capture-form': { heading: 'Request updates', submitLabel: 'Subscribe' },
  'legal-document': { title: 'Example notice', sections: [{ heading: 'Scope', paragraphs: ['Insert reviewed text.'] }] },
  'site-header': { links: [{ label: 'Guide', href: '/' }] },
  'site-footer': { links: [{ label: 'Back to content', href: '#main' }] },
  'consent-banner': { title: 'Privacy choices', acceptLabel: 'Accept', declineLabel: 'Decline' },
  'passkey-auth-card': { title: 'Sign in', buttonLabel: 'Use a passkey' },
  'game-board-shell': { title: 'Example board', statusLabel: 'Ready', cells: ['A', 'B'] },
  'pricing-grid': { plans: [{ name: 'Example plan', price: 'Example price', features: ['Example feature'] }] },
  'testimonial-strip': { items: [{ quote: 'Approved quotation goes here.', author: 'Approved attribution' }] },
  'contact-card': { heading: 'Contact', description: 'Use an approved public contact channel.' },
};

export const usage = {
  article: 'Use as the main heading. An optional source URL can accompany a citation.',
  'article-list': 'Add a title and summary. Replace href with your own article URL. Use YYYY-MM-DD for dates.',
  hero: 'Place one primary heading on the page. A primaryCta takes a label and href.',
  'lead-capture-form': 'The host supplies consent, validation, bot protection and a submission endpoint.',
  'legal-document': 'Use a LegalProsePage and supply reviewed copy for each section.',
  'site-header': 'Merge this object into the top level of the manifest beside pages. The shell renders the header automatically. Adding a header to sections creates a second navigation bar.',
  'site-footer': 'Merge this object into the top level of the manifest beside pages. The shell renders the footer automatically. Adding a footer to sections creates a second footer.',
  'consent-banner': 'The host must record choices, reopen settings and gate optional features.',
  'passkey-auth-card': 'The host must implement passkey authentication and check the session.',
  'admin-table-toolbar': 'Supply only authorized rows. The preview uses sample data.',
  'game-board-shell': 'The host owns game state, keyboard behavior and action handlers.',
  'pricing-grid': 'Replace placeholders with approved plan data and provide destinations for any actions.',
  'service-list': 'The duration and price are display text. Add href only for a real destination.',
  'testimonial-strip': 'Supply quotations and attribution only with permission.',
  'faq-accordion': 'Use Enter or Space on a question to toggle its answer.',
  'contact-card': 'Use approved public details. Email and phone values become contact links.',
  'points-grid': 'Each item has a title and body. Numbering follows the order of the array.',
  'status-indicator': 'An error uses an assertive alert. Other states use a polite status.',
};

export function sectionExample(type, variant) {
  if (!Object.hasOwn(usage, type)) return null;
  const presets = playground[type];
  const props = variant == null ? presets?.[0].props ?? codeOnly[type]
    : presets?.find(item => item.key === variant)?.props;
  return props ? { id: 'example', type, props } : null;
}

// Show the object developers can use at the documented location. Shell
// options belong beside pages, even though the same registry renders them.
export function catalogExample(type) {
  const sample = sectionExample(type);
  if (type === 'site-header') return { header: sample.props };
  if (type === 'site-footer') return { footer: sample.props };
  return sample;
}
