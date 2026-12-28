import type { Registry } from './index.js';

/* Type declarations for the code-block component subpath — the module
   shape of src/code-block/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof codeBlock.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const codeBlock: typeof import('./index.js').codeBlock;
export default codeBlock;
