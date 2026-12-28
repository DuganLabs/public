import type { Registry } from './index.js';

/* Type declarations for the multiselect component subpath — the module
   shape of src/multiselect/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof multiselect.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const multiselect: typeof import('./index.js').multiselect;
export default multiselect;
