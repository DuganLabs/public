import type { Registry } from './index.js';

/* Type declarations for the datagrid component subpath — the module
   shape of src/datagrid/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof datagrid.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const datagrid: typeof import('./index.js').datagrid;
export default datagrid;
