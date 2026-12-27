// Kept separate from the paths so browser applications only ship references.
// The document owns the corresponding BaseNative symbols.
export function iconReference(name, size = 18) {
  if (!/^[a-z][a-z0-9-]*$/.test(name) || typeof name !== 'string') throw new TypeError('Invalid icon name');
  const edge = Number.isFinite(size) && size > 0 ? size : 18;
  return `<svg aria-hidden="true" focusable="false" data-bn="icon" width="${edge}" height="${edge}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><use href="#bn-icon-${name}"/></svg>`;
}

// Shared by the string renderers. The owner handles dismissal and focus
// restoration. The symbol is decorative and never supplies the button name.
export function dismissButton(owner) {
  const icon = iconReference('close');
  if (owner === 'dialog') return `<button data-bn="dialog-close" aria-label="Close" type="button">${icon}</button>`;
  if (owner === 'alert') return `<button data-bn="alert-dismiss" aria-label="Dismiss" type="button">${icon}</button>`;
  throw new TypeError('Unknown dismissal control');
}
