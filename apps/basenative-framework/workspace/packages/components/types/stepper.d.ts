import type { Registry } from './index.js';

/* Type declarations for the stepper component subpath — the module
   shape of src/stepper/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof stepper.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const stepper: typeof import('./index.js').stepper;
export default stepper;
