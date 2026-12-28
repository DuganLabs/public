import type { Registry } from './index.js';

/* Type declarations for the table component subpath — the module
   shape of src/table/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof table.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const table: typeof import('./index.js').table;
export default table;
