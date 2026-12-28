import type { Registry } from './index.js';

/* Type declarations for the tag component subpath — the module
   shape of src/tag/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof tag.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const tag: typeof import('./index.js').tag;
export default tag;
