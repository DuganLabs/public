import type { Registry } from './index.js';

/* Type declarations for the tooltip component subpath — the module
   shape of src/tooltip/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof tooltip.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const tooltip: typeof import('./index.js').tooltip;
export default tooltip;
