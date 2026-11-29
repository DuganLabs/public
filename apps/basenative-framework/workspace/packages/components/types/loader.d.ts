import type { Registry } from './index.js';

/* Type declarations for the loader subpath — the module shape of
   src/loader.js. The catalog is pre-compiled (src/generated/catalog.js), so
   the loader is Workers-safe and synchronous: no filesystem reads, no
   promises. `await`-ing a synchronous function is still valid JS, so async
   callers keep working. */

/** The names the catalog registers, in registration order. */
export declare const COMPONENTS: string[];

/** Register the whole catalog, synchronously. */
export declare function loadRegistry(): Registry;

export declare function renderComponent(
  registry: Registry,
  renderFn: (template: string, context: object) => string,
  name: string,
  props: object,
): { html: string; viewModel: unknown };

/** The token sheet plus each used component's styles, synchronously. */
export declare function assembleStyles(registry: Registry, usedNames: string[]): string;
