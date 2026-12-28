import type { Registry } from './index.js';

/* Type declarations for the pipeline component subpath — the module
   shape of src/pipeline/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof pipeline.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const pipeline: typeof import('./index.js').pipeline;
export default pipeline;
