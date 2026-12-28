import type { Registry } from './index.js';

/* Type declarations for the form component subpath — the module
   shape of src/form/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof form.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const form: typeof import('./index.js').form;
export default form;
