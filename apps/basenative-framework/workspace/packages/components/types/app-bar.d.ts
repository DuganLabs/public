import type { Registry } from './index.js';

/* Type declarations for the app-bar component subpath — the module
   shape of src/app-bar/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof appBar.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const appBar: typeof import('./index.js').appBar;
export default appBar;
