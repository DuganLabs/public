import type { Registry } from './index.js';

/* Type declarations for the site-footer component subpath — the module
   shape of src/site-footer/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof siteFooter.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const siteFooter: typeof import('./index.js').siteFooter;
export default siteFooter;
