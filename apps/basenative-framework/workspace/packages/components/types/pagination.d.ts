import type { Registry } from './index.js';

/* Type declarations for the pagination component subpath — the module
   shape of src/pagination/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof pagination.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const pagination: typeof import('./index.js').pagination;
export default pagination;
