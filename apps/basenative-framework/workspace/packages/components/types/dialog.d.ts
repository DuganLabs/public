import type { Registry } from './index.js';

/* Type declarations for the dialog component subpath — the module
   shape of src/dialog/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof dialog.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const dialog: typeof import('./index.js').dialog;
export default dialog;
