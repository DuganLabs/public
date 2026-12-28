import type { Registry } from './index.js';

/* Type declarations for the card component subpath — the module
   shape of src/card/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof card.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const card: typeof import('./index.js').card;
export default card;
