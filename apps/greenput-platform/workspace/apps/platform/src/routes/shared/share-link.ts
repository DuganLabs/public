/**
 * The "link ready to share" card (GP-008).
 *
 * Manual sharing is the default for invoices and proposals. "Mark invoiced", "Mark sent"
 * and "Invite teammate" each hand back a `ShareLink` — a public URL and a
 * message with it in — and this is the one place it is shown: the URL in a
 * field the contractor can select, a Copy button for it, a Copy button for
 * the whole message, and a status line that says what the clipboard did.
 *
 * The default copy says the link is READY, and that nothing was
 * sent. Team may override this only with verified provider status. A card that read "Invoice sent" over a link nobody has opened would
 * be the lie this ticket exists to remove.
 */

import type { ShareLink } from '@greenput/shared/models';
import { defineSheet } from '../../styles/sheet.js';
import { el, on, type Cleanup } from '../../lib/dom.js';

export const SHARE_LINK_SHEET = defineSheet(`
/* The card mounts hidden and a display rule would beat the attribute
   (CLAUDE.md §10.4) — without this line every jobs and estimates list
   opened with an empty share card at the top. */
[data-bn-share-link][hidden] {
  display: none;
}
[data-bn-share-link] {
  display: grid;
  gap: var(--gp-space-3);
  padding: var(--gp-space-4);
  margin-block-end: var(--gp-space-4);
  background: var(--gp-surface);
  border: 1px solid var(--gp-rule);
  border-inline-start: 3px solid var(--gp-good-line);
  border-radius: var(--gp-radius-lg);
}
[data-bn-share-link] h3 {
  margin: 0;
  font-size: var(--gp-text-base);
  font-weight: var(--gp-weight-bold);
}
[data-bn-share-link] p { margin: 0; }
[data-bn-share-link] input,
[data-bn-share-link] textarea {
  inline-size: 100%;
  font: inherit;
  font-size: var(--gp-text-sm);
  padding: var(--gp-space-2) var(--gp-space-3);
  border: 1px solid var(--gp-rule);
  border-radius: var(--gp-radius-md);
  background: var(--gp-surface-sunken, var(--gp-surface));
  color: var(--gp-text);
}
[data-bn-share-link] textarea { min-block-size: 5rem; resize: vertical; }
[data-bn-share-actions] {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gp-space-2);
  align-items: center;
}
`);

export interface ShareLinkMount {
  readonly element: HTMLElement;
  /** Show the card for this link, under this heading. */
  show(link: ShareLink, heading: string, subject?: string): void;
  setInstructions(message: string): void;
  /** Move to the result of an explicit link request, even from a long list. */
  focusLink(): void;
  hide(): void;
  dispose(): void;
}

export interface ShareLinkOptions {
  /** Prefix for every `data-testid` inside the card. */
  readonly testId: string;
  /** Only a host with a return destination should offer dismissal. */
  readonly close?: { label: string; returnFocus: () => void };
}

/** What the status line says after each copy attempt. */
export const SHARE_COPY_STATUS = {
  url: 'Link copied. Paste it into your own email or text message.',
  message: 'Message copied. Paste it into your own email or text message.',
  failed:
    'Could not copy automatically — select the text and copy it yourself.',
} as const;

