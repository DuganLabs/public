import type { Registry } from './index.js';

/* Type declarations for the hero component subpath — the module
   shape of src/hero/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof hero.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const hero: typeof import('./index.js').hero;
export default hero;
