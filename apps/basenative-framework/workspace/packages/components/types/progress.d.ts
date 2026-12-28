import type { Registry } from './index.js';

/* Type declarations for the progress component subpath — the module
   shape of src/progress/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof progress.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const progress: typeof import('./index.js').progress;
export default progress;
