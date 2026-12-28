import type { Registry } from './index.js';

/* Type declarations for the list-group component subpath — the module
   shape of src/list-group/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof listGroup.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const listGroup: typeof import('./index.js').listGroup;
export default listGroup;
