import type { Registry } from './index.js';
import type { EffectHandle } from '@basenative/runtime';

/* Type declarations for the virtualizer component subpath — the module
   shape of src/virtualizer/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof virtualizer.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
/** Returns a disposable effect when the host supports constructable stylesheets. */
export declare function bindSpacerCounts(el: HTMLElement, vm: {
  id: () => string;
  spacerStartCount: () => number;
  spacerEndCount: () => number;
}): EffectHandle | undefined;
export declare const virtualizer: typeof import('./index.js').virtualizer;
export default virtualizer;
