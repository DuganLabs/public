import type { Registry } from './index.js';

/* Type declarations for the select component subpath — the module
   shape of src/select/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof select.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const select: typeof import('./index.js').select;
export default select;
