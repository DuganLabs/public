import type { Registry } from './index.js';

/* Type declarations for the spinner component subpath — the module
   shape of src/spinner/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof spinner.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const spinner: typeof import('./index.js').spinner;
export default spinner;
