import type { Registry } from './index.js';

/* Type declarations for the empty-state component subpath — the module
   shape of src/empty-state/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof emptyState.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const emptyState: typeof import('./index.js').emptyState;
export default emptyState;
