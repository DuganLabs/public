import type { Registry } from './index.js';

/* Type declarations for the dropdown-menu component subpath — the module
   shape of src/dropdown-menu/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof dropdownMenu.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const dropdownMenu: typeof import('./index.js').dropdownMenu;
export default dropdownMenu;
