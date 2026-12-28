import type { Registry } from './index.js';

/* Type declarations for the badge component subpath — the module
   shape of src/badge/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof badge.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const badge: typeof import('./index.js').badge;
export default badge;
