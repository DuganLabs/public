import type { Registry } from './index.js';

/* Type declarations for the radio component subpath — the module
   shape of src/radio/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof radio.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const radio: typeof import('./index.js').radio;
export default radio;
