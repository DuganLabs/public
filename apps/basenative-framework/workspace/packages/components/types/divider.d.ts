import type { Registry } from './index.js';

/* Type declarations for the divider component subpath — the module
   shape of src/divider/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof divider.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const divider: typeof import('./index.js').divider;
export default divider;
