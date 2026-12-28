import type { Registry } from './index.js';

/* Type declarations for the breadcrumb component subpath — the module
   shape of src/breadcrumb/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof breadcrumb.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const breadcrumb: typeof import('./index.js').breadcrumb;
export default breadcrumb;
