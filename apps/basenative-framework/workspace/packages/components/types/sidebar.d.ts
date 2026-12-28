import type { Registry } from './index.js';

/* Type declarations for the sidebar component subpath — the module
   shape of src/sidebar/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof sidebar.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const sidebar: typeof import('./index.js').sidebar;
export default sidebar;
