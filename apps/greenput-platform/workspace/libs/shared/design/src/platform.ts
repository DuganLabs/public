/**
 * Canonical unprefixed BaseNative platform adoption layer.
 *
 * Replaces the legacy `@basenative/platform` npm dependency with in-repo
 * canonical tokens (`--color-*`, `--spacing-*`, `--size-*`, `--font-*`,
 * `--weight-*`) derived from `docs/design-system/` and `brand.greenput.css`.
 *
 * Contrast rationale:
 *   - `--color-accent` is the leaf (`GP_BRAND_LEAF`).
 *   - Prominent buttons fill with `--gp-button-fill` (green-600) and label
 *     in white (5.32:1). White on the leaf is only 2.71:1.
 *   - Text tint, focus, checkboxes and switches use `GP_PLAT_TINT_TEXT` in
 *     light mode and `GP_PLAT_TINT_TEXT_DARK` in dark mode (both clear 4.5:1).
 *   - Increased contrast darkens the tint to `GP_PLAT_TINT_CONTRAST`.
 */
import { GP_BRAND_INK, GP_BRAND_LEAF } from './tokens.js';
import {
  PLATFORM_COMPONENTS_CSS,
  PLATFORM_TOKENS_CSS,
} from './platform-sheet.js';

/** Leaf. The value written onto `--color-accent`. */
export const GP_PLAT_TINT = GP_BRAND_LEAF;
/** AA text and control tint on the light materials. */
export const GP_PLAT_TINT_TEXT = '#1F7A4D';
/** AA text tint on the dark materials. */
export const GP_PLAT_TINT_TEXT_DARK = '#8FD9B0';
/** Increased-contrast tint. White on this clears 4.5:1. */
export const GP_PLAT_TINT_CONTRAST = '#17603C';
/** Muted ink that clears 4.5:1 on the dark grouped ground. */
export const GP_PLAT_MUTED_DARK = '#C8C2B8';

const ACCENT_DECLARATIONS = `
    --color-accent: ${GP_PLAT_TINT};
    --color-accent-blue: ${GP_PLAT_TINT_TEXT};
    --color-accent-green: ${GP_PLAT_TINT_TEXT};
    --color-tab-bar-selection: ${GP_PLAT_TINT_TEXT};
    --gp-plat-tint: ${GP_PLAT_TINT};
    --gp-plat-tint-text: ${GP_PLAT_TINT_TEXT};`;

const DARK_DECLARATIONS = `
    --color-accent: ${GP_PLAT_TINT};
    --color-accent-blue: ${GP_PLAT_TINT_TEXT_DARK};
    --color-accent-green: ${GP_PLAT_TINT_TEXT};
    --color-tab-bar-selection: ${GP_PLAT_TINT_TEXT_DARK};
    --gp-plat-tint: ${GP_PLAT_TINT};
    --gp-plat-tint-text: ${GP_PLAT_TINT_TEXT_DARK};
    --gp-text-muted: ${GP_PLAT_MUTED_DARK};
    --gp-text-subtle: ${GP_PLAT_MUTED_DARK};
    --gp-primary-text: ${GP_PLAT_TINT_TEXT_DARK};
    --gp-focus: ${GP_PLAT_TINT_TEXT_DARK};`;

const CONTRAST_DECLARATIONS = `
    --color-accent: ${GP_PLAT_TINT_CONTRAST};
    --color-accent-blue: ${GP_PLAT_TINT_CONTRAST};
    --color-accent-green: ${GP_PLAT_TINT_CONTRAST};
    --color-tab-bar-selection: ${GP_PLAT_TINT_CONTRAST};
    --gp-primary: ${GP_PLAT_TINT_CONTRAST};
    --gp-primary-hover: ${GP_BRAND_INK};
    --gp-primary-text: ${GP_PLAT_TINT_CONTRAST};
    --gp-primary-fg: var(--gp-paper);
    --gp-button-fill: ${GP_PLAT_TINT_CONTRAST};
    --gp-button-fill-hover: ${GP_BRAND_INK};
    --gp-button-fg: var(--gp-paper);
    --gp-focus: ${GP_PLAT_TINT_CONTRAST};
    --gp-plat-tint: ${GP_PLAT_TINT_CONTRAST};
    --gp-plat-tint-text: ${GP_PLAT_TINT_CONTRAST};`;

/**
 * Brand tint, dark scheme and increased contrast, after the platform sheet so
 * source order wins.
 */
