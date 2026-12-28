// @ts-check
// Delegated handlers can receive a non-element target. Test the method
// instead of relying on the host realm's Element constructor during SSR.
/**
 * @param {EventTarget | null | undefined} target
 * @returns {Element | null}
 */
export function eventElement(target) {
  if (!target || typeof target !== 'object' || !('closest' in target) || typeof target.closest !== 'function') return null;
  return /** @type {Element} */ (target);
}
