import type { Registry } from './index.js';

/* Type declarations for the app-shell component subpath — the module
   shape of src/app-shell/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof appShell.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const appShell: typeof import('./index.js').appShell;
export default appShell;
