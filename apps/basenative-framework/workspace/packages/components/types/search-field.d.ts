import type { Registry } from './index.js';

/* Type declarations for the search-field component subpath — the module
   shape of src/search-field/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof searchField.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const searchField: typeof import('./index.js').searchField;
export default searchField;
