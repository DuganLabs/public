import { bnAccordion } from './accordion.js';
import { html } from './escape.js';
import { bnButton } from './components.js';

// Only the runtime may resolve an approved, same-origin scan. An editor's
// stored article props can never supply a URL or request an external image.
export function bnDocumentFigure(record) {
  if (!record) return '';
  const { title,src,kind,width,height,alt,caption,credit,rights,transcript } = record;
  if (!['map','photograph','document'].includes(kind)
    || typeof src !== 'string' || !/^\/archive\/media\/[a-z0-9-]{1,72}\/[a-f0-9]{64}$/.test(src)
    || ![height,width].every(value => Number.isSafeInteger(value) && value > 0)
    || ![title,alt,caption,credit,rights].every(value => typeof value === 'string' && value.trim())
    || (transcript != null && typeof transcript !== 'string')
    || (kind !== 'photograph' && !transcript?.trim())) return '';
  const label = kind === 'document' ? 'Read transcription' : 'Detailed description';
  return html`<figure class="document-figure" data-bn="document-figure">
    <img src="${src}" alt="${alt}" width="${width}" height="${height}" decoding="async">
    <figcaption>
      <strong>${title}</strong>
      <p>${caption}</p>
      <p>${credit} · ${rights}</p>
      ${transcript ? bnAccordion({ summary: label, content: html`<p>${transcript}</p>` }) : ''}
      ${bnButton({ href: src, label: 'View full size', variant: 'ghost', ariaLabel: 'View full size · ' + title })}
    </figcaption>
  </figure>`;
}

export const DOCUMENT_FIGURE_CSS = `@layer components {
.document-figure{margin:var(--spacing-5) 0;min-inline-size:0;overflow-wrap:anywhere}
.document-figure img{display:block;inline-size:100%;block-size:auto;border-radius:var(--size-radius-lg)}
.document-figure figcaption{display:grid;justify-items:start;gap:var(--spacing-2);margin-block-start:var(--spacing-3)}
.document-figure figcaption p{margin:0}
.document-figure summary{cursor:pointer;padding-block:var(--spacing-3);min-block-size:44px;font-weight:var(--font-weight-semibold)}
.document-figure details p{white-space:pre-line}
}`;