export function mountShareLink(options: ShareLinkOptions): ShareLinkMount {
  const cleanups: Cleanup[] = [];
  const { testId } = options;

  const heading = el('h3', { 'data-testid': `${testId}-heading` });
  const instructions =
    'Nothing has been sent. Copy the link or the message below and send it yourself.';
  const lede = el('p', {
    id: `${testId}-instructions`,
    'aria-live': 'polite',
    'data-bn-secondary': '',
  });
  const urlInput = el('input', {
    type: 'url',
    readonly: true,
    'aria-label': 'Link to share',
    'aria-describedby': lede.id,
    'data-testid': `${testId}-url`,
  }) as HTMLInputElement;
  const messageInput = el('textarea', {
    readonly: true,
    'aria-label': 'Message to share',
    'data-testid': `${testId}-message`,
  }) as HTMLTextAreaElement;
  const copyUrlBtn = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'primary',
      'data-testid': `${testId}-copy-url`,
    },
    'Copy link',
  );
  const copyMessageBtn = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'data-testid': `${testId}-copy-message`,
    },
    'Copy message',
  );
  const status = el('output', {
    role: 'status',
    'aria-live': 'polite',
    'data-testid': `${testId}-status`,
  });
  const expiry = el('p', {
    'data-bn-secondary': '',
    'data-testid': `${testId}-expires`,
    hidden: true,
  });

  const element = el(
    'section',
    { 'data-bn-share-link': '', 'data-testid': testId, hidden: true },
    heading,
    lede,
    urlInput,
    el('div', { 'data-bn-share-actions': '' }, copyUrlBtn, copyMessageBtn),
    messageInput,
    expiry,
    status,
  );

  // Clipboard access may resolve after paging or opening a different link.
  // Only the most recent attempt on this card may report or move focus.
  let attempt = 0;
  async function copy(
    text: string,
    field: HTMLInputElement | HTMLTextAreaElement,
    okText: string,
  ): Promise<void> {
    const current = ++attempt;
    try {
      const clipboard =
        typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
      if (!clipboard) throw new Error('no clipboard');
      await clipboard.writeText(text);
      if (current !== attempt) return;
      status.textContent = okText;
    } catch {
      if (current !== attempt) return;
      status.textContent = SHARE_COPY_STATUS.failed;
      field.focus();
      field.select();
    }
  }

  cleanups.push(
    on(copyUrlBtn, 'click', () => {
      void copy(urlInput.value, urlInput, SHARE_COPY_STATUS.url);
    }),
    on(copyMessageBtn, 'click', () => {
      void copy(messageInput.value, messageInput, SHARE_COPY_STATUS.message);
    }),
  );

  function hide(): void {
    attempt++;
    element.setAttribute('hidden', '');
    heading.textContent = '';
    expiry.textContent = '';
    urlInput.value = '';
    messageInput.value = '';
    lede.textContent = '';
    status.textContent = '';
  }

  const close = options.close;
  if (close) {
    const button = el(
      'button',
      {
        type: 'button',
        'data-bn-button': '',
        'data-bn-variant': 'secondary',
        'data-testid': `${testId}-close`,
      },
      close.label,
    );
    const dismiss = (): void => {
      if (element.hidden) return;
      hide();
      close.returnFocus();
    };
    element.append(button);
    cleanups.push(
      on(button, 'click', dismiss),
      on(element, 'keydown', (event) => {
        if (
          event.key !== 'Escape' ||
          event.defaultPrevented ||
          event.isComposing
        )
          return;
        event.preventDefault();
        dismiss();
      }),
    );
  }

  return {
    element,
    show(link, headingText, subject) {
      attempt++;
      heading.textContent = headingText;
      lede.textContent = instructions;
      if (subject) lede.prepend(el('strong', {}, subject), ' · ');
      urlInput.value = link.url;
      messageInput.value = link.message;
      status.textContent = '';
      if (link.expiresAt) {
        expiry.textContent = `This link works once and expires ${formatExpiry(link.expiresAt)}.`;
        expiry.removeAttribute('hidden');
      } else {
        expiry.textContent = '';
        expiry.setAttribute('hidden', '');
      }
      element.removeAttribute('hidden');
    },
    setInstructions(message) {
      lede.textContent = message;
    },
    focusLink() {
      urlInput.focus();
      element.scrollIntoView({ block: 'center' });
    },
    hide,
    dispose() {
      attempt++;
      for (const fn of cleanups) fn();
    },
  };
}

function formatExpiry(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  });
}
