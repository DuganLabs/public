import type { Registry } from './index.js';

/* Type declarations for the combobox component subpath — the module
   shape of src/combobox/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof combobox.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const combobox: typeof import('./index.js').combobox;
export default combobox;
