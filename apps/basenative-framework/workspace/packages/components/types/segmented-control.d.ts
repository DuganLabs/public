import type { Registry } from './index.js';

/* Type declarations for the segmented-control component subpath — the module
   shape of src/segmented-control/index.js. */
export declare const name: string;
export declare const root: string;
export declare const create: typeof segmentedControl.create;
export declare function registerVariants(registry: Registry): void;
export declare const template: URL | null;
export declare const styles: URL | null;
export declare const segmentedControl: typeof import('./index.js').segmentedControl;
export default segmentedControl;
