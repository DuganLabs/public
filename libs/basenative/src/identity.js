// The existing mark key selects a closed set of local type styles. Nothing
// from a tenant manifest can become a font name, CSS rule or SVG fragment.
const display = 'var(--font-family-display)';
const book = 'ui-serif,"New York",Georgia,"Times New Roman",serif';
const humanist = '"Palatino Linotype",Palatino,ui-serif,Georgia,serif';
const rounded = 'ui-rounded,"SF Pro Rounded","Arial Rounded MT Bold",system-ui,sans-serif';
const mono = 'var(--font-family-mono)';

// Name, headline, emphasis and tracking are separate from body and form
// metrics. Keep the operator's working text on the platform UI scale.
const type = {
  basenative: [display, display, 650, '-.046em', 700, '-.045em'],
  boxsized: [mono, book, 500, '-.04em', 700, '-.055em'],
  duganlabs: [display, display, 700, '-.052em', 750, '-.05em'],
  greenput: [display, display, 650, '-.04em', 750, '-.036em'],
  hipowerinc: [display, display, 800, '-.04em', 800, '-.04em', 'italic'],
  pendingbusiness: [display, display, 520, '-.046em', 620, '-.045em'],
  t4bs: [rounded, rounded, 800, '-.035em', 850, '.014em'],
  theduganhouse: [humanist, humanist, 500, '-.035em', 700, '-.03em'],
  visitnorthwood: [humanist, humanist, 700, '-.038em', 700, '-.034em'],
  warrendugan: [display, display, 550, '-.058em', 700, '-.045em'],
  warrenmd: [book, book, 500, '-.038em', 700, '-.032em'],
};

export function brandTypeTokens(mark) {
  if (typeof mark !== 'string' || !Object.hasOwn(type, mark)) return '';
  const [wordmark, face, weight, tracking, emphasis, spacing, style = 'normal'] = type[mark];
  return `--font-family-wordmark:${wordmark};--font-wordmark-weight:${emphasis};--font-wordmark-tracking:${spacing};--font-wordmark-style:${style};--font-family-hero:${face};--font-hero-weight:${weight};--font-hero-tracking:${tracking};`;
}
