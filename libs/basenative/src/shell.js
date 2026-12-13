import { html, raw, Raw } from './escape.js';

const HTTPS_URL = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s]*)?$/i;

/**
 * Small credit line ("Built on X, ..."): each label in links becomes a link
 * where it appears in text. Labels must appear in text and URLs must be https.
 */
export function creditLine({ text, links = {} } = {}) {
  if (typeof text !== 'string' || text.length === 0 || text.length > 80) throw new TypeError('creditLine: text must be 1-80 chars');
  for (const [label, url] of Object.entries(links)) {
    if (!text.includes(label)) throw new TypeError(`creditLine: "${label}" must appear in text`);
    if (typeof url !== 'string' || !HTTPS_URL.test(url)) throw new TypeError(`creditLine: ${label} needs an https URL`);
  }
  const parts = [];
  let rest = text;
  for (const label of Object.keys(links).sort((a, b) => text.indexOf(a) - text.indexOf(b))) {
    const i = rest.indexOf(label);
    if (i < 0) continue;
    parts.push(html`${rest.slice(0, i)}<a href="${links[label]}">${label}</a>`);
    rest = rest.slice(i + label.length);
  }
  parts.push(html`${rest}`);
  return html`<small class="attrib">${parts}</small>`;
}

/**
 * Full HTML document: skip link, focusable main, and an optional footer slot.
 * head, main and footer are escaped unless passed as Raw (html\`\` output).
 */
export function pageShell({ lang = 'en', title, description, css = '', head, main, footer, noindex = false } = {}) {
  if (typeof title !== 'string' || title.trim() === '') throw new TypeError('pageShell: title is required');
  if (/<\/style/i.test(css)) throw new TypeError('pageShell: css must not contain </style');
  const doc = html`<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>${description ? html`<meta name="description" content="${description}">` : ''}${noindex ? raw('<meta name="robots" content="noindex">') : ''}${css ? html`<style>${raw(css)}</style>` : ''}${head}</head>
<body><a class="skip" href="#main">Skip to content</a><main id="main" tabindex="-1">${main}</main>${footer ? html`<footer class="foot">${footer}</footer>` : ''}</body></html>`;
  return doc.s;
}

export { Raw };
