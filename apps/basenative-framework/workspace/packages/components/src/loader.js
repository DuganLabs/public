// @ts-check
/* Server-side loader for Holy Trinity components.
   Plays the barrel role: registers the whole component catalog and lets a
   caller render one by name. The catalog — every component module, its
   template, its styles and the token sheet — is pre-compiled into
   ./generated/catalog.js by scripts/build-catalog.mjs, so this module is
   nothing but static ES imports: it holds no node:fs and reads nothing from
   disk, and it runs wherever ES modules do — Node, the browser, and
   Cloudflare Workers. loadRegistry() and assembleStyles() are synchronous;
   `await`-ing them still works. The caller supplies render() from
   @basenative/server, so this package keeps its existing dependency
   direction (runtime + forms only) and templates stay parsed data (no eval),
   exactly as elsewhere in BaseNative. */

import { createRegistry } from './registry.js';
import { CATALOG, TOKENS_CSS } from './generated/catalog.js';

/** @typedef {import('./registry.js').Registry} Registry */

/** The names the catalog registers, in registration order. */
export const COMPONENTS = CATALOG.map((component) => component.name);

/**
 * Register the whole catalog, synchronously.
 * @returns {Registry}
 */
export function loadRegistry() {
  const registry = createRegistry();
  for (const component of CATALOG) {
    registry.registerComponent({
      name: component.name,
      root: component.root,
      create: component.create,
      template: component.template,
      styles: component.styles,
    });
    component.registerVariants(registry);
  }
  return registry;
}

/**
 * @param {Registry} registry
 * @param {(template: string, context: object) => string} renderFn render() from @basenative/server.
 * @param {string} name
 * @param {object} props
 * @returns {{ html: string, viewModel: object }}
 */
export function renderComponent(registry, renderFn, name, props) {
  const def = registry.getComponent(name);
  if (typeof def.template !== 'string') throw new TypeError('renderComponent: a template is required');
  // Only this dynamic entry point accepts a name and an untyped props object.
  // Direct imports retain the component-specific signature. Each factory
  // validates its own inputs before the renderer sees its model.
  const create = /** @type {(props: object) => unknown} */ (def.create);
  const viewModel = create.call(def, props);
  if (!viewModel || typeof viewModel !== 'object') throw new TypeError('renderComponent: expected a view model');
  return { html: renderFn(def.template, viewModel), viewModel };
}

/**
 * The CSS a page needs: the token sheet, then each used component's styles.
 * Variant rules ride inside each component's own styles.css (a generated
 * block at the end), so there is no separate variants sheet to assemble.
 * @param {Registry} registry
 * @param {string[]} usedNames
 * @returns {string}
 */
export function assembleStyles(registry, usedNames) {
  const parts = [TOKENS_CSS];
  for (const name of usedNames) {
    parts.push(registry.getComponent(name).styles ?? '');
  }
  return parts.join('\n\n');
}
