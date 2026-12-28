import type { Registry } from './index.js';

/* Type declarations for the avatar component subpath — the module
   shape of src/avatar/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof avatar.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const avatar: typeof import('./index.js').avatar;
export default avatar;
