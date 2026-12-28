import type { Registry } from './index.js';

/* Type declarations for the button component subpath — the module
   shape of src/button/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof button.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const button: typeof import('./index.js').button;
export default button;
