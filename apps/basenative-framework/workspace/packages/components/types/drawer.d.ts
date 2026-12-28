import type { Registry } from './index.js';

/* Type declarations for the drawer component subpath — the module
   shape of src/drawer/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof drawer.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const drawer: typeof import('./index.js').drawer;
export default drawer;
