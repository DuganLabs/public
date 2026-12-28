import type { Registry } from './index.js';

/* Type declarations for the toolbar component subpath — the module
   shape of src/toolbar/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof toolbar.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const toolbar: typeof import('./index.js').toolbar;
export default toolbar;
