import type { Registry } from './index.js';

/* Type declarations for the toggle component subpath — the module
   shape of src/toggle/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof toggle.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const toggle: typeof import('./index.js').toggle;
export default toggle;