export const GP_PLATFORM_ACCENT_CSS = `
:root {${ACCENT_DECLARATIONS}
}

@media screen and (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {${DARK_DECLARATIONS}
  }
}

@media screen {
  [data-theme="dark"] {${DARK_DECLARATIONS}
  }
}

@media (prefers-contrast: more) {
  :root:not([data-bn-contrast="default"]) {${CONTRAST_DECLARATIONS}
  }
}

[data-bn-contrast="more"] {${CONTRAST_DECLARATIONS}
}

[data-bn="bn-button"][data-variant="prominent"],
[data-bn="bn-button"][data-variant="glass-prominent"],
[data-bn-button][data-bn-variant="primary"] {
  background: var(--gp-button-fill);
  color: var(--gp-button-fg);
}

[data-bn="bn-button"][data-variant="prominent"]:hover,
[data-bn="bn-button"][data-variant="glass-prominent"]:hover,
[data-bn-button][data-bn-variant="primary"]:hover {
  background: var(--gp-button-fill-hover);
  color: var(--gp-button-fg);
}

[data-bn="bn-button"][data-variant="borderless"],
[data-bn="bn-button"][data-variant="bordered"],
[data-bn="bn-tab"][aria-current="page"],
[data-bn="bn-sidebar-item"][aria-current="page"] {
  color: var(--gp-primary-text);
}
`;

/** Platform tokens, controls, then the GreenPut tint. Load before `--gp-*`. */
export const GP_PLATFORM_CSS = `${PLATFORM_TOKENS_CSS}\n${PLATFORM_COMPONENTS_CSS}\n${GP_PLATFORM_ACCENT_CSS}`;

/**
 * Attribute for the document element. iOS metrics, no forced theme, so
 * `prefers-color-scheme` and `prefers-contrast` select the palette.
 */
export const GP_PLATFORM_ROOT_ATTR = 'data-bn-platform="ios"';

export interface BnButtonOptions {
  href?: string;
  type?: 'button' | 'submit' | 'reset';
  variant?:
    'prominent' | 'bordered' | 'borderless' | 'glass' | 'glass-prominent';
  size?: 'small' | 'medium' | 'large';
  labelStyle?: 'title' | 'icon' | 'titleAndIcon';
  text?: string;
  icon?: string;
  destructive?: boolean;
  disabled?: boolean;
  force?: string;
  id?: string;
}

function escapeHtml(value: string): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replaceAll('"', '&quot;');
}

/**
 * Semantic button/link renderer previously imported from `@basenative/platform`.
 */
export function renderBnButton(
  label = '',
  options: BnButtonOptions = {},
): string {
  const variant = options.variant || 'prominent';
  const size = options.size || 'large';
  const labelStyle = options.labelStyle || 'title';
  const text = labelStyle === 'icon' ? '' : escapeHtml(options.text ?? label);
  const icon =
    labelStyle === 'title'
      ? ''
      : `<b data-bn="bn-symbol" aria-hidden="true">${escapeHtml(options.icon || '●')}</b>`;
  const destructive = options.destructive ? 'true' : 'false';
  const force = options.force || '';
  const id = options.id ? ` id="${escapeAttr(options.id)}"` : '';
  const labelAttr =
    labelStyle === 'icon'
      ? ` aria-label="${escapeAttr(options.text ?? label)}"`
      : '';
  if (!options.href) {
    const disabled = options.disabled ? ' disabled' : '';
    return `<button data-bn="bn-button" data-variant="${escapeAttr(variant)}" data-size="${escapeAttr(size)}" data-label="${escapeAttr(labelStyle)}" data-destructive="${destructive}" data-force="${escapeAttr(force)}" type="${escapeAttr(options.type || 'button')}"${disabled}${id}${labelAttr}>${icon}${text}</button>`;
  }
  return `<a data-bn="bn-button" data-variant="${escapeAttr(variant)}" data-size="${escapeAttr(size)}" data-label="${escapeAttr(labelStyle)}" data-destructive="${destructive}" data-force="${escapeAttr(force)}" href="${escapeAttr(options.href)}"${id}${labelAttr}>${icon}${text}</a>`;
}

/**
 * Lightweight keyboard/platform binder previously imported from `@basenative/platform`.
 */
export function initPlatform(root: HTMLElement | Document | null): void {
  if (!root || typeof document === 'undefined') return;
  const el = root instanceof Document ? root.documentElement : root;
  if (!el || el.dataset.bnPlatformBound === 'true') return;
  el.dataset.bnPlatformBound = 'true';
  el.addEventListener('keydown', (event: Event) => {
    const ke = event as KeyboardEvent;
    const target = ke.target as HTMLElement | null;
    const menu = target?.closest?.(
      '[data-bn="bn-menu"], [data-bn="bn-context-menu"]',
    );
    if (menu) {
      const list = [
        ...menu.querySelectorAll<HTMLElement>(
          '[role="menuitem"]:not([disabled])',
        ),
      ];
      const current = list.indexOf(document.activeElement as HTMLElement);
      if (ke.key === 'ArrowDown' && list.length) {
        ke.preventDefault();
        list[(current < 0 ? 0 : current + 1) % list.length]?.focus();
      } else if (ke.key === 'ArrowUp' && list.length) {
        ke.preventDefault();
        list[
          ((current < 0 ? list.length - 1 : current - 1) + list.length) %
            list.length
        ]?.focus();
      } else if (ke.key === 'Escape') {
        const pop = menu.closest<HTMLElement>('[popover]');
        if (pop && typeof pop.hidePopover === 'function') {
          const opener = menu.ownerDocument.querySelector<HTMLElement>(
            `[popovertarget="${pop.id}"]`,
          );
          pop.hidePopover();
          opener?.focus();
        }
      }
    }
  });
}
