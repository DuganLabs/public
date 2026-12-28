import type { Registry } from './index.js';

/* Type declarations for the input component subpath — the module
   shape of src/input/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof input.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const input: typeof import('./index.js').input;
export default input;
