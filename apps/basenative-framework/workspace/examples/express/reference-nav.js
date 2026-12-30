import { escapeText } from '@basenative/runtime/shared/escape';
import { REPO_URL } from './site-data.js';

const RELEASES_URL = 'https://github.com/DuganLabs/public/releases';

const symbols = {
  brand: '<path d="m12 4 7 5-7 5-7-5 7-5Zm-7 9 7 5 7-5"/>',
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
  moon: '<path d="M20.8 14.4A9 9 0 0 1 9.6 3.2 9 9 0 1 0 20.8 14.4Z"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  signal: '<path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"/>',
  server:
    '<rect x="3" y="3" width="18" height="7" rx="1"/><rect x="3" y="14" width="18" height="7" rx="1"/><path d="M7 6.5h.01M7 17.5h.01"/>',
  flag: '<path d="M5 21V4c3-2 5-1 7 0s4 2 7 0v9c-3 2-5 1-7 0s-4-2-7 0"/>',
  play: '<path d="m8 4 12 8-12 8V4Z" fill="currentColor" stroke="none"/>',
  copy: '<rect x="8" y="7" width="12" height="14" rx="2"/><path d="M16 3H6a2 2 0 0 0-2 2v12"/>',
  'arrow-right': '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  file: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-7-7Zm0 0v7h7M8 13h8m-8 4h8"/>',
  'arrow-up': '<path d="M12 20V5m-6 6 6-6 6 6"/>',
};

export function renderReferenceSymbols() {
  return (
    '<svg data-reference-symbols width="0" height="0" aria-hidden="true" focusable="false">' +
    Object.entries(symbols)
      .map(
        ([name, paths]) =>
          '<symbol id="bn-' +
          name +
          '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
          paths +
          '</symbol>',
      )
      .join('') +
    '</svg>'
  );
}

export function icon(name, size = 16) {
  return (
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" aria-hidden="true" focusable="false"><use href="#bn-' +
    name +
    '"/></svg>'
  );
}

const docsLinks = [
  ['/docs/', 'Reference'],
  ['/compare/', 'Compare'],
  ['/playground/', 'Playground'],
  ['/builder/', 'Builder'],
];

export function renderReferenceHeader(version) {
  return (
    '<header data-reference-header>' +
    '<a data-reference-brand href="/" rel="home">' +
    // Frame the decorative mark inside the home link.
    '<span data-reference-mark>' +
    icon('brand', 20) +
    '</span>' +
    // Stack the product name and version as one inline label.
    '<span><strong>BaseNative</strong><small>v' +
    escapeText(version) +
    ' · Liquid Glass</small></span>' +
    '</a>' +
    '<nav data-reference-primary aria-label="Documentation navigation">' +
    '<button type="button" data-reference-docs popovertarget="reference-docs-links" aria-controls="reference-docs-links">Docs' +
    icon('chevron-down', 14) +
    '</button>' +
    '<nav id="reference-docs-links" popover aria-label="Docs destinations"><ul>' +
    docsLinks
      .map(
        ([href, label], index) =>
          '<li><a href="' +
          href +
          '"' +
          (index === 0 ? ' aria-current="page"' : '') +
          '>' +
          label +
          '</a></li>',
      )
      .join('') +
    '</ul></nav>' +
    '<a href="/components/">Components</a>' +
    '<a href="/docs/#design-tokens">Tokens</a>' +
    '<a href="/ai/">For AI</a>' +
    '</nav>' +
    // Keep independent header actions together outside the navigation links.
    '<div data-reference-actions>' +
    '<a href="' +
    REPO_URL +
    '" aria-label="Source on GitHub" title="Source">' +
    icon('code') +
    '</a>' +
    '<button type="button" data-reference-theme aria-label="Dark appearance" aria-pressed="false" hidden>' +
    icon('sun') +
    icon('moon') +
    '</button>' +
    '</div></header>'
  );
}

const railSections = [
  [
    'Runtime',
    [
      ['#api-reference', 'Signals HTML', 'signal'],
      ['#server-rendering', 'SSR Server', 'server'],
      ['#template-directives', 'Directives', 'flag'],
    ],
  ],
  [
    'Get started',
    [
      ['#introduction', 'Introduction'],
      ['#installation', 'Installation'],
      ['#design-tokens', 'Token reference'],
      ['/ai/', 'For AI agents'],
    ],
  ],
  [
    'Components',
    [
      ['/components/button/', 'Button'],
      ['/components/tabs/', 'Tabs'],
      ['/components/card/', 'Card'],
      ['/components/badge/', 'Badge'],
    ],
  ],
];

export function renderReferenceRail() {
  return (
    '<aside data-reference-rail><nav aria-label="Reference sections">' +
    railSections
      .map(
        ([heading, items]) =>
          '<section><h2>' +
          heading +
          '</h2><ul>' +
          items
            .map(
              ([href, label, symbol]) =>
                '<li><a href="' +
                href +
                '"' +
                (href === '#introduction' ? ' aria-current="location"' : '') +
                '>' +
                (symbol ? icon(symbol) : '') +
                label +
                '</a></li>',
            )
            .join('') +
          '</ul></section>',
      )
      .join('') +
    '<a data-reference-releases href="' +
    RELEASES_URL +
    '">What’s new' +
    icon('arrow-right') +
    '</a>' +
    '</nav></aside>'
  );
}
