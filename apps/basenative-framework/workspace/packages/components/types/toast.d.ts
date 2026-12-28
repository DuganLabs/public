import type { Registry } from './index.js';

/* Type declarations for the toast component subpath — the module
   shape of src/toast/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof toast.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export { createToaster, type ToastItem } from './index.js';
export declare const toast: typeof import('./index.js').toast;
export default toast;
