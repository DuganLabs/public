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
