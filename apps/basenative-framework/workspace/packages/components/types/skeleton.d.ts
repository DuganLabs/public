import type { Registry } from './index.js';

/* Type declarations for the skeleton component subpath — the module
   shape of src/skeleton/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof skeleton.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const skeleton: typeof import('./index.js').skeleton;
export default skeleton;
