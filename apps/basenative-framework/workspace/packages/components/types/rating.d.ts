import type { Registry } from './index.js';

/* Type declarations for the rating component subpath — the module
   shape of src/rating/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof rating.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const rating: typeof import('./index.js').rating;
export default rating;
